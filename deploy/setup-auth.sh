#!/usr/bin/env bash
# Configure GitHub login for the chess app. Run on the server from the repo dir:
#   cd ~/apps/chess-review-app && ./deploy/setup-auth.sh
# Writes .env (mode 600, git-ignored) and restarts only the chess app container.
set -euo pipefail
cd "$(dirname "$0")/.."

old_secret=""
if [ -f .env ]; then
  old_secret=$(grep -E '^SESSION_SECRET=' .env | head -n1 | cut -d= -f2- || true)
fi

read -r -p "Public URL (e.g. https://chess.example.com): " public_url
public_url=${public_url%/}
read -r -p "GitHub OAuth client ID: " client_id
read -r -s -p "GitHub OAuth client secret (hidden): " client_secret
echo
read -r -p "Allowed GitHub usernames (comma separated): " users

if [ -z "$public_url" ] || [ -z "$client_id" ] || [ -z "$client_secret" ] || [ -z "$users" ]; then
  echo "All values are required." >&2
  exit 1
fi

session_secret=${old_secret:-$(openssl rand -hex 32)}

umask 077
cat > .env <<ENV
PUBLIC_URL=$public_url
GITHUB_CLIENT_ID=$client_id
GITHUB_CLIENT_SECRET=$client_secret
ALLOWED_GITHUB_USERS=$users
SESSION_SECRET=$session_secret
ENV
chmod 600 .env
echo "Wrote .env"

nice -n 15 docker compose -p chess up -d app
sleep 3
curl -s 127.0.0.1:5310/api/health
echo
