'use strict';
// window.api comes from preload.js
const $ = (id) => document.getElementById(id);

// ---------- small helpers ----------
const ICONS = {
  archive: '<path d="M4 4h16v4H4z"/><path d="M5 8v11a1 1 0 001 1h12a1 1 0 001-1V8"/><path d="M10 12h4"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  open: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M12 11v5M9.5 13.5L12 11l2.5 2.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12"/><path d="M9 7V4h6v3"/>',
};
function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = ICONS[name]; // static, trusted markup
  return s;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function iconButton(name, label, onClick) {
  const b = el('button', 'icon');
  b.title = label; b.setAttribute('aria-label', label);
  b.appendChild(icon(name));
  b.onclick = onClick;
  return b;
}
function fmtSize(n) {
  if (n == null) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i === 0 ? n : n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let nextId = 1;
const uid = () => `j${nextId++}`;

// Remember checkbox settings between runs.
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
for (const [id, key, def, prop] of [['x-smart', 'smart', true, 'checked'], ['x-trash', 'trash', false, 'checked'], ['c-split', 'split', '0', 'value'], ['c-format', 'format', 'zip', 'value'], ['c-level', 'level', '5', 'value']]) {
  $(id)[prop] = store.get(key, def);
  $(id).addEventListener('change', () => store.set(key, $(id)[prop]));
}

// ---------- tabs ----------
let tab = 'extract';
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === b));
  $('extract').hidden = tab !== 'extract';
  $('compress').hidden = tab !== 'compress';
}));

// show / hide password
document.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', (e) => {
  e.preventDefault();
  const inp = $(b.dataset.eye);
  inp.type = inp.type === 'password' ? 'text' : 'password';
}));

// dialogs
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal-bg').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(m.id); }));
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.modal-bg').forEach((m) => { m.hidden = true; });
});

// ---------- progress from main ----------
const progressHandlers = new Map();
api.onProgress(({ id, pct }) => { const fn = progressHandlers.get(id); if (fn) fn(pct); });

// =====================================================================
// SAVED PASSWORDS
// =====================================================================
const PW = { list: [], available: true };

