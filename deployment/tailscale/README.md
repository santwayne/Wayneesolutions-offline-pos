# Remote access with Tailscale (easiest — works behind Jio/Airtel CGNAT)

Most Indian broadband and all mobile data is behind CGNAT, so a direct WireGuard server at the outlet usually
can't receive connections. Tailscale solves this with no router changes.

**What the client must know (say this before choosing it):** Tailscale's coordination service sees device names,
IPs and when devices connect. POS data itself is end-to-end encrypted (WireGuard) — if a relay (DERP) is used it
only sees encrypted packets. No sales data is stored by Tailscale. If the client refuses any third party, use
`../wireguard/` with a static public IP instead.

## Setup (≈10 minutes)
1. Create a Tailscale account **for the client** (their email, not ours) — they own the network.
2. Outlet PC: install Tailscale, sign in, then in the admin console **disable key expiry** for this machine.
3. Note the PC's Tailscale IP (`tailscale ip -4`, looks like `100.x.y.z`).
4. Run `deployment/windows/install-service.ps1 -VpnAddress 100.x.y.z` as Administrator.
5. Owner phone: install Tailscale, sign in to the **same** account.
6. Apply the ACL below so the phone can reach only the POS port, nothing else on the outlet PC.
7. On the PC: Admin → Owner phones → Show pairing code → scan from the Owner app.
8. Test from mobile data (Wi-Fi off) — the dashboard must load.

## ACL (Tailscale admin → Access controls)
```json
{
  "tagOwners": { "tag:pos": ["autogroup:admin"], "tag:owner-phone": ["autogroup:admin"] },
  "acls": [
    { "action": "accept", "src": ["tag:owner-phone"], "dst": ["tag:pos:4310"] }
  ]
}
```
Tag the outlet PC `tag:pos` and the phone(s) `tag:owner-phone`. Remove the default "allow all" rule.

## Lost phone
1. Outlet PC → Admin → Owner phones → **Remove** (POS access ends instantly).
2. Tailscale admin console → remove the device from the network.
