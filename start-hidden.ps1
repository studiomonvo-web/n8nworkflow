# Dipakai Scheduled Task (hidden, tanpa jendela). Log ke n8n.log
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
try {
  $existing = Get-NetTCPConnection -LocalPort 5678 -State Listen -ErrorAction SilentlyContinue
  if ($existing) { exit 0 }
  Start-Process -FilePath "powershell.exe" -ArgumentList "-ExecutionPolicy Bypass -File `"$dir\start-n8n.ps1`"" -WorkingDirectory $dir -WindowStyle Hidden -RedirectStandardOutput "$dir\n8n.log" -RedirectStandardError "$dir\n8n.err.log"
} catch { $_ | Out-File "$dir\n8n.err.log" -Append }
