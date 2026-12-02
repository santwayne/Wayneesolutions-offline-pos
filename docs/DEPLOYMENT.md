# Offline POS — deployment guide

Step-by-step for the Wayne E Solutions team: build the software once, then install it at each outlet.

```
 A. Build (once per release, in office)        B. Install (at each outlet)
 ─────────────────────────────────────         ───────────────────────────
 1. Windows installer  (.exe)                  1. Prepare the PC
 2. Owner app          (.apk / stores)         2. Install counter app + first-run setup
 3. Test release                               3. Remote access (VPN) + background service
                                               4. Pair owner phone
                                               5. Prove it works with the owner
                                               6. Hand over
```

---

## A. Build the release

### A1. Windows installer — on a Windows 10/11 PC
Needs: Node.js 20 LTS, Git, and **Visual Studio Build Tools** (C++ workload) for the database module.

```powershell
git clone https://github.com/santwayne/Wayneesolutions-offline-pos.git
cd Wayneesolutions-offline-pos
npm install
npm run build -w packages/shared
npm run build -w apps/local-api
npm test                                   # must show 21 passed
$env:CSC_LINK="C:\certs\wayne-codesign.pfx"; $env:CSC_KEY_PASSWORD="****"   # code-signing certificate
npm run dist:win -w apps/desktop
```
Output: `apps/desktop/release/Offline POS Setup 1.0.0.exe`

- Always sign the installer. Unsigned installers show a red SmartScreen warning and look unsafe to clients.
- Change the version in `apps/desktop/package.json` for every release.

### A2. Owner app
```bash
cd apps/mobile
npm install
npx eas login                       # Wayne E Solutions Expo account
npm run build:apk                   # APK for demo / direct install
npm run build:android               # .aab for Google Play
npm run build:ios                   # iPhone (TestFlight / App Store) — needs Apple developer account
```
- For a demo, send the APK link to the client's Android phone. iPhone needs TestFlight.
- Google Play: use the **organization** account (personal accounts need a 12-tester, 14-day closed test).

### A3. Test the release (office)
1. Install the `.exe` on a spare Windows PC.
2. First run → setup → run `npm run seed:demo` only on test machines, or enter a small menu by hand.
3. Run section B5 checks yourself before taking it to a client.

---

## B. Install at the outlet

### B1. Prepare the PC (30 min)
- [ ] Windows 10/11 **Pro**, updated, admin password known only to us + owner.
- [ ] **BitLocker** on C: (Settings → Privacy & security → Device encryption / BitLocker). Give the BitLocker recovery key to the owner.
- [ ] Separate **standard** Windows account for staff.
- [ ] **UPS** on PC + router + modem; UPS software shuts the PC down after 10 min on battery.
- [ ] Printer driver installed, test page prints; cash drawer cable in printer RJ11 port.
- [ ] USB backup drive plugged in, named "POS BACKUP".
- [ ] Set Windows to never sleep (Power settings).

### B2. Install the counter app (15 min)
1. Run `Offline POS Setup x.y.z.exe` → Next → Install.
2. App opens → **Welcome — set up this outlet**:
   - Outlet name
   - Manager account: username, password (8+), PIN
   - Owner account: name, username, password (8+)
3. **Recovery key** appears → write it on paper → give to the owner. (Can be shown again later in Admin → Backups with the admin password.)
4. Sign in as manager → **Admin**:
   - **Settings**: address, phone, GSTIN, FSSAI, bill prefix, *prices include GST* (ask the owner how their menu is priced), printer, **backup folder = USB drive** (e.g. `E:\POS-Backups`), backup time → **Save** → *Print test page*.
   - **Menu**: categories + items (price, GST %, track stock for bottles/packed items).
   - **Tables**: names and areas.
   - **Staff**: one account + PIN per cashier.

### B3. Remote access + background service (20 min)
Pick with the client:

| | **Tailscale** (recommended) | **WireGuard** (strictest) |
|---|---|---|
| Works behind Jio/Airtel CGNAT | ✅ yes | ❌ needs a static public IP |
| Router changes | none | forward UDP 51820 |
| Third party | Tailscale sees device names/connection info (not sales data) | none |
| Guide | `deployment/tailscale/README.md` | `deployment/wireguard/README.md` |