async function loadSaved() {
  const r = await api.pwList();
  PW.list = r.list; PW.available = r.available;
  renderSavedLink();
}
function renderSavedLink() {
  $('x-saved').textContent = PW.list.length ? `Saved passwords (${PW.list.length})` : 'Saved passwords';
}
function renderSavedList() {
  const ul = $('pw-list');
  ul.textContent = '';
  if (!PW.available) {
    $('pw-note').textContent = 'Secure storage is not available on this PC, so passwords cannot be saved.';
  }
  if (!PW.list.length) { ul.appendChild(el('li', 'empty', 'No saved passwords yet.')); }
  PW.list.forEach((p, i) => {
    const li = el('li');
    const v = el('span', 'val', '•'.repeat(Math.min(p.length, 16)));
    let shown = false;
    li.appendChild(v);
    li.appendChild(iconButton('eye', 'Show', () => { shown = !shown; v.textContent = shown ? p : '•'.repeat(Math.min(p.length, 16)); }));
    li.appendChild(iconButton('trash', 'Delete', async () => {
      const r = await api.pwSave(PW.list.filter((_, j) => j !== i));
      if (r.ok) { PW.list = r.list; renderSavedList(); renderSavedLink(); }
    }));
    ul.appendChild(li);
  });
  $('pw-new').disabled = !PW.available;
  $('pw-add').disabled = !PW.available;
}
async function addSaved(p) {
  if (!p) return false;
  const r = await api.pwAdd(p);
  if (r.ok) { PW.list = r.list; renderSavedLink(); }
  return r.ok;
}
$('x-saved').onclick = async () => { await loadSaved(); renderSavedList(); openModal('pw-modal'); $('pw-new').focus(); };
$('pw-add').onclick = async () => {
  const inp = $('pw-new');
  if (!inp.value) { inp.focus(); return; }
  if (await addSaved(inp.value)) { inp.value = ''; renderSavedList(); }
};
$('pw-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('pw-add').click(); });

// =====================================================================
// EXTRACT
// =====================================================================
const X = { items: [], running: false, stopping: false, currentId: null, outRoot: null };

async function addArchives(paths, mode) {
  const stats = await api.stat(paths);
  let skipped = 0;
  for (const s of stats) {
    if (s.isDir) continue;
    if (s.laterVolume) { skipped++; continue; }
    const old = X.items.find((i) => i.path === s.path);
    if (old) { if (mode && old.status !== 'working' && old.status !== 'done') old.mode = mode; continue; }
    X.items.push({ id: uid(), path: s.path, name: s.name, size: s.size, status: 'waiting', pct: 0, mode: mode || null });
  }
  renderX();
  if (skipped) setSummaryX(`${skipped} extra part file(s) of split archives skipped. Part 1 extracts the whole set.`);
}

const STATUS_TEXT = { waiting: 'Waiting', working: 'Extracting', done: 'Done', error: 'Failed', needpw: 'Needs password' };

function renderX() {
  const list = $('x-list');
  list.textContent = '';
  for (const it of X.items) list.appendChild(rowX(it));
  const n = X.items.length;
  $('x-head').hidden = n === 0;
  $('x-count').textContent = plural(n, 'archive');
  $('x-drop').classList.toggle('small', n > 0);
  const todo = X.items.some((i) => i.status === 'waiting' || i.status === 'error');
  $('x-go').disabled = X.running || !todo;
  $('x-go').textContent = X.items.some((i) => i.status === 'done' || i.status === 'error') && todo ? 'Extract remaining' : 'Extract all';
  $('x-stop').hidden = !X.running;
  $('x-clear').hidden = X.running;
}

function rowX(it) {
  const li = el('li', `item ${it.status}`);
  li.dataset.id = it.id;
  const main = el('div', 'main');
  main.appendChild(icon('archive', 'ficon'));
  const name = el('span', 'name', it.name);
  name.title = it.path;
  main.appendChild(name);
  if (it.files) main.appendChild(el('span', 'chip', `${it.files.length} of ${it.total} files`));
  main.appendChild(el('span', 'size', fmtSize(it.size)));
  main.appendChild(el('span', `status ${it.status}`, it.status === 'working' ? `${STATUS_TEXT.working} ${it.pct}%` : STATUS_TEXT[it.status]));
  const actions = el('span', 'actions');
  if (it.status === 'done') actions.appendChild(iconButton('open', 'Show in folder', () => api.show(it.outDir)));
  if (it.status !== 'working' && it.status !== 'done') actions.appendChild(iconButton('list', 'View files', () => openView(it)));
  if (it.status !== 'working') actions.appendChild(iconButton('x', 'Remove from list', () => { X.items = X.items.filter((i) => i !== it); renderX(); }));
  main.appendChild(actions);
  li.appendChild(main);

  if (it.status === 'working' || it.status === 'done') {
    const bar = el('div', 'bar-mini'); const fill = el('div');
    fill.style.width = `${it.status === 'done' ? 100 : it.pct}%`;
    bar.appendChild(fill); li.appendChild(bar);
  }
  if (it.status === 'error' && it.message) li.appendChild(el('div', 'msg', it.message));
  if (it.status === 'done' && it.note) { const m = el('div', 'msg', it.note); m.style.color = 'var(--muted)'; li.appendChild(m); }
  if (it.status === 'needpw') {
    const r = el('div', 'retry');
    const inp = el('input'); inp.type = 'password'; inp.placeholder = 'Password for this archive'; inp.autocomplete = 'off';
    const remember = el('label', 'check');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = PW.available;
    cb.disabled = !PW.available;
    remember.appendChild(cb); remember.appendChild(document.createTextNode(' Remember'));
    const go = el('button', 'btn sm', 'Try again');
    const tryIt = async () => {
      if (!inp.value) { inp.focus(); return; }
      it.pw = inp.value; it.known = false; it.remember = cb.checked;
      if (X.running) { it.status = 'waiting'; renderX(); return; } // the queue picks it up
      await runOne(it);
      renderX();
    };
    go.onclick = tryIt;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryIt(); });
    r.appendChild(inp); r.appendChild(remember); r.appendChild(go);
    li.appendChild(r);
  }
  return li;
}

function updateRowProgress(it) {
  const li = $('x-list').querySelector(`[data-id="${it.id}"]`);
  if (!li) return;
  const st = li.querySelector('.status'); if (st) st.textContent = `${STATUS_TEXT.working} ${it.pct}%`;
  const fill = li.querySelector('.bar-mini > div'); if (fill) fill.style.width = `${it.pct}%`;
}

