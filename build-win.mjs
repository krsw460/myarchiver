// Builds the Windows app into dist/MyArchiver-win32-x64 and zips it.
// Run with: npm run build:win
import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.dirname(new URL(import.meta.url).pathname);
const build = path.join(root, 'build');
const dist = path.join(root, 'dist');
const { version } = createRequire(import.meta.url)('./package.json');

// 7-Zip files go next to the app as resources/7zip
fs.rmSync(build, { recursive: true, force: true });
fs.mkdirSync(path.join(build, '7zip'), { recursive: true });
for (const f of ['7z.exe', '7z.dll', 'License.txt']) {
  fs.copyFileSync(path.join(root, 'bin', 'win', f), path.join(build, '7zip', f));
}

const [outDir] = await packager({
  dir: root,
  out: dist,
  overwrite: true,
  platform: 'win32',
  arch: 'x64',
  name: 'MyArchiver',
  executableName: 'MyArchiver',
  icon: path.join(root, 'assets', 'icon.ico'),
  appVersion: version,
  appCopyright: 'MyArchiver. Uses 7-Zip by Igor Pavlov (LGPL).',
  win32metadata: { CompanyName: 'krswlabs', FileDescription: 'MyArchiver', ProductName: 'MyArchiver' },
  extraResource: [path.join(build, '7zip')],
  asar: true,
  prune: true,
  ignore: [/^\/(test|bin|build|dist|installer)(\/|$)/, /^\/build-win\.mjs$/, /^\/README\.md$/],
});
console.log('Built', outDir);

// Keep only the English language pack (saves about 45 MB)
const locales = path.join(outDir, 'locales');
for (const f of fs.readdirSync(locales)) if (f !== 'en-US.pak') fs.rmSync(path.join(locales, f));

// Zip it so it is one file to download
const zipName = path.join(dist, 'MyArchiver-win-x64.zip');
fs.rmSync(zipName, { force: true });
const sevenZip = path.join(root, 'bin', process.platform === 'win32' ? 'win/7z.exe' : 'linux/7zz');
if (fs.existsSync(sevenZip)) {
  execFileSync(sevenZip, ['a', '-tzip', '-mx=9', zipName, path.basename(outDir)], { cwd: dist, stdio: 'ignore' });
  console.log('Zipped', zipName);
}

// Installer (needs NSIS: "makensis" on PATH)
const setup = path.join(dist, `MyArchiver-Setup-${version}.exe`);
try {
  execFileSync('makensis', [
    '-V2',
    `-DVERSION=${version}`,
    `-DSRCDIR=${outDir}`,
    `-DOUTFILE=${setup}`,
    `-DICON=${path.join(root, 'assets', 'icon.ico')}`,
    path.join(root, 'installer', 'installer.nsi'),
  ], { stdio: 'inherit' });
  console.log('Installer', setup);
} catch (e) {
  console.log('Installer skipped:', e.code === 'ENOENT' ? 'makensis not found' : e.message);
}
