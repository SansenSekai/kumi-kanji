#!/bin/sh
# Daily SQLite backup of the running container, keeps the newest 14 copies.
# crontab example:  15 4 * * *  cd /opt/kumi-kanji && sh deploy/backup.sh >> backups/backup.log 2>&1
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
name="app-$(date +%Y%m%d-%H%M%S).sqlite"
docker compose exec -T app npx tsx server/cli.ts backup "/data/$name"
docker compose cp "app:/data/$name" "backups/$name"
docker compose exec -T app rm -f "/data/$name"
ls -1t backups/app-*.sqlite | tail -n +15 | xargs -r rm -f
echo "backup saved: backups/$name"
