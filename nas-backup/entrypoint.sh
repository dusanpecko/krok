#!/bin/bash
# Spustí cron so zálohou podľa BACKUP_CRON (predvolene 02:30 každý deň).
set -euo pipefail

CRON="${BACKUP_CRON:-30 2 * * *}"

# cron nevidí premenné kontajnera – uložíme ich do súboru, ktorý si backup.sh načíta
export -p | grep -vE ' (HOME|PWD|SHLVL|_)=' > /etc/backup.env
chmod 600 /etc/backup.env

echo "$CRON /usr/local/bin/backup.sh >> /backup/logs/backup.log 2>&1" > /etc/crontabs/root
mkdir -p /backup/logs

echo "Záloha naplánovaná: $CRON ($TZ)"

if [ "${RUN_ON_START:-0}" = "1" ]; then
  /usr/local/bin/backup.sh 2>&1 | tee -a /backup/logs/backup.log || true
fi

exec crond -f -l 8
