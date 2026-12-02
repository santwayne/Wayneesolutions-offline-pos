# Offline POS — handoff / resume notes (2 Dec 2026)

Built from "Offline_POS_Remote_Monitoring_Developer_Guide.docx". Restaurant/cafe flavour. Target repo: Wayneesolutions/offline-pos (must be created empty by Pankaj; Claude can't create org repos).

## Done
- apps/local-api (Express + TS + better-sqlite3) — COMPLETE, 21 tests passing (`npm test`).
  - Schema with triggers: invoices/lines/payments/credit notes/audit/stock can't be deleted or edited.
  - Orders, KOT, billing (GST CGST/SGST, inclusive/exclusive, round-off, bill discount w/ reason), cancel = credit note.
  - Shifts, cash drawer events, expected cash vs counted -> variance alert.
  - Owner alerts: bill cancelled, reprint, high discount, void after KOT, drawer no-sale, cash short, price change, failed logins, phone paired/revoked, backup failed.
  - Auth: PIN/password at counter (localhost only), phone pairing code -> device token, device login, refresh rotation, instant revocation, phone read-only.
  - Network guard: only 127.0.0.1 + VPN CIDRs (100.64.0.0/10, 10.70.0.0/24); binds 127.0.0.1 + POS_VPN_BIND.
  - Encrypted local backups (AES-256-GCM), recovery key, restore with safety backup, scheduler.
  - Printing: ESC/POS network printer or HTML receipt lines.
  - Demo seed: `npm run seed:demo -w apps/local-api`.
- apps/desktop (Electron + React) — IN PROGRESS: main.ts, preload, api.ts, ui.tsx, App, Setup, Login, Billing, BillModal, Bills, Shift written.

## Remaining
1. desktop: screens/Admin.tsx (tabs: Menu, Tables, Stock & purchases, Users, Phones pairing+QR+revoke, Backups, Settings, Reports) + styles.css; `npm install`, typecheck, run in browser via `npm run dev:web` and screenshot.
2. apps/mobile (Expo React Native owner app): pair (code/QR), device login, dashboard (poll 20s, connection states, last updated), invoices, reports, staff, alerts, inventory; expo-secure-store; memory-only data; clear on background.
3. deployment/: Windows service install (node-windows/nssm), firewall PowerShell, WireGuard + Tailscale guides, BitLocker/UPS checklist; README; docs/TEST-CHECKLIST.md.
4. Push as PR to Wayneesolutions/offline-pos once repo exists.
