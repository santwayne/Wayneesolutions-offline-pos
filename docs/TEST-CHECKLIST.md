# Test checklist (from the developer guide, §14)

| Check | How it is covered |
|---|---|
| Create & print invoices with internet unplugged | Billing has no network dependency (only 127.0.0.1). Automated: `billing.test.ts`. Manual: INSTALL.md §4. |
| Restart PC → service & DB recover | Task Scheduler at-startup + restart-on-failure; SQLite WAL + `synchronous=FULL`. Manual. |
| Simultaneous billing on multiple counters | Out of scope for V1 (single counter). |
| Internet drops → billing continues | Same as row 1. |
| Phone on mobile data reaches dashboard | Manual (INSTALL.md §4). API side: `remote.test.ts`. |
| PC off → app shows outlet unavailable, not stale data as live | Owner app status bar switches to "Outlet offline"; data is never cached to disk. Manual. |
| Revoked phone cannot reconnect | Automated: `remote.test.ts` (live session, refresh and device login all refused). |
| API blocked from unapproved networks | Bind to 127.0.0.1 + VPN IP only; network guard (`remote.test.ts`); firewall.ps1. |
| No unintended outbound business data | App makes no outbound calls; no analytics/crash SDKs in any package. Verify with Resource Monitor / Wireshark at install. |
| No telemetry / cloud backup / crash reporting | Dependency lists contain none; backups go to a local folder only. |
| Backup, integrity check, restore to a new PC | Automated: `backup.test.ts` (encrypted, wrong key refused, restore + safety backup). Manual restore on spare PC before first client. |
| Invoices/statutory records never auto-deleted | SQLite triggers block DELETE/UPDATE on invoices, lines, payments, credit notes, audit, stock (`billing.test.ts`); no purge endpoint (`backup.test.ts`). Backup rotation deletes old backup *copies* only. |
