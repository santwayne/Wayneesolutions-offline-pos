# Removes the background service and firewall rules. Data in C:\ProgramData\OfflinePOS is NOT touched.
Unregister-ScheduledTask -TaskName "OfflinePOS-API" -Confirm:$false -ErrorAction SilentlyContinue
Get-NetFirewallRule -DisplayName "OfflinePOS*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Write-Host "Service and firewall rules removed. Business data was left in place."
