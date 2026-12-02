<#
  Offline POS — install the local billing API as an always-on background service.
  Run once, as Administrator, AFTER installing "Offline POS" with the Windows installer.

  It uses only built-in Windows features (Task Scheduler + Windows Firewall), runs the API with the
  Node runtime bundled inside the Offline POS app (no separate Node install), starts it at boot as
  SYSTEM, and restarts it if it stops.

  Usage:
    powershell -ExecutionPolicy Bypass -File install-service.ps1 -VpnAddress 100.101.102.103
    (VpnAddress = this PC's Tailscale/WireGuard IP. Leave it out for counter-only use.)
#>
param(
  [string]$VpnAddress = "",
  [string]$VpnSubnets = "100.64.0.0/10,10.70.0.0/24",
  [int]$Port = 4310,
  [string]$AppDir = "$env:ProgramFiles\Offline POS"
)
$ErrorActionPreference = "Stop"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this script as Administrator."
}
$exe = Join-Path $AppDir "Offline POS.exe"
$server = Join-Path $AppDir "resources\app.asar.unpacked\node_modules\@pos\local-api\dist\server.js"
if (-not (Test-Path $exe)) { throw "Offline POS is not installed at $AppDir" }
if (-not (Test-Path $server)) { throw "Local API not found at $server" }

# 1. Data folder: only SYSTEM and Administrators may read it (database, keys, logs, backups).
$data = Join-Path $env:ProgramData "OfflinePOS"
New-Item -ItemType Directory -Force -Path $data | Out-Null
icacls $data /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" | Out-Null
Write-Host "Data folder locked down: $data"

# 2. Machine-wide settings, read by both the service and the desktop app.
[Environment]::SetEnvironmentVariable("POS_PORT", "$Port", "Machine")
[Environment]::SetEnvironmentVariable("POS_VPN_BIND", $VpnAddress, "Machine")
[Environment]::SetEnvironmentVariable("POS_ALLOWED_REMOTE_CIDRS", $VpnSubnets, "Machine")
[Environment]::SetEnvironmentVariable("POS_DATA_DIR", $data, "Machine")

# 3. Launcher: runs the bundled Electron binary as plain Node.
$launcher = Join-Path $data "run-api.cmd"
@"
@echo off
set ELECTRON_RUN_AS_NODE=1
set POS_PORT=$Port
set POS_VPN_BIND=$VpnAddress
set POS_ALLOWED_REMOTE_CIDRS=$VpnSubnets
set POS_DATA_DIR=$data
"$exe" "$server"
"@ | Set-Content -Encoding ASCII $launcher

# 4. Scheduled task: at boot, as SYSTEM, restart every minute on failure, never time out.
$task = "OfflinePOS-API"
Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$launcher`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Background service '$task' installed and started."

# 5. Firewall.
& (Join-Path $PSScriptRoot "firewall.ps1") -Port $Port -VpnSubnets $VpnSubnets -AppDir $AppDir

Start-Sleep -Seconds 4
try {
  $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/v1/health" -TimeoutSec 5
  Write-Host "Health check OK (version $($h.version))." -ForegroundColor Green
} catch {
  Write-Warning "API did not answer yet. Check $data\logs\api.log"
}
