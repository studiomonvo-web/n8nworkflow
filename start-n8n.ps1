# n8n self-host launcher (localhost only)
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $dir

# Load .env (SERPAPI_API_KEY=xxx) simple key=value
$envFile = Join-Path $dir ".env"
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)\s*$') { [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process") }
  }
}
$env:N8N_HOST = "localhost"
$env:N8N_PORT = "5678"
$env:N8N_PROTOCOL = "http"
$env:N8N_SECURE_COOKIE = "false"
$env:GENERIC_TIMEZONE = "Asia/Jakarta"
$env:TZ = "Asia/Jakarta"
$env:N8N_USER_FOLDER = $dir
$env:N8N_BLOCK_ENV_ACCESS_IN_NODE = "false"
$env:N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS = "false"
$env:EXECUTIONS_DATA_PRUNE = "true"

Write-Host "n8n self-host: http://localhost:5678" -ForegroundColor Green
Write-Host "Tekan Ctrl+C untuk stop." -ForegroundColor Yellow
& (Join-Path $dir "node_modules\.bin\n8n.cmd") start
