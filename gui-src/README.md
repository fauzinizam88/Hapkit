# Haptic Force Engine (desktop app source)

The Electron + React app that drives the Hapkit for the Newton's-laws experiments.
Students should use the installer (`HapticForceEngine_Setup_2.0.0.exe`); this folder is for developers.

## Run locally

Prerequisite: Node.js.

The quickest way is to double-click `run-local.bat` in the project root. It installs dependencies on the
first run, builds the app and opens it in its desktop window.

By hand, from this folder:

```powershell
npm install
npm run build
npx electron main.js
```

No API keys or `.env` file are needed.

For development with live reload, run `npm run dev` (Vite on port 3000), then `npm run electron-dev` in a second
terminal. Dev mode keeps the menu bar and opens DevTools; the installed app has neither.

## Checks

```powershell
npm run lint        # type check
npm test            # unit tests (physics, serial protocol, file encoding)
npm run test:e2e    # Playwright end-to-end tests
```

GitHub Actions runs `lint`, `test` and `build` on every push (`.github/workflows/ci.yml`).

The end-to-end tests against the real firmware are opt-in. They compile `HapticFirmware.ino` with Zig (downloaded
on first use) and must run from PowerShell, not Git Bash:

```powershell
$env:HAPKIT_FIRMWARE_E2E = "1"; npm run test:e2e:firmware
```

## Build the Windows installer

1. From this folder: `npm run dist-win` (builds and packages into `dist-exe/`).
2. From the project root, compile the Inno Setup script:

   ```powershell
   & "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" "Haptic Force Engine.iss"
   ```

   This writes `HapticForceEngine_Setup_<version>.exe` to the project root. The version is read from the packaged
   app, which takes it from `package.json`: bump it there only (and in the user guide, `README.txt`). Installers are not committed to
   git (they exceed GitHub's 100 MB file limit).

## Contact

Ir. Dr. Muhammad Iftishah Bin Ramdan, <shahramdan@usm.my>
School of Mechanical Engineering, Tuanku Syed Sirajuddin Engineering Campus, 14300, Nibong Tebal, Pulau Pinang
