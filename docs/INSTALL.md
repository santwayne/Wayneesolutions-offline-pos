# Installing Offline POS at an outlet

Checklist for the Wayne E Solutions installer. Tick every line before handover.

## 1. Hardware & Windows
- [ ] Windows 10/11 Pro (BitLocker needs Pro), admin access, latest updates.
- [ ] **BitLocker** turned on for the C: drive; recovery key given to the owner (not left on the PC).
- [ ] Strong Windows password; staff use a separate **standard** Windows account.
- [ ] **UPS** powers the PC, router and modem. In UPS software, set "shut down after 10 min on battery".
- [ ] Thermal printer driver installed and test page prints. Cash drawer cable in the printer's RJ11 port.
- [ ] External USB drive (or NAS) for backups, labelled "POS BACKUP".

## 2. Install the app
- [ ] Run `Offline POS Setup x.y.z.exe` (signed). Open it once — first-run setup appears.
- [ ] Enter outlet name, manager account (password + PIN) and owner account.
- [ ] **Write the backup recovery key on paper** and hand it to the owner.
- [ ] Admin → Settings: address, GSTIN, FSSAI, prices-include-GST yes/no, printer, backup folder = the USB drive, backup time.
- [ ] Admin → Menu, Tables, Staff (each cashier gets their own PIN — no shared logins).

## 3. Remote access
- [ ] Choose Tailscale (`deployment/tailscale/`) or WireGuard (`deployment/wireguard/`) **with the client**, and explain what each one sees.
- [ ] Run `deployment/windows/install-service.ps1 -VpnAddress <VPN IP>` as Administrator.
- [ ] Owner phone: install VPN app + "Outlet Owner" app → pair from Admin → Owner phones.

## 4. Prove it works (with the owner watching)
- [ ] Unplug the internet cable → make 3 bills, print them, send a KOT. Nothing errors.
- [ ] Plug it back → phone on **mobile data** shows those 3 bills within 30 s.
- [ ] Turn the PC off → phone shows "Outlet offline", not old numbers as live.
- [ ] Admin → Backups → Back up now → file appears on the USB drive.
- [ ] Cancel one test bill → owner gets the alert on the phone.
- [ ] Remove the test phone in Admin → Owner phones → it can no longer connect.

## 5. Explain to the owner
- Remote view needs the PC, router and internet on. Billing works without internet.
- There is no cloud copy. The backup drive and the recovery key are the only way back if the PC dies.
- Bills are never deleted; a cancelled bill stays on record with a credit note. Keep records as advised by their accountant.