**Tailscale steps (short):**
1. Create the Tailscale account in the **client's** name/email.
2. Install Tailscale on the outlet PC → sign in → admin console → *Disable key expiry* for this PC.
3. Get the PC's VPN IP: open PowerShell → `tailscale ip -4` → e.g. `100.84.12.7`.
4. Set the ACL from `deployment/tailscale/README.md` (phone may reach only port 4310 on the PC).

**Install the background service** — PowerShell **as Administrator**, in the `deployment\windows` folder from the repo (copy it on a USB stick):
```powershell
powershell -ExecutionPolicy Bypass -File install-service.ps1 -VpnAddress 100.84.12.7
```
This:
- locks `C:\ProgramData\OfflinePOS` to SYSTEM/Administrators,
- registers **OfflinePOS-API** to start at boot and restart if it stops,
- sets the firewall so port 4310 is reachable **only** from the VPN,
- prints `Health check OK` at the end.

For WireGuard: `-VpnAddress 10.70.0.1 -VpnSubnets 10.70.0.0/24`.

Restart the PC once and confirm the counter app opens and bills normally.

### B4. Pair the owner phone (5 min)
1. Owner's phone: install **Tailscale** (same account) and the **Outlet Owner** app.
2. Counter PC → Admin → **Owner phones** → *Show pairing code* (valid 10 minutes, works once).
3. Phone app → **Scan pairing QR** → enter owner username + password → *Pair this phone*.
4. Dashboard opens showing "● Live from outlet".

### B5. Prove it works — with the owner watching
- [ ] Unplug the outlet internet → make 3 bills (one dine-in with KOT, one takeaway, one UPI) → all print, no errors.
- [ ] Plug internet back → owner phone on **mobile data (Wi-Fi off)** shows the 3 bills within 30 seconds.
- [ ] Cancel one test bill → owner gets the alert.
- [ ] Turn the PC off → phone shows **Outlet offline**.
- [ ] Turn it on → service starts by itself, phone goes live again.
- [ ] Admin → Backups → *Back up now* → file appears on the USB drive.
- [ ] Remove a test phone in Admin → Owner phones → it can no longer connect.
- [ ] From another device on the outlet Wi-Fi (not on VPN), `http://<PC LAN IP>:4310` does **not** open.

### B6. Hand over
Give the owner, on paper: owner username, recovery key, BitLocker key, Tailscale account login. Explain:
- Remote view needs PC + router + internet on; billing works without internet.
- No cloud copy — the USB backup drive and recovery key are the only way back if the PC is lost.
- Bills are never deleted; cancelled bills stay on record with a credit note. Record-keeping as advised by their accountant.

Then have the owner sign the acceptance sheet (guide milestone M6: one-week pilot before full sign-off).

---

## C. Updates

1. Build the new installer (A1) with a higher version.
2. At the outlet: close the counter app → run the new `.exe` → it upgrades in place. Data in `C:\ProgramData\OfflinePOS` is untouched; database changes apply automatically on start.
3. Restart the background service: `Restart-ScheduledTask OfflinePOS-API` (or reboot).
4. Take a manual backup **before** every update.

---

## D. Troubleshooting

| Problem | Check |
|---|---|
| Counter app says "Starting the billing service…" | Task Scheduler → *OfflinePOS-API* running? Look at `C:\ProgramData\OfflinePOS\logs\api.log`. Reboot. |
| Phone: "Outlet offline" | PC on? Internet on? Tailscale connected on **both** PC and phone? Run `tailscale status` on the PC. |
| Phone: "This phone's access was removed" | It was removed in Admin → Owner phones. Pair again. |
| Pairing says "code wrong or expired" | Codes last 10 minutes and work once — show a new one. |
| Bill saved but didn't print | Settings → Printer → *Print test page*. For LAN printers check the IP. The bill is safe; reprint from Bills. |
| "Open a shift before billing" | Shift & Cash → Open shift. |
| Backup failed alert | USB drive unplugged or full. Plug it in → Admin → Backups → *Back up now*. |
| PC died | New PC → install → restore from the USB backup with the recovery key (Admin → Backups). |
| Forgot manager password | Another admin can reset it in Staff. If no admin is left, contact Wayne E Solutions support. |

## E. Uninstall
`deployment\windows\uninstall-service.ps1` (as Administrator) removes the service and firewall rule. Data is left in `C:\ProgramData\OfflinePOS` — take a backup before deleting anything.
