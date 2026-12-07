const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const z = require('./src/sevenzip');
const log = require('./src/logger');
const pkg = require('./package.json');

// ---------- error log (local file only) ----------
log.init(path.join(app.getPath('userData'), 'logs'));
process.on('uncaughtException', (e) => log.error('Uncaught:', e));
process.on('unhandledRejection', (e) => log.error('Unhandled promise:', e instanceof Error ? e : String(e)));
app.on('render-process-gone', (_e, _wc, d) => log.error('Window process stopped:', d.reason, `code ${d.exitCode}`));
app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') log.error('Helper process stopped:', d.type, d.reason); });

// Where 7-Zip lives: inside the app when packaged, in ./bin when running from source.
function sevenZipPath() {
  const exe = process.platform === 'win32' ? '7z.exe' : '7zz';
  const dir = app.isPackaged
    ? path.join(process.resourcesPath, '7zip')
    : path.join(__dirname, 'bin', process.platform === 'win32' ? 'win' : 'linux');
  return path.join(dir, exe);
}
z.setBinary(sevenZipPath());
if (!fs.existsSync(sevenZipPath())) log.error('7-Zip not found at', sevenZipPath());

let win = null;
const jobs = new Map(); // job id -> kill function

// ---------- command line (right-click menu, "Open with", double-click) ----------
// MyArchiver.exe [--action=extract-here|extract-folder|add|zip] file1 file2 ...
const ACTIONS = new Set(['open', 'extract-here', 'extract-folder', 'add', 'zip']);

function parseArgs(argv) {
  let action = 'open';
  for (const a of argv) {
    const m = /^--action=([a-z-]+)$/.exec(a);
    if (m && ACTIONS.has(m[1])) action = m[1];
  }
  // Drop the program and switches. When run from source, also drop the app path.
  let args = argv.slice(1).filter((a) => !a.startsWith('-'));
  if (!app.isPackaged) args = args.slice(1);
  const files = args.filter((a) => { try { return path.isAbsolute(a) && fs.existsSync(a); } catch (_) { return false; } });
  return { action, files };
}

const launch = parseArgs(process.argv);
log.info(`Start ${pkg.version} on ${os.type()} ${os.release()} ${process.arch}, action=${launch.action}, files=${launch.files.length}`);
// Started from the right-click menu: close by itself when all work is done.
const quickLaunch = launch.action !== 'open' && launch.files.length > 0;

// Explorer starts one copy of the app for each selected file. The extra copies
// pass their files to this one, so we collect them for a moment and send one batch.
const pending = []; // batches waiting to go to the page: { action, files }
let flushTimer = null;
let pageReady = false;

function queueFiles({ action, files }) {
  if (!files.length) return;
  let last = pending[pending.length - 1];
  if (!last || last.action !== action) { last = { action, files: [] }; pending.push(last); }
  for (const f of files) if (!last.files.includes(f)) last.files.push(f);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 600);
}

function flush() {
  clearTimeout(flushTimer);
  if (!pageReady || !win) return; // sent when the page is ready
  while (pending.length) win.webContents.send('cli', pending.shift());
}

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 720,
    minWidth: 600,
    minHeight: 540,
    title: 'MyArchiver',
    backgroundColor: '#f7f7f5',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    pageReady = true;
    if (app.isPackaged || process.env.MYARCHIVER_UPDATE_URL) setTimeout(autoUpdateCheck, 4000);
    queueFiles(launch);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, 600); // also sends files that came before the page was ready
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') log.error('Page:', e.message); });
  // Never let the page navigate away or open new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    queueFiles(parseArgs(argv));
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => {
    for (const kill of jobs.values()) kill();
    app.quit();
  });
}

ipcMain.handle('launch-info', () => ({ quick: quickLaunch, platform: process.platform, version: pkg.version, packaged: app.isPackaged }));
ipcMain.handle('quit', () => { if (jobs.size === 0 && pending.length === 0) app.quit(); });
ipcMain.handle('open-default-apps', () => {
  if (process.platform === 'win32') shell.openExternal('ms-settings:defaultapps?registeredAppUser=MyArchiver');
});

