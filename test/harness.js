// Test runner: starts the real app, drives the page, saves screenshots.
const { app, BrowserWindow, safeStorage } = require('electron');
const fs = require('fs');
app.setPath('userData', '/tmp/myarch-userdata');
if (process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'basic'); // test only
require('../main.js');
const out = process.env.SHOTS || '/tmp/shots';
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(w, name) { const img = await w.webContents.capturePage(); fs.writeFileSync(`${out}/${name}.png`, img.toPNG()); }
app.whenReady().then(async () => {
  if (process.platform === 'linux' && safeStorage.setUsePlainTextEncryption) safeStorage.setUsePlainTextEncryption(true); // test only
  let w; while (!(w = BrowserWindow.getAllWindows()[0])) await sleep(100);
  w.webContents.on('console-message', (e) => console.log('PAGE', e.level, e.message));
  await new Promise((r) => w.webContents.once('did-finish-load', r));
  await sleep(1000);
  const js = (c) => w.webContents.executeJavaScript(c).catch((e) => { console.log('JS ERR', e.message); app.exit(1); });
  const waitIdle = async () => { for (let i = 0; i < 150; i++) { await sleep(200); if (!(await js('X.running'))) return; } };
  console.log('SAFESTORAGE', safeStorage.isEncryptionAvailable());
  console.log('PWSAVE', JSON.stringify(await js(`api.pwSave(['dog','x1'])`)));
  await js(`loadSaved()`);
  await js(`document.getElementById('x-pw').value='cat'; document.getElementById('x-trash').checked=true; extractAll();`);
  await waitIdle();
  console.log('STATE', JSON.stringify(await js('X.items.map(i=>[i.name,i.status,i.outDir||i.message||"",i.note||""])')));
  await shot(w, '1-after-extract');
  // view files
  await js(`addArchives(['/tmp/t3/arch/flat.zip'])`); await sleep(400);
  await js(`openView(X.items.find(i=>i.name==='flat.zip'))`); await sleep(800);
  await js(`V.selected.delete(V.entries[0].path); renderView();`);
  await shot(w, '2-view-dialog');
  await js(`document.getElementById('view-go').click()`); await sleep(1500);
  console.log('VIEW EXTRACT', JSON.stringify(await js(`(()=>{const i=X.items.find(i=>i.name==='flat.zip');return [i.status,i.outDir,i.files]})()`)));
  // header-encrypted archive view needing password from saved list
  await js(`addArchives(['/tmp/t3/arch/hdr2.7z'])`); await sleep(300);
  await js(`document.getElementById('x-pw').value=''; openView(X.items.find(i=>i.name==='hdr2.7z'))`); await sleep(800);
  console.log('VIEW HDR (saved pw dog)', await js(`V.entries.length + ' pw=' + V.password`));
  await js(`closeModal('view-modal')`);
  // needs-password row
  await js(`addArchives(['/tmp/t3/arch/fish.7z']); setTimeout(()=>extractAll(),200)`); await sleep(500); await waitIdle();
  await shot(w, '3-needpw');
  await js(`(async()=>{const it=X.items.find(i=>i.name==='fish.7z'); it.pw='fish'; it.remember=true; await runOne(it); renderX();})()`); await sleep(1500);
  console.log('FISH', await js(`X.items.find(i=>i.name==='fish.7z').status`), 'SAVED', JSON.stringify(await js('PW.list')));
  await js(`document.getElementById('x-saved').click()`); await sleep(500);
  await shot(w, '4-saved-passwords');
  await js(`closeModal('pw-modal'); document.querySelector('[data-tab="compress"]').click(); addFiles(['/tmp/t3/src']);`);
  await sleep(500);
  await js(`document.getElementById('c-split').value='100'`);
  await shot(w, '5-compress');
  app.exit(0);
});
