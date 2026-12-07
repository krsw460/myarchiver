// Small wrapper around the 7-Zip command line program.
// It has no Electron code, so it can be tested with plain Node.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

let SEVEN_ZIP = null;
function setBinary(p) { SEVEN_ZIP = p; }

// A password that nobody uses. We always pass a password switch,
// because with no switch 7-Zip stops and asks for one.
const NO_PASSWORD = '\u0001none\u0001';
const pw = (p) => `-p${p ? p : NO_PASSWORD}`;

const ARCHIVE_EXT = /\.(zip|7z|rar|tar|gz|tgz|bz2|tbz2|xz|txz|zst|iso|cab|arj|lzh|wim|z01|001)$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- names

// Only the first part of a split archive should be extracted.
function isLaterVolume(file) {
  const n = path.basename(file).toLowerCase();
  let m = n.match(/\.part0*(\d+)\.rar$/);
  if (m) return Number(m[1]) > 1;
  if (/\.r\d\d$/.test(n)) return true;          // old style .r00 .r01
  m = n.match(/\.(\d{3})$/);
  if (m) return Number(m[1]) > 1;               // .7z.002, .zip.002
  if (/\.z\d\d$/.test(n)) return true;          // zip split parts
  return false;
}

function isArchive(file) {
  return ARCHIVE_EXT.test(file) || /\.r\d\d$/i.test(file) || /\.\d{3}$/.test(file);
}

// "photos.zip" -> "photos", "movie.part1.rar" -> "movie", "a.tar.gz" -> "a"
function baseName(file) {
  let n = path.basename(file);
  n = n.replace(/\.part0*1\.rar$/i, '')
       .replace(/\.(7z|zip|rar)\.001$/i, '')
       .replace(/\.tar\.(gz|bz2|xz|zst)$/i, '')
       .replace(/\.[^.]+$/, '');
  return n || 'extracted';
}

// All files that belong to one (maybe split) archive, the first part included.
function volumeSet(archive) {
  const dir = path.dirname(archive);
  const n = path.basename(archive);
  let m, re = null;
  if ((m = n.match(/^(.*)\.part0*1\.rar$/i))) re = new RegExp(`^${esc(m[1])}\\.part\\d+\\.rar$`, 'i');
  else if ((m = n.match(/^(.*)\.001$/))) re = new RegExp(`^${esc(m[1])}\\.\\d{3}$`);
  else if ((m = n.match(/^(.*)\.rar$/i))) re = new RegExp(`^${esc(m[1])}\\.(rar|r\\d\\d)$`, 'i');
  else if ((m = n.match(/^(.*)\.zip$/i))) re = new RegExp(`^${esc(m[1])}\\.(zip|z\\d\\d)$`, 'i');
  if (!re) return [archive];
  try {
    const all = fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f));
    return all.length ? all : [archive];
  } catch (_) { return [archive]; }
}

// "a.txt" -> "a (2).txt", "folder" -> "folder (2)"
function uniquePath(p, isDir) {
  if (!fs.existsSync(p)) return p;
  const dir = path.dirname(p);
  const ext = isDir ? '' : path.extname(p);
  const stem = path.basename(p, ext);
  for (let i = 2; i < 10000; i++) {
    const c = path.join(dir, `${stem} (${i})${ext}`);
    if (!fs.existsSync(c)) return c;
  }
  return path.join(dir, `${stem} (${Date.now()})${ext}`);
}

// ---------------------------------------------------------------- runner