// Where "Compress to ZIP" saves: next to the first item.
// One item -> "name.zip". Many items -> "<parent folder>.zip".
ipcMain.handle('quick-zip-path', (_e, files) => {
  const list = (Array.isArray(files) ? files : []).filter(realFile);
  if (!list.length) return null;
  const dir = path.dirname(list[0]);
  let stem;
  if (list.length === 1) {
    const isDir = fs.statSync(list[0]).isDirectory();
    stem = isDir ? path.basename(list[0]) : path.basename(list[0], path.extname(list[0]));
  } else {
    stem = path.basename(dir) || 'Archive';
  }
  stem = stem.replace(/[<>:"/\\|?*]/g, '_') || 'Archive';
  return z.uniquePath(path.join(dir, `${stem}.zip`), false);
});

// ---------- IPC ----------

function realFile(p) {
  return typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p);
}

ipcMain.handle('stat', (_e, paths) => (Array.isArray(paths) ? paths : []).filter(realFile).map((p) => {
  const st = fs.statSync(p);
  return {
    path: p,
    name: path.basename(p),
    size: st.isFile() ? st.size : null,
    isDir: st.isDirectory(),
    isArchive: st.isFile() && z.isArchive(p),
    laterVolume: st.isFile() && z.isLaterVolume(p),
  };
}));

ipcMain.handle('pick-files', async (_e, mode) => {
  const extract = mode === 'extract';
  const r = await dialog.showOpenDialog(win, {
    title: extract ? 'Choose archives to extract' : 'Choose files to compress',
    properties: ['openFile', 'multiSelections'],
    filters: extract
      ? [{ name: 'Archives', extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'iso', 'cab', '001'] }, { name: 'All files', extensions: ['*'] }]
      : [{ name: 'All files', extensions: ['*'] }],
  });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('pick-folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('pick-save', async (_e, { defaultName, format }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save archive as',
    defaultPath: path.join(app.getPath('desktop'), defaultName),
    filters: [{ name: format === '7z' ? '7z archive' : 'Zip archive', extensions: [format === '7z' ? '7z' : 'zip'] }],
  });
  return r.canceled ? null : r.filePath;
});

// ---------- saved passwords (encrypted with the Windows account) ----------

const pwFile = () => path.join(app.getPath('userData'), 'passwords.dat');

function loadPasswords() {
  try {
    if (!fs.existsSync(pwFile()) || !safeStorage.isEncryptionAvailable()) return [];
    const list = JSON.parse(safeStorage.decryptString(fs.readFileSync(pwFile())));
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : [];
  } catch (_) { return []; }
}

function savePasswords(list) {
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: 'Secure storage is not available on this PC' };
  const clean = [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && x))].slice(0, 200);
  fs.mkdirSync(path.dirname(pwFile()), { recursive: true });
  fs.writeFileSync(pwFile(), safeStorage.encryptString(JSON.stringify(clean)));
  return { ok: true, list: clean };
}

ipcMain.handle('pw-list', () => ({ available: safeStorage.isEncryptionAvailable(), list: loadPasswords() }));
ipcMain.handle('pw-save', (_e, list) => savePasswords(list));
ipcMain.handle('pw-add', (_e, p) => (typeof p === 'string' && p ? savePasswords([...loadPasswords(), p]) : { ok: false }));

// ---------- archives ----------

// Look inside an archive. Tries the given password, then the saved ones.
ipcMain.handle('inspect', async (_e, { archive, password }) => {
  if (!realFile(archive)) return { ok: false, message: 'File not found' };
  const res = await z.inspect(archive, [password, ...loadPasswords()]);
  if (res.entries) res.entries = res.entries.filter((x) => !x.isDir);
  return res;
});

ipcMain.handle('extract', async (e, { id, archive, outRoot, password, files, smart, here, trash, known }) => {
  if (!realFile(archive)) return { ok: false, message: 'File not found' };
  if (outRoot && !realFile(outRoot)) return { ok: false, message: 'Output folder not found' };
  let pass = password;
  // With saved passwords, first find the one that works (fast test).
  const saved = known ? [] : loadPasswords();
  if (saved.length) {
    const ins = await z.inspect(archive, [password, ...saved]);
    if (!ins.ok) {
      if (!ins.wrongPassword) log.warn(`Open failed: ${path.basename(archive)}: ${ins.message}`);
      return { ok: false, wrongPassword: !!ins.wrongPassword, message: ins.message };
    }
    pass = ins.password;
  }
  const job = z.extract({ archive, outRoot, password: pass, files, smart: !!smart, here: !!here }, (pct) => e.sender.send('progress', { id, pct }));
  jobs.set(id, job.kill);
  const t0 = Date.now();
  const res = await job.promise;
  jobs.delete(id);
  if (res.ok) log.info(`Extracted ${path.basename(archive)} in ${Date.now() - t0} ms`);
  else log.warn(`Extract failed: ${path.basename(archive)}: ${res.message}`);
  if (res.ok) {
    res.password = pass;
    if (trash) {
      let moved = 0;
      for (const part of z.volumeSet(archive)) {
        try { await shell.trashItem(part); moved++; } catch (_) { res.trashFailed = true; }
      }
      res.trashed = moved;
    }
  }
  return res;
});

ipcMain.handle('create', async (e, { id, files, outPath, format, password, level, volumeMB }) => {
  const list = (Array.isArray(files) ? files : []).filter(realFile);
  if (!list.length) return { ok: false, message: 'No files to add' };
  if (typeof outPath !== 'string' || !path.isAbsolute(outPath)) return { ok: false, message: 'Bad output path' };
  const job = z.create({ files: list, outPath, format, password, level, volumeMB }, (pct) => e.sender.send('progress', { id, pct }));
  jobs.set(id, job.kill);
  const t0 = Date.now();
  const res = await job.promise;
  jobs.delete(id);
  if (res.ok) log.info(`Created ${path.basename(res.outPath)} (${format}, ${list.length} items, ${res.parts} part(s)) in ${Date.now() - t0} ms`);
  else log.warn(`Create failed: ${path.basename(outPath)}: ${res.message}`);
  return res;
});

