// Simple local log file. Nothing is sent anywhere.
// Never pass passwords to this file.
const fs = require('fs');
const path = require('path');

const MAX = 1024 * 1024; // 1 MB, then the old log is kept as .old
let file = null;

function init(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'myarchiver.log');
    if (fs.existsSync(file) && fs.statSync(file).size > MAX) fs.renameSync(file, `${file}.old`);
  } catch (_) { file = null; }
  return file;
}

function write(level, ...parts) {
  if (!file) return;
  const msg = parts.map((p) => (p instanceof Error ? (p.stack || p.message) : typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
  const line = `${new Date().toISOString()} [${level}] ${msg.replace(/\r?\n/g, ' | ').slice(0, 4000)}\n`;
  try { fs.appendFileSync(file, line, 'utf8'); } catch (_) {}
}

module.exports = {
  init,
  dir: () => (file ? path.dirname(file) : null),
  info: (...p) => write('info', ...p),
  warn: (...p) => write('warn', ...p),
  error: (...p) => write('error', ...p),
};
