# Remote access with self-managed WireGuard (strictest — no third party)

Use this when the client wants no coordination/relay service at all. **Requirement:** the outlet internet must
have a public IP (ask the ISP for a static IP; most home/shop plans are CGNAT and will not work).
If the outlet has no public IP, use Tailscale (`../tailscale/`) or approve a relay with the client in writing —
never add a cloud proxy silently.

## Outlet side (router or PC)
Prefer running WireGuard on the outlet router (MikroTik, OPNsense, GL.iNet…). On the PC: install WireGuard for Windows.
Use `outlet-server.conf.example`. Forward **UDP 51820 only** on the router to the WireGuard host — never forward the POS port 4310.

## Owner phone
Install WireGuard, import `owner-phone.conf.example` (as a QR from the WireGuard app on the PC). One key pair per phone — never share keys.

## Then
`deployment/windows/install-service.ps1 -VpnAddress 10.70.0.1 -VpnSubnets 10.70.0.0/24`

## Checks
- From mobile data, the phone reaches `http://10.70.0.1:4310/api/v1/health` only when the tunnel is up.
- From the outlet Wi-Fi without the tunnel, port 4310 on the PC's LAN IP is refused.
- Lost phone: delete its `[Peer]` block, restart the tunnel, and Remove it in Admin → Owner phones.