function run(args, onProgress) {
  let child;
  const promise = new Promise((resolve) => {
    // stdin is closed, so 7-Zip can never wait for input.
    child = spawn(SEVEN_ZIP, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    let out = '', err = '', last = -1;
    child.stdout.on('data', (s) => {
      out += s;
      const all = onProgress && s.match(/(\d{1,3})%/g);
      if (all) {
        const pct = Math.min(100, parseInt(all[all.length - 1], 10));
        if (pct !== last) { last = pct; onProgress(pct); }
      }
    });
    child.stderr.on('data', (s) => { err += s; });
    child.on('error', (e) => resolve({ code: -1, out, err: String(e.message || e) }));
    child.on('close', (code, signal) => resolve({ code, signal, out, err }));
  });
  return { promise, kill: () => { try { child.kill(); } catch (_) {} } };
}

function explain(res) {
  const text = (res.err + '\n' + res.out);
  if (/wrong password|encrypted.*password|password.*encrypted|cannot read password|can not read password/i.test(text)) {
    return { wrongPassword: true, message: 'Wrong or missing password' };
  }
  if (/headers error|cannot open the file as archive|is not archive|unexpected end/i.test(text)) {
    return { message: 'File is damaged or is not an archive' };
  }
  if (/missing volume|unavailable start of archive/i.test(text)) {
    return { message: 'A part of this split archive is missing' };
  }
  if (/cannot open output file|dangerous link|unsafe/i.test(text)) return { message: 'Blocked an unsafe or broken file path in this archive' };
  if (/no space|disk full/i.test(text)) return { message: 'Disk is full' };
  if (/access is denied|permission denied/i.test(text)) return { message: 'Access denied' };
  if (res.signal) return { message: 'Stopped' };
  const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => /^error|^ERROR/.test(l));
  return { message: line ? line.replace(/^error:?\s*/i, '') : `7-Zip failed (code ${res.code})` };
}

// ---------------------------------------------------------------- list / password

// List what is inside an archive.
async function list(archive, password) {
  const res = await run(['l', '-slt', '-ba', '-sccUTF-8', pw(password), '--', archive]).promise;
  if (res.code !== 0) return { ok: false, ...explain(res) };
  const entries = [];
  for (const block of res.out.split(/\r?\n\r?\n/)) {
    const f = {};
    for (const line of block.split(/\r?\n/)) {
      const i = line.indexOf(' = ');
      if (i > 0) f[line.slice(0, i)] = line.slice(i + 3);
    }
    if (f.Path == null) continue;
    entries.push({
      path: f.Path,
      size: Number(f.Size) || 0,
      isDir: f.Folder === '+' || /D/.test(f.Attributes || ''),
      encrypted: f.Encrypted === '+',
    });
  }
  return { ok: true, entries };
}

// Test a password on the smallest encrypted file. Fast even for big archives.
async function testPassword(archive, password, entries) {
  const enc = entries.filter((e) => e.encrypted && !e.isDir).sort((a, b) => a.size - b.size)[0];
  if (!enc) return true;
  const res = await run(['t', pw(password), '-spd', '-sccUTF-8', '--', archive, enc.path]).promise;
  return res.code === 0;
}

// Find which password (if any) opens the archive. Also returns the file list.
// Result: { ok, needed, password, entries } or { ok:false, wrongPassword | message }
async function inspect(archive, candidates) {
  const tries = [...new Set((candidates || []).filter(Boolean))];
  const open = await list(archive, null);
  if (open.ok) {
    if (!open.entries.some((e) => e.encrypted)) return { ok: true, needed: false, password: '', entries: open.entries };
    for (const c of tries) {
      if (await testPassword(archive, c, open.entries)) return { ok: true, needed: true, password: c, entries: open.entries };
    }
    return { ok: false, wrongPassword: true, message: 'Wrong or missing password', entries: open.entries };
  }
  if (!open.wrongPassword) return open;
  // File names are encrypted too: a password must open the list.
  for (const c of tries) {
    const r = await list(archive, c);
    if (r.ok) return { ok: true, needed: true, password: c, entries: r.entries };
  }
  return { ok: false, wrongPassword: true, message: 'Wrong or missing password' };
}

// ---------------------------------------------------------------- extract

// If the new folder holds only one thing, move that thing up one level.
// This stops "photos\photos\...".
function flatten(outDir, root) {
  let items;
  try { items = fs.readdirSync(outDir); } catch (_) { return outDir; }
  if (items.length !== 1) return outDir;
  const tmp = `${outDir}.~myarchiver${Date.now()}`;
  try {
    fs.renameSync(outDir, tmp);
    const inner = path.join(tmp, items[0]);
    const isDir = fs.statSync(inner).isDirectory();
    const dest = uniquePath(path.join(root, items[0]), isDir);
    fs.renameSync(inner, dest);
    fs.rmdirSync(tmp);
    return dest;
  } catch (_) {
    try { if (fs.existsSync(tmp) && !fs.existsSync(outDir)) fs.renameSync(tmp, outDir); } catch (__) {}
    return outDir;
  }
}

