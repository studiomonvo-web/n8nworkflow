#!/usr/bin/env bash
# n8n launcher for the Instabox box (used by PM2 and by CLI commands like import).
# Usage: ./start-n8n.sh [n8n args...]   (no args = start server)
cd "$(dirname "$0")"
set -a; . ./.env; set +a
export PATH="$HOME/node24/bin:$PATH"
export N8N_USER_FOLDER=/data/workspace/n8n-selfhost
export GENERIC_TIMEZONE=Asia/Jakarta
export TZ=Asia/Jakarta
export N8N_PORT=5678
export N8N_HOST=5678-agqwf62th5jqarihcq66y25lty.instabox.tech
export N8N_PROTOCOL=https
export WEBHOOK_URL=https://5678-agqwf62th5jqarihcq66y25lty.instabox.tech/
export N8N_SECURE_COOKIE=true
export N8N_BLOCK_ENV_ACCESS_IN_NODE=false
export N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=false
exec ./node_modules/.bin/n8n "$@"