function setSummaryX(t) { $('x-summary').textContent = t || ''; }

async function runOne(it) {
  it.status = 'working'; it.pct = 0; it.message = ''; it.note = '';
  X.currentId = it.id;
  renderX();
  progressHandlers.set(it.id, (pct) => { it.pct = pct; updateRowProgress(it); });
  const res = await api.extract({
    id: it.id,
    archive: it.path,
    outRoot: X.outRoot,
    password: it.pw || $('x-pw').value,
    known: !!it.known,
    files: it.files || null,
    smart: $('x-smart').checked,
    here: it.mode === 'here',
    trash: $('x-trash').checked && !it.files, // never delete when only some files were taken
  });
  progressHandlers.delete(it.id);
  X.currentId = null;
  if (res.ok) {
    it.status = 'done'; it.outDir = res.outDir;
    if (res.trashed) { it.trashed = true; it.note = res.trashFailed ? 'Extracted. Some parts could not be moved to the Recycle Bin.' : 'Archive moved to the Recycle Bin.'; }
    if (it.remember && it.pw) { await addSaved(it.pw); it.remember = false; }
  }
  else if (X.stopping) { it.status = 'waiting'; }
  else if (res.wrongPassword) { it.status = 'needpw'; }
  else { it.status = 'error'; it.message = res.message; }
}

async function chooseOutRoot() {
  if ($('x-dest').value !== 'pick') { X.outRoot = null; return true; }
  const dir = await api.pickFolder('Extract archives into this folder');
  if (!dir) return false;
  X.outRoot = dir;
  return true;
}

async function extractAll(fromMenu) {
  if (X.running) return;
  if (fromMenu === true) X.outRoot = null; // right-click: always next to the archive
  else if (!(await chooseOutRoot())) return;
  X.running = true; X.stopping = false;
  setSummaryX('');
  for (const it of X.items) if (it.status === 'error') it.status = 'waiting';
  renderX();
  // Keep looping so rows the user fixes during the run are picked up too.
  for (;;) {
    if (X.stopping) break;
    const it = X.items.find((i) => i.status === 'waiting');
    if (!it) break;
    await runOne(it);
    renderX();
  }
  X.running = false;
  renderX();
  const done = X.items.filter((i) => i.status === 'done').length;
  const pw = X.items.filter((i) => i.status === 'needpw').length;
  const bad = X.items.filter((i) => i.status === 'error').length;
  const parts = [`${done} done`];
  if (pw) parts.push(`${pw} need${pw === 1 ? 's' : ''} a different password`);
  if (bad) parts.push(`${bad} failed`);
  setSummaryX(X.stopping ? 'Stopped. ' + parts.join(', ') : parts.join(', '));
  maybeQuickClose();
}