// Move everything out of the temp folder into root ("Extract here").
function spill(outDir, root) {
  let items;
  try { items = fs.readdirSync(outDir); } catch (_) { return root; }
  let last = root;
  for (const name of items) {
    const from = path.join(outDir, name);
    try {
      const isDir = fs.statSync(from).isDirectory();
      const dest = uniquePath(path.join(root, name), isDir);
      fs.renameSync(from, dest);
      last = dest;
    } catch (_) { return outDir; } // leave the rest in the folder, nothing is lost
  }
  try { fs.rmdirSync(outDir); } catch (_) {}
  return items.length === 1 ? last : root;
}

// Extract one archive into its own new folder.
// files: optional list of paths inside the archive (extract only these).
// smart: move a single top item up, so there is no double folder.
// here: put everything straight into the archive's folder ("Extract here").
function extract({ archive, outRoot, password, files, smart, here }, onProgress) {
  const root = outRoot || path.dirname(archive);
  const outDir = uniquePath(path.join(root, baseName(archive)), true);
  const args = ['x', `-o${outDir}`, '-y', '-bsp1', '-bso1', '-bse2', '-aou', '-sccUTF-8', pw(password)];
  let listFile = null;
  if (Array.isArray(files) && files.length) {
    listFile = path.join(os.tmpdir(), `myarchiver-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(listFile, files.join('\n'), 'utf8');
    args.push('-spd', '-scsUTF-8', `-i@${listFile}`);
  }
  args.push('--', archive);
  const job = run(args, onProgress);
  const promise = job.promise.then((res) => {
    if (listFile) { try { fs.unlinkSync(listFile); } catch (_) {} }
    if (res.code === 0) {
      if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true }); // empty archive
      if (here) return { ok: true, outDir: spill(outDir, root) };
      return { ok: true, outDir: smart ? flatten(outDir, root) : outDir };
    }
    // Remove the empty or half-written folder after a failure.
    try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (_) {}
    return { ok: false, ...explain(res) };
  });
  return { promise, kill: job.kill };
}

// ---------------------------------------------------------------- create

function removeParts(outPath) {
  try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
  const dir = path.dirname(outPath);
  const re = new RegExp(`^${esc(path.basename(outPath))}\\.\\d{3}$`);
  try { for (const f of fs.readdirSync(dir)) if (re.test(f)) fs.unlinkSync(path.join(dir, f)); } catch (_) {}
}

// Create a .zip or .7z archive from files and folders.
// volumeMB: split into parts of this size (name.zip.001, name.zip.002, ...).
function create({ files, outPath, format, password, level, volumeMB }, onProgress) {
  const fmt = format === '7z' ? '7z' : 'zip';
  removeParts(outPath);
  const args = ['a', `-t${fmt}`, `-mx=${level ?? 5}`, '-y', '-bsp1', '-bso1', '-bse2', '-sccUTF-8'];
  if (password) {
    args.push(`-p${password}`);
    if (fmt === '7z') args.push('-mhe=on');       // hide file names too
    else args.push('-mem=AES256');                 // strong zip encryption
  }
  const split = Number(volumeMB) > 0 ? Math.floor(Number(volumeMB)) : 0;
  if (split) args.push(`-v${split}m`);
  args.push('--', outPath, ...files);
  const job = run(args, onProgress);
  const promise = job.promise.then((res) => {
    if (res.code === 0 || res.code === 1) {
      const first = split && fs.existsSync(`${outPath}.001`) ? `${outPath}.001` : outPath;
      let parts = 1;
      if (split) parts = volumeSet(first).length;
      return { ok: true, outPath: first, parts, warning: res.code === 1 };
    }
    removeParts(outPath);
    return { ok: false, ...explain(res) };
  });
  return { promise, kill: job.kill };
}

module.exports = {
  setBinary, extract, create, list, inspect, volumeSet,
  isArchive, isLaterVolume, baseName, flatten, uniquePath,
};
