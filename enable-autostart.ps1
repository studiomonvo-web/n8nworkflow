# Daftar task auto-start n8n saat login Windows (sekali jalan, sebagai user ini)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$action  = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dir\start-hidden.ps1`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName "n8n-selfhost" -Action $action -Trigger $trigger -Settings $settings -Description "n8n self-host localhost:5678" -Force | Out-Null
Write-Host "OK: task 'n8n-selfhost' terdaftar. n8n auto-start tiap login Windows."