$('x-go').onclick = () => extractAll();
$('x-stop').onclick = () => { X.stopping = true; if (X.currentId) api.cancel(X.currentId); };
$('x-clear').onclick = () => { X.items = []; setSummaryX(''); renderX(); };
$('x-browse').onclick = async (e) => { e.stopPropagation(); addArchives(await api.pickFiles('extract')); };
$('x-drop').onclick = async (e) => { if (e.target === $('x-drop')) addArchives(await api.pickFiles('extract')); };
$('x-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('x-go').disabled) extractAll(); });

// =====================================================================
// VIEW FILES (look inside before extracting)
// =====================================================================
const V = { item: null, entries: [], selected: new Set(), filter: '', password: '' };
const VIEW_LIMIT = 2000;

async function openView(it, password) {
  V.item = it; V.entries = []; V.selected = new Set(); V.filter = '';
  $('view-title').textContent = it.name;
  $('view-search').value = '';
  $('view-loading').hidden = false;
  $('view-pw').hidden = true;
  $('view-error').hidden = true;
  $('view-body').hidden = true;
  $('view-go').disabled = true;
  $('view-count').textContent = '';
  openModal('view-modal');
  const res = await api.inspect({ archive: it.path, password: password || it.pw || $('x-pw').value });
  if (V.item !== it) return; // dialog was opened for another archive
  $('view-loading').hidden = true;
  if (!res.ok && res.wrongPassword && !res.entries) {
    // File names are locked too: ask for the password here.
    $('view-pw').hidden = false;
    $('view-pw-input').value = '';
    $('view-pw-input').focus();
    if (password) { $('view-error').hidden = false; $('view-error').textContent = 'That password did not work.'; }
    return;
  }
  if (!res.ok && !res.entries) { $('view-error').hidden = false; $('view-error').textContent = res.message; return; }
  if (res.ok && res.needed) { V.password = res.password; } else { V.password = ''; }
  if (!res.ok && res.wrongPassword) {
    // We can see names, but no password works yet. Still let the user pick files.
    $('view-error').hidden = false;
    $('view-error').textContent = 'Files are locked. Type the right password in the main window before you extract.';
    V.password = null;
  }
  V.entries = res.entries;
  const keep = it.files ? new Set(it.files) : null;
  for (const e of V.entries) if (!keep || keep.has(e.path)) V.selected.add(e.path);
  $('view-body').hidden = false;
  renderView();
}

function viewMatches() {
  const f = V.filter.toLowerCase();
  return f ? V.entries.filter((e) => e.path.toLowerCase().includes(f)) : V.entries;
}

function renderView() {
  const ul = $('view-list');
  ul.textContent = '';
  const shown = viewMatches();
  for (const e of shown.slice(0, VIEW_LIMIT)) {
    const li = el('li');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = V.selected.has(e.path);
    cb.setAttribute('aria-label', e.path);
    const toggle = () => { if (cb.checked) V.selected.add(e.path); else V.selected.delete(e.path); updateViewCount(); };
    cb.addEventListener('change', toggle);
    li.addEventListener('click', (ev) => { if (ev.target !== cb) { cb.checked = !cb.checked; toggle(); } });
    const p = el('span', 'p'); const b = el('bdi', null, e.path); p.appendChild(b); p.title = e.path;
    li.appendChild(cb); li.appendChild(p); li.appendChild(el('span', 's', fmtSize(e.size)));
    ul.appendChild(li);
  }
  $('view-more').hidden = shown.length <= VIEW_LIMIT;
  $('view-more').textContent = `Showing ${VIEW_LIMIT} of ${shown.length} files. Use search to find the rest.`;
  updateViewCount();
}

function updateViewCount() {
  const shown = viewMatches();
  const allOn = shown.length > 0 && shown.every((e) => V.selected.has(e.path));
  $('view-all').checked = allOn;
  $('view-all').indeterminate = !allOn && shown.some((e) => V.selected.has(e.path));
  let size = 0;
  for (const e of V.entries) if (V.selected.has(e.path)) size += e.size;
  $('view-count').textContent = `${V.selected.size} of ${plural(V.entries.length, 'file')} selected · ${fmtSize(size)}`;
  $('view-go').disabled = V.selected.size === 0;
}

$('view-all').addEventListener('change', () => {
  const on = $('view-all').checked;
  for (const e of viewMatches()) { if (on) V.selected.add(e.path); else V.selected.delete(e.path); }
  renderView();
});
let searchTimer = null;
$('view-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { V.filter = $('view-search').value; renderView(); }, 120);
});
$('view-pw-go').onclick = () => { const p = $('view-pw-input').value; if (p) openView(V.item, p); else $('view-pw-input').focus(); };
$('view-pw-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('view-pw-go').click(); });

$('view-go').onclick = async () => {
  const it = V.item;
  if (!it || !V.selected.size) return;
  const all = V.selected.size === V.entries.length;
  it.files = all ? null : [...V.selected];
  it.total = V.entries.length;
  if (V.password) { it.pw = V.password; it.known = true; }
  closeModal('view-modal');
  if (X.running) { it.status = 'waiting'; renderX(); return; }
  if (!(await chooseOutRoot())) { renderX(); return; }
  await runOne(it);
  renderX();
};

// =====================================================================
// COMPRESS
// =====================================================================
const C = { files: [], running: false, id: null };

async function addFiles(paths) {
  const stats = await api.stat(paths);
  for (const s of stats) {
    if (C.files.some((f) => f.path === s.path)) continue;
    C.files.push(s);
  }
  renderC();
}

function renderC() {
  const list = $('c-list');
  list.textContent = '';
  for (const f of C.files) {
    const li = el('li', 'item');
    const main = el('div', 'main');
    main.appendChild(icon(f.isDir ? 'folder' : 'file', 'ficon'));
    const name = el('span', 'name', f.name); name.title = f.path;
    main.appendChild(name);
    main.appendChild(el('span', 'size', f.isDir ? 'Folder' : fmtSize(f.size)));
    if (!C.running) main.appendChild(iconButton('x', 'Remove from list', () => { C.files = C.files.filter((x) => x !== f); renderC(); }));
    li.appendChild(main);
    list.appendChild(li);
  }
  const n = C.files.length;
  $('c-head').hidden = n === 0;
  $('c-count').textContent = plural(n, 'item');
  $('c-drop').classList.toggle('small', n > 0);
  $('c-go').disabled = C.running || n === 0;
  $('c-stop').hidden = !C.running;
  $('c-clear').hidden = C.running;
}

function setCProgress(pct, text) {
  $('c-progress').hidden = false;
  $('c-pct').textContent = `${pct}%`;
  $('c-pbar').style.width = `${pct}%`;
  if (text) $('c-ptext').textContent = text;
}

// quick: { outPath } for "Compress to ZIP" from the right-click menu (plain .zip, no dialog)
async function createArchive(quick) {
  if (C.running || !C.files.length) return;
  const format = quick ? 'zip' : $('c-format').value;
  const stem = C.files.length === 1 ? C.files[0].name.replace(/\.[^.]+$/, '') || C.files[0].name : 'Archive';
  const outPath = quick ? quick.outPath : await api.pickSave({ defaultName: `${stem}.${format}`, format });
  if (!outPath) return;
  C.running = true; C.id = uid();
  $('c-summary').textContent = '';
  renderC();
  setCProgress(0, 'Compressing…');
  progressHandlers.set(C.id, (pct) => setCProgress(pct));
  const res = await api.create({
    id: C.id, files: C.files.map((f) => f.path), outPath, format,
    password: quick ? '' : $('c-pw').value, level: Number($('c-level').value),
    volumeMB: quick ? 0 : Number($('c-split').value),
  });
  progressHandlers.delete(C.id);
  C.running = false;
  renderC();
  const sum = $('c-summary');
  sum.textContent = '';
  if (res.ok) {
    setCProgress(100, 'Done');
    const name = res.outPath.split(/[\\/]/).pop();
    const what = res.parts > 1 ? `${res.parts} parts (${name}, …)` : name;
    sum.appendChild(document.createTextNode(`Saved ${what}${res.warning ? ' (some files were skipped)' : ''}. `));
    const a = el('button', 'link', 'Show in folder');
    a.onclick = () => api.show(res.outPath);
    sum.appendChild(a);
  } else {
    $('c-progress').hidden = true;
    sum.textContent = `Failed: ${res.message}`;
  }
  C.lastOk = !!res.ok;
  maybeQuickClose();
}

$('c-go').onclick = () => createArchive();
$('c-stop').onclick = () => { if (C.id) api.cancel(C.id); };
$('c-clear').onclick = () => { C.files = []; $('c-summary').textContent = ''; $('c-progress').hidden = true; renderC(); };
$('c-browse').onclick = async (e) => { e.stopPropagation(); addFiles(await api.pickFiles('compress')); };
$('c-drop').onclick = async (e) => { if (e.target === $('c-drop')) addFiles(await api.pickFiles('compress')); };

// =====================================================================
// DRAG AND DROP (whole window, goes to the open tab)
// =====================================================================
let dragDepth = 0;
const modalOpen = () => [...document.querySelectorAll('.modal-bg')].some((m) => !m.hidden);
window.addEventListener('dragenter', (e) => { e.preventDefault(); if (!modalOpen() && ++dragDepth === 1) $('overlay').hidden = false; });
window.addEventListener('dragleave', (e) => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('overlay').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0; $('overlay').hidden = true;
  if (modalOpen()) return;
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (!paths.length) return;
  if (tab === 'extract') addArchives(paths);
  else if (!C.running) addFiles(paths);
});

