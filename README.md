# MyArchiver

A small Windows app to extract and create archives. It uses 7-Zip inside.

## What it does

- Extract many archives at once (.zip, .7z, .rar, .tar, .gz, .iso and more).
- One password for all archives. If one archive has a different password, only that one stops and asks again.
- Each archive goes into its own folder, next to the archive or in a folder you choose.
- Split archives: add only part 1 (or all parts, the extra parts are skipped).
- Create .zip or .7z files, with an optional password (AES-256; .7z also hides file names).
- Drag and drop files anywhere on the window.

New in 1.1:

- **Smart folders:** if an archive holds only one folder or file, it is not put inside a second folder.
- **Saved passwords:** the app tries your saved passwords when the typed one does not work. They are locked with your Windows account (Windows DPAPI). Tick "Remember" when you type a new password for one archive.
- **Recycle Bin:** an option to move archives (all parts of split ones) to the Recycle Bin after a good extract.
- **View files:** look inside an archive and extract only the files you pick.
- **Split into parts:** cut a new archive into 25 MB, 100 MB, 700 MB, 1 GB or 4 GB parts (`name.zip.001`, `name.zip.002`, ...). Open part `.001` to extract.

## Install

1. Run `MyArchiver-Setup-1.3.0.exe`. It installs for your Windows account only (no admin needed).
2. Pick what you want: desktop shortcut, "Open with", right-click menu.

Windows may show "Windows protected your PC" because the installer is not signed.
Click **More info**, then **Run anyway**.

To remove it: **Settings > Apps > Installed apps > MyArchiver > Uninstall**.

## Windows integration (new in 1.2)

- **Right-click an archive:** Extract with MyArchiver > Extract here / Extract to its own folder / Open in MyArchiver.
- **Right-click any files or folders:** Compress with MyArchiver > Compress to ZIP / Add to archive...
- On Windows 11, these are under **Show more options** (or Shift + right-click).
- Select many files and use the menu once: they all go into one window and one job.
- When started from the right-click menu, the window closes by itself if everything worked. If something needs your attention (for example a password), it stays open.
- **Double-click:** .7z, .rar and other types that have no app yet open in MyArchiver. For .zip, or to change the default, use **Settings (gear icon) > Open Default apps**.

Command line (used by the menu):

```
MyArchiver.exe [--action=extract-here|extract-folder|add|zip] file1 file2 ...
```

## Run from the source code

You need Node.js. In this folder:

```
npm install
npm start
```

## Build the Windows app again

```
npm run build:win
```

The result is in `dist/`. To also get the installer, install NSIS so `makensis` is on PATH.

## New in 1.3

- **Update check:** at start the app asks GitHub (`krsw460/myarchiver`) for the newest release. If it is newer, a bar shows a **Download** button. Users can turn this off in Settings.
- **Error log:** errors are written to `%APPDATA%\MyArchiver\logs\myarchiver.log` (never passwords). Settings > **Open log folder**.
- **About and licenses:** Settings > **Licenses** shows the 7-Zip license (GNU LGPL + unRAR restriction), links to the 7-Zip source code, the MyArchiver MIT license, and the Electron/Chromium licenses.

## How to publish a new version

1. Change `"version"` in `package.json` (for example `1.4.0`).
2. Run `npm run build:win`.
3. On GitHub, create the repo `krsw460/myarchiver` (once) and make a new **Release** with the tag `v1.4.0`.
4. Upload `dist/MyArchiver-Setup-1.4.0.exe` to that release and publish it (not as a draft or pre-release).

Apps with an older version then show the update bar. To use another repo, change `"updateRepo"` in `package.json`.

## Files

| File | What it is |
| --- | --- |
| `main.js` | Window, file dialogs, runs 7-Zip |
| `preload.js` | Safe bridge between the page and `main.js` |
| `src/sevenzip.js` | Calls 7-Zip and reads its progress and errors |
| `src/logger.js` | Writes the local error log |
| `renderer/` | The page you see (HTML, CSS, JS) |
| `bin/win/` | 7-Zip for Windows (`7z.exe`, `7z.dll`) |
| `build-win.mjs` | Makes the Windows build, zip, and installer |
| `installer/installer.nsi` | The installer script (NSIS) |

## Limits

- It can open .rar files, but it cannot make .rar files (RAR is a closed format).
- The right-click menu uses the classic menu. On Windows 11 it is under "Show more options".

## License

MyArchiver is MIT licensed (see `LICENSE`). 7-Zip is by Igor Pavlov, under the GNU LGPL with the unRAR restriction. See `bin/win/License.txt`.
