// Quick test of the 7-Zip wrapper. Run: npm test
const z = require('../src/sevenzip');
const fs = require('fs'); const os = require('os'); const path = require('path');
const bin = path.join(__dirname, '..', 'bin', process.platform === 'win32' ? 'win/7z.exe' : 'linux/7zz');
z.setBinary(bin);
const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'myarch-'));
  const src = path.join(d, 'folder'); fs.mkdirSync(path.join(src, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(src, 'a.txt'), 'hello');
  fs.writeFileSync(path.join(src, 'sub', 'b.txt'), 'world');
  fs.writeFileSync(path.join(src, 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 7));

  const x = path.join(d, 'x.7z');
  ok((await z.create({ files: [src], outPath: x, format: '7z', password: 'cat' }).promise).ok, 'create 7z with password');
  const r2 = await z.extract({ archive: x, password: 'dog' }).promise;
  ok(!r2.ok && r2.wrongPassword, 'wrong password is detected');
  const ins = await z.inspect(x, ['nope', 'dog', 'cat']);
  ok(ins.ok && ins.password === 'cat' && ins.entries.length >= 3, 'finds the right password from a list');
  const r3 = await z.extract({ archive: x, password: 'cat', smart: true, outRoot: path.join(d, 'o1') }).promise;
  ok(r3.ok && path.basename(r3.outDir) === 'folder' && fs.readFileSync(path.join(r3.outDir, 'a.txt'), 'utf8') === 'hello', 'smart folders: no double folder');
  const pick = ins.entries.filter((e) => /b\.txt$/.test(e.path)).map((e) => e.path);
  const r4 = await z.extract({ archive: x, password: 'cat', files: pick, outRoot: path.join(d, 'o2') }).promise;
  ok(r4.ok && fs.existsSync(path.join(r4.outDir, 'folder', 'sub', 'b.txt')) && !fs.existsSync(path.join(r4.outDir, 'folder', 'a.txt')), 'extract only selected files');
  const s = await z.create({ files: [src], outPath: path.join(d, 's.zip'), format: 'zip', level: 0, volumeMB: 1 }).promise;
  ok(s.ok && s.parts >= 3 && s.outPath.endsWith('.001'), `split into parts (${s.parts})`);
  const r5 = await z.extract({ archive: s.outPath, outRoot: path.join(d, 'o3'), smart: true }).promise;
  ok(r5.ok && fs.statSync(path.join(r5.outDir, 'big.bin')).size === 3 * 1024 * 1024, 'extract split archive');
  ok(z.volumeSet(s.outPath).length === s.parts, 'finds all parts of a split archive');
  ok(z.isLaterVolume('m.part2.rar') && !z.isLaterVolume('m.part1.rar'), 'split archive part names');
  fs.rmSync(d, { recursive: true, force: true });
})();