// Files opened with "Open with MyArchiver"
// =====================================================================
// RIGHT-CLICK MENU, "OPEN WITH" AND DOUBLE-CLICK
// =====================================================================
const LAUNCH = { quick: false, platform: '', version: '' };
let quickClosePlanned = false;

function showTab(name) { document.querySelector(`[data-tab="${name}"]`).click(); }

api.onCli(async ({ action, files }) => {
  if (action === 'add' || action === 'zip') {
    showTab('compress');
    if (C.running) { await addFiles(files); return; }
    if (action === 'zip') {
      C.files = [];
      $('c-summary').textContent = '';
      await addFiles(files);
      const outPath = await api.quickZipPath(C.files.map((f) => f.path));
      if (outPath) await createArchive({ outPath });
    } else {
      await addFiles(files);
    }
    return;
  }
  showTab('extract');
  const mode = action === 'extract-here' ? 'here' : action === 'extract-folder' ? 'folder' : null;
  await addArchives(files, mode);
  if (mode && !X.running) extractAll(true); // a running job picks the new rows up by itself
});

// Close by itself after right-click work, but only when all of it went well.
function maybeQuickClose() {
  if (!LAUNCH.quick || quickClosePlanned) return;
  if (X.running || C.running) return;
  const xBad = X.items.some((i) => i.status !== 'done');
  const cBad = C.files.length > 0 && C.lastOk === false;
  if (xBad || cBad) { LAUNCH.quick = false; return; } // stay open so the user sees the problem
  quickClosePlanned = true;
  setTimeout(() => {
    quickClosePlanned = false;
    if (X.running || C.running || X.items.some((i) => i.status !== 'done')) return;
    api.quit();
  }, 1500);
}
// Any click in the window means the user wants it to stay.
window.addEventListener('mousedown', () => { LAUNCH.quick = false; }, true);