ipcMain.handle('cancel', (_e, id) => {
  const kill = jobs.get(id);
  if (kill) kill();
  return !!kill;
});

ipcMain.handle('show', (_e, p) => {
  if (realFile(p)) shell.showItemInFolder(p);
});

// ---------- settings ----------

const SETTINGS_DEFAULT = { checkUpdates: true, skipVersion: '' };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try { return { ...SETTINGS_DEFAULT, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch (_) { return { ...SETTINGS_DEFAULT }; }
}
function writeSettings(patch) {
  const next = { ...readSettings() };
  if (typeof patch.checkUpdates === 'boolean') next.checkUpdates = patch.checkUpdates;
  if (typeof patch.skipVersion === 'string') next.skipVersion = patch.skipVersion.slice(0, 40);
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2)); } catch (e) { log.error('Save settings:', e); }
  return next;
}
ipcMain.handle('settings-get', () => readSettings());
ipcMain.handle('settings-set', (_e, patch) => writeSettings(patch || {}));

// ---------- update check (asks GitHub for the newest release number) ----------

const REPO = typeof pkg.updateRepo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(pkg.updateRepo) ? pkg.updateRepo : '';
let releaseUrl = REPO ? `https://github.com/${REPO}/releases/latest` : '';

function newer(a, b) {
  const x = a.split('.').map(Number); const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

async function checkForUpdate() {
  if (!REPO) return { ok: false, message: 'No update source is set.' };
  // A test server can be used only when running from source.
  const url = (!app.isPackaged && process.env.MYARCHIVER_UPDATE_URL) || `https://api.github.com/repos/${REPO}/releases/latest`;
  try {
    const res = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': `MyArchiver/${pkg.version}` } });
    if (res.status === 404) return { ok: true, current: pkg.version, latest: null, newer: false };
    if (!res.ok) return { ok: false, message: `GitHub answered ${res.status}. Try again later.` };
    const j = await res.json();
    const latest = String(j.tag_name || '').replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+$/.test(latest)) return { ok: true, current: pkg.version, latest: null, newer: false };
    if (typeof j.html_url === 'string' && j.html_url.startsWith(`https://github.com/${REPO}/`)) releaseUrl = j.html_url;
    return { ok: true, current: pkg.version, latest, newer: newer(latest, pkg.version) };
  } catch (e) {
    log.warn('Update check failed:', e.message);
    return { ok: false, message: 'Could not reach GitHub. Check your internet connection.' };
  }
}

async function autoUpdateCheck() {
  const s = readSettings();
  if (!s.checkUpdates || quickLaunch || !win) return;
  const r = await checkForUpdate();
  if (r.ok && r.newer && r.latest !== s.skipVersion && win) {
    log.info('Update available:', r.latest);
    win.webContents.send('update-available', { version: r.latest });
  }
}
ipcMain.handle('update-check', () => checkForUpdate());

// ---------- links, logs, licenses ----------

// The page can only open these fixed links, never a link it makes itself.
const LINKS = {
  release: () => releaseUrl,
  project: () => (REPO ? `https://github.com/${REPO}` : ''),
  '7zip-home': () => 'https://www.7-zip.org/',
  '7zip-source': () => 'https://github.com/ip7z/7zip',
};
ipcMain.handle('open-link', (_e, key) => {
  const make = Object.prototype.hasOwnProperty.call(LINKS, key) ? LINKS[key] : null;
  const url = make && make();
  if (url && url.startsWith('https://')) shell.openExternal(url);
});

ipcMain.handle('open-logs', () => {
  const dir = log.dir();
  if (dir) shell.openPath(dir);
});

const appFolder = () => (app.isPackaged ? path.dirname(process.execPath) : __dirname);
let sevenZipVersion = null;
function getSevenZipVersion() {
  if (sevenZipVersion) return sevenZipVersion;
  try {
    const out = execFileSync(sevenZipPath(), [], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    const m = /7-Zip(?: \([a-z]\))? ([\d.]+)/.exec(out);
    sevenZipVersion = m ? m[1] : 'unknown';
  } catch (_) { sevenZipVersion = 'unknown'; }
  return sevenZipVersion;
}
ipcMain.handle('about', () => {
  const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return null; } };
  return {
    version: pkg.version,
    electron: process.versions.electron,
    sevenZip: getSevenZipVersion(),
    appLicense: read(path.join(__dirname, 'LICENSE')),
    sevenZipLicense: read(path.join(path.dirname(sevenZipPath()), 'License.txt')),
    hasChromiumLicenses: fs.existsSync(path.join(appFolder(), 'LICENSES.chromium.html')),
    hasRepo: !!REPO,
  };
});
ipcMain.handle('open-chromium-licenses', () => {
  const f = path.join(appFolder(), 'LICENSES.chromium.html');
  if (fs.existsSync(f)) shell.openPath(f);
});
