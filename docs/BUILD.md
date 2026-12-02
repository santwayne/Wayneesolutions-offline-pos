# Building releases

## Windows installer (counter app + bundled API)
Build on a Windows machine (native `better-sqlite3` must be compiled for Electron on Windows):
```powershell
npm install
npm run build -w packages/shared
npm run build -w apps/local-api
npm run dist:win -w apps/desktop      # -> apps/desktop/release/Offline POS Setup 1.0.0.exe
```
- **Code signing:** set `CSC_LINK` (path/URL to the .pfx) and `CSC_KEY_PASSWORD` before `dist:win`. Unsigned builds trigger SmartScreen warnings — don't ship them to clients.
- The API is unpacked from the asar (`asarUnpack`) so the service script can run it with the bundled runtime.

## Owner app
```bash
cd apps/mobile
npm install
npx eas login                 # Wayne E Solutions Expo account
npm run build:apk             # Android APK for demos / sideloading
npm run build:android         # Play Store .aab
npm run build:ios             # App Store / TestFlight
```
Play Store: use the Wayne E Solutions **organization** developer account (personal accounts need a 12-tester, 14-day closed test first).

## Checks before every release
```bash
npm test                                   # API tests
npm run typecheck -w apps/desktop
(cd apps/mobile && npx tsc --noEmit)
```
