# Offline POS — local-first billing with secure remote owner monitoring

Restaurant/cafe billing that keeps working with no internet. All business records stay on the outlet PC (SQLite).
The owner sees live sales, staff activity and alerts on a phone app over an encrypted private VPN — no cloud database.

| Part | Path | Status |
|---|---|---|
| Local billing API (Express + SQLite) | `apps/local-api` | ✅ done, 21 tests passing |
| Counter billing app (Electron + React) | `apps/desktop` | ✅ done (tested in browser; Windows installer to be built on Windows) |
| Owner phone app (Expo React Native) | `apps/mobile` | ✅ done (typechecks, Android bundle builds; APK via EAS) |
| Windows service, firewall, VPN guides | `deployment/`, `docs/` | ✅ done |
| Loopdesk table QR orders (accept at the counter → KOT) | `apps/local-api/src/services/loopdesk.ts`, `apps/desktop/src/components/QrInbox.tsx` | ✅ done, 4 tests (docs/HOW-IT-WORKS.md §5a) |

Docs: **docs/HOW-IT-WORKS.md** (how the software is used) · **docs/DEPLOYMENT.md** (build & install step by step) · **docs/INSTALL.md** (outlet checklist) · **docs/BUILD.md** (installer & APK) · **docs/TEST-CHECKLIST.md** · **HANDOFF.md** (status & next steps).

## Quick start (developer)
```bash
npm install
npm run build -w packages/shared
npm test                                  # API tests
npm run seed:demo -w apps/local-api       # demo menu, tables, users
npm run dev:api                           # API on 127.0.0.1:4310
npm run dev:web -w apps/desktop           # counter UI in the browser (dev only)
```
Demo logins: admin / PIN 1111 · ravi (cashier) / PIN 2222 · owner / owner12345 (phone app).

Built by Wayne E Solutions.
