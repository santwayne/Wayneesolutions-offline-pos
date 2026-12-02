# Offline POS — status (2 Dec 2026)

Built from "Offline_POS_Remote_Monitoring_Developer_Guide.docx" for a restaurant/cafe. Repo: santwayne/Wayneesolutions-offline-pos.

## Built
- **apps/local-api** — orders/KOT, GST billing, credit-note cancellation, shifts & cash, owner alerts, phone pairing + instant revocation,
  VPN-only network guard, encrypted local backups/restore, ESC/POS + HTML printing. Records are protected by SQLite triggers. 21 tests.
- **apps/desktop** — Electron + React counter app: setup, PIN login, tables/takeaway/delivery billing, KOT, bill & split payment, bills
  (reprint/cancel), shift & cash drawer, admin (reports, menu, tables, stock & purchases, staff, owner phones with QR pairing, backups, settings).
  Electron supervises the API if the background service isn't running. Verified end-to-end in a browser against the real API.
- **apps/mobile** — Expo owner app: QR pairing, device login, live dashboard (20 s poll), bills, staff activity, alerts, stock.
  Tokens in Keychain/Keystore; business data memory-only, cleared on background.
- **deployment/** — Windows background service (Task Scheduler, bundled runtime), firewall, Tailscale and WireGuard guides.
- **docs/** — INSTALL, BUILD, TEST-CHECKLIST.

## Not yet verified (needs real hardware)
1. Build the signed Windows installer on a Windows PC (`docs/BUILD.md`) and run the INSTALL.md §4 checks.
2. Build the APK with EAS and test pairing over Tailscale from mobile data.
3. Test the exact thermal printer + cash drawer model.
4. Week-long pilot at one outlet (guide milestone M6) before selling widely.

## Possible V2
Multiple counters on one outlet, WhatsApp daily summary to the owner, Petpooja-style online order import, multi-outlet view.
