<#
  Offline POS firewall rules — a second lock on top of the API's own bind address + network guard.

  Windows Firewall blocks inbound traffic by default and a Block rule always beats an Allow rule, so we do NOT add
  a block rule. Instead we (1) make sure inbound default is Block on every profile, (2) remove any program-wide
  allow rules Windows may have created for the app (e.g. after a "Allow access?" prompt), and (3) allow the POS port
  only from the VPN subnets.
#>
param([int]$Port = 4310, [string]$VpnSubnets = "100.64.0.0/10,10.70.0.0/24", [string]$AppDir = "$env:ProgramFiles\Offline POS")
$ErrorActionPreference = "Stop"

Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True -DefaultInboundAction Block

Get-NetFirewallRule -DisplayName "OfflinePOS*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$exe = Join-Path $AppDir "Offline POS.exe"
Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue |
  Where-Object { $_.Program -ieq $exe } |
  Get-NetFirewallRule | Where-Object { $_.Direction -eq "Inbound" -and $_.Action -eq "Allow" } |
  ForEach-Object { Write-Host "Removing program-wide inbound rule: $($_.DisplayName)"; Remove-NetFirewallRule -Name $_.Name }

New-NetFirewallRule -DisplayName "OfflinePOS - owner phone over VPN" -Direction Inbound -Protocol TCP -LocalPort $Port `
  -RemoteAddress ($VpnSubnets -split ",") -Action Allow -Profile Any | Out-Null
Write-Host "Firewall: inbound TCP $Port allowed only from $VpnSubnets; everything else stays blocked."
