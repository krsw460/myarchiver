// Starts the app like the right-click menu does. Logs when the app closes itself.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
app.setPath('userData', process.env.UD || '/tmp/myarch-ud-cli');
require('../main.js');
const t0 = Date.now();
app.on('will-quit', () => console.log('QUIT after', Math.round((Date.now() - t0) / 100) / 10, 's'));
app.whenReady().then(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let w; while (!(w = BrowserWindow.getAllWindows()[0])) await sleep(100);
  w.webContents.on('console-message', (e) => { if (e.level !== 'info') console.log('PAGE', e.message); });
  await sleep(Number(process.env.WAIT || 6000));
  if (BrowserWindow.getAllWindows().length) {
    console.log('STILL OPEN', JSON.stringify(await w.webContents.executeJavaScript(`[X.items.map(i=>[i.name,i.mode,i.status]), C.files.map(f=>f.name), document.getElementById('c-summary').textContent, LAUNCH.quick]`)));
    if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, (await w.webContents.capturePage()).toPNG());
    app.exit(0);
  }
});