// =====================================================================
// SETTINGS
// =====================================================================
$('settings').onclick = async () => {
  const st = await api.settingsGet();
  $('set-updates').checked = st.checkUpdates;
  $('set-check-result').textContent = '';
  openModal('settings-modal');
};
$('set-default').onclick = () => api.openDefaultApps();
$('set-updates').addEventListener('change', () => api.settingsSet({ checkUpdates: $('set-updates').checked }));
$('set-logs').onclick = () => api.openLogs();
$('set-project').onclick = () => api.openLink('project');

$('set-check').onclick = async () => {
  const out = $('set-check-result');
  out.textContent = 'Checking…';
  $('set-check').disabled = true;
  const r = await api.updateCheck();
  $('set-check').disabled = false;
  if (!r.ok) { out.textContent = r.message; return; }
  if (r.newer) { out.textContent = `Version ${r.latest} is ready.`; showUpdate(r.latest); }
  else if (!r.latest) out.textContent = 'No releases yet.';
  else out.textContent = `You have the newest version (${r.current}).`;
};

// Update banner
let updVersion = '';
function showUpdate(v) {
  updVersion = v;
  $('upd-ver').textContent = v;
  $('update-banner').hidden = false;
}
api.onUpdate(({ version }) => showUpdate(version));
$('upd-get').onclick = () => api.openLink('release');
$('upd-skip').onclick = () => { api.settingsSet({ skipVersion: updVersion }); $('update-banner').hidden = true; };
$('upd-close').onclick = () => { $('update-banner').hidden = true; };

// About and licenses
let ABOUT = null;
async function loadAbout() {
  if (!ABOUT) ABOUT = await api.about();
  return ABOUT;
}
$('set-licenses').onclick = async () => {
  const a = await loadAbout();
  $('lic-7z-ver').textContent = a.sevenZip;
  $('lic-electron').textContent = a.electron;
  $('lic-7z').textContent = a.sevenZipLicense || 'License file not found.';
  $('lic-app').textContent = a.appLicense || 'License file not found.';
  $('lic-chromium').hidden = !a.hasChromiumLicenses;
  openModal('lic-modal');
};
$('lic-7z-src').onclick = () => api.openLink('7zip-source');
$('lic-7z-home').onclick = () => api.openLink('7zip-home');
$('lic-chromium').onclick = () => api.openChromiumLicenses();

api.launchInfo().then(async (info) => {
  Object.assign(LAUNCH, info);
  $('default-row').hidden = info.platform !== 'win32';
  const a = await loadAbout();
  $('about-text').textContent = `MyArchiver ${a.version}. Free and open source (MIT license). Made by krswlabs. Uses 7-Zip ${a.sevenZip} by Igor Pavlov.`;
  $('set-project').hidden = !a.hasRepo;
  $('update-block').hidden = !a.hasRepo;
});

loadSaved();
renderX();
renderC();
