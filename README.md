# Offline POS — local-first billing with secure remote owner monitoring

Restaurant/cafe billing that keeps working with no internet. All business records stay on the outlet PC (SQLite).
The owner sees live sales, staff activity and alerts on a phone app over an encrypted private VPN — no cloud database.

| Part | Path | Status |
|---|---|---|
| Local billing API (Express + SQLite) | `apps/local-api` | ✅ done, 21 tests passing |
| Counter billing app (Electron + React) | `apps/desktop` | 🚧 in progress |
| Owner phone app (Expo React Native) | `apps/mobile` | ⏳ to do |
| Windows service, firewall, VPN guides | `deployment/` | ⏳ to do |

See **HANDOFF.md** for exactly what is built and what is left.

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
