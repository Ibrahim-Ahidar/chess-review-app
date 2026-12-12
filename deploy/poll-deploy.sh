#!/usr/bin/env bash
# Auto-deploy for the chess app (issue #26). Run from cron every minute:
#   * * * * * $HOME/apps/chess-review-app/deploy/poll-deploy.sh >> $HOME/apps/chess-deploy.log 2>&1
# Only touches the compose project "chess". Builds first; the running container
# stays up if the build fails. A failed commit is not retried until main moves.
set -uo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
REPO="${CHESS_REPO:-$HOME/apps/chess-review-app}"
STATE="$HOME/apps/.chess-deploy-last"
exec 9>"$HOME/apps/.chess-deploy.lock"
flock -n 9 || exit 0
cd "$REPO" || exit 1
git fetch -q origin main || { echo "$(date -Is) fetch failed"; exit 1; }
remote=$(git rev-parse origin/main)
last=$(cat "$STATE" 2>/dev/null || true)
[ "$remote" = "$last" ] && exit 0
echo "$(date -Is) deploying $remote"
echo "$remote" > "$STATE"
git merge -q --ff-only origin/main || { echo "$(date -Is) pull failed (local changes?)"; exit 1; }
if nice -n 15 docker compose -p chess build app; then
  docker compose -p chess up -d app && echo "$(date -Is) deployed $remote"
  docker image prune -f --filter label=com.docker.compose.project=chess >/dev/null 2>&1 || true
else
  echo "$(date -Is) build failed for $remote; old container left running"
fi
