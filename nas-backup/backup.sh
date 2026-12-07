#!/bin/bash
# Nočná záloha Krok → NAS:
#   1. databáza Supabase (pg_dump, custom formát, overený pg_restore --list)
#   2. git repozitár (mirror + denný bundle)
#   3. Supabase Storage (rclone cez S3 rozhranie)
#   4. Backblaze B2 buckety (rclone, zmenené/zmazané súbory idú do archive/)
# Každý krok beží samostatne – zlyhanie jedného nezastaví ostatné.

set -uo pipefail

# premenné kontajnera pre beh z cronu (uložené v entrypoint.sh)
[ -f /etc/backup.env ] && . /etc/backup.env

ROOT=/backup
TODAY=$(date +%F)
DAY_OF_MONTH=$(date +%d)
KEEP_DAILY_DAYS="${KEEP_DAILY_DAYS:-30}"
KEEP_MONTHLY_DAYS="${KEEP_MONTHLY_DAYS:-400}"
KEEP_ARCHIVE_DAYS="${KEEP_ARCHIVE_DAYS:-180}"

FAILED=()
log() { echo "[$(date '+%F %T')] $*"; }

run_step() {
  local name="$1"; shift
  log "▶ $name"
  if "$@"; then
    log "✔ $name"
  else
    log "✘ $name ZLYHALO"
    FAILED+=("$name")
  fi
}

# ---------- 1. Databáza ----------
backup_db() {
  [ -n "${DB_URL:-}" ] || { log "DB_URL nie je nastavené"; return 1; }
  local dir="$ROOT/db/daily" tmp out
  mkdir -p "$dir" "$ROOT/db/monthly"
  out="$dir/krok-$TODAY.dump"
  tmp="$out.part"

  pg_dump "$DB_URL" --format=custom --compress=9 --no-owner \
    --file="$tmp" || return 1
  pg_restore --list "$tmp" > /dev/null || { log "dump je poškodený"; return 1; }
  mv "$tmp" "$out"
  log "  $(du -h "$out" | cut -f1) → $out"

  [ "$DAY_OF_MONTH" = "01" ] && cp "$out" "$ROOT/db/monthly/"

  find "$dir" -name '*.dump' -mtime +"$KEEP_DAILY_DAYS" -delete
  find "$ROOT/db/monthly" -name '*.dump' -mtime +"$KEEP_MONTHLY_DAYS" -delete
  rm -f "$dir"/*.part
}

# ---------- 2. Git ----------
backup_git() {
  [ -n "${GIT_REPO:-}" ] || { log "GIT_REPO nie je nastavené"; return 1; }
  local mirror="$ROOT/git/krok.git" bundles="$ROOT/git/bundles"
  mkdir -p "$bundles" "$ROOT/.ssh"
  # ssh odmietne kľúč s voľnými právami – skopírujeme ho s 600
  install -m 600 /secrets/github_deploy_key /tmp/deploy_key || return 1
  export GIT_SSH_COMMAND="ssh -i /tmp/deploy_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$ROOT/.ssh/known_hosts"

  if [ -d "$mirror" ]; then
    git -C "$mirror" remote update --prune || return 1
  else
    git clone --mirror "$GIT_REPO" "$mirror" || return 1
  fi
  git -C "$mirror" bundle create "$bundles/krok-$TODAY.bundle" --all || return 1
  find "$bundles" -name '*.bundle' -mtime +"$KEEP_DAILY_DAYS" -delete
}

# ---------- 3 + 4. Súbory cez rclone ----------
# rclone sync zrkadlí zdroj; čo sa zmenilo alebo zmazalo, presunie do archive/DÁTUM
sync_remote() {
  local remote="$1" target="$2"
  mkdir -p "$ROOT/files/$target/archive"
  rclone sync "$remote" "$ROOT/files/$target/current" \
    --backup-dir "$ROOT/files/$target/archive/$TODAY" \
    --fast-list --transfers 8 --checkers 16 --stats-one-line --stats 0 -v || return 1
  find "$ROOT/files/$target/archive" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_ARCHIVE_DAYS" -exec rm -rf {} +
}

backup_supabase_storage() {
  [ -n "${RCLONE_CONFIG_SUPA_ACCESS_KEY_ID:-}" ] || { log "Supabase S3 kľúče nie sú nastavené"; return 1; }
  local b rc=0
  for b in ${SUPABASE_BUCKETS:-banka}; do
    sync_remote "supa:$b" "supabase-storage/$b" || rc=1
  done
  return $rc
}

backup_b2() {
  local rc=0
  if [ -n "${RCLONE_CONFIG_B2PUB_ACCOUNT:-}" ]; then
    sync_remote "b2pub:${B2_BUCKET_PUBLIC:-parochia-storage-v1}" "b2/${B2_BUCKET_PUBLIC:-parochia-storage-v1}" || rc=1
  else
    log "B2 verejný kľúč nie je nastavený"; rc=1
  fi
  if [ -n "${RCLONE_CONFIG_B2PRIV_ACCOUNT:-}" ]; then
    sync_remote "b2priv:${B2_BUCKET_PRIVATE:-krok-knazska-zona}" "b2/${B2_BUCKET_PRIVATE:-krok-knazska-zona}" || rc=1
  else
    log "B2 súkromný kľúč nie je nastavený"; rc=1
  fi
  return $rc
}

# ---------- beh ----------
log "===== Záloha Krok $TODAY ====="
run_step "Databáza"          backup_db
run_step "Git"               backup_git
run_step "Supabase Storage"  backup_supabase_storage
run_step "Backblaze B2"      backup_b2

if [ ${#FAILED[@]} -eq 0 ]; then
  STATUS="OK"
else
  STATUS="ZLYHALO: ${FAILED[*]}"
fi
echo "$(date '+%F %T') $STATUS" > "$ROOT/LAST_RUN.txt"
log "===== Koniec: $STATUS ====="

# voliteľné monitorovanie (napr. healthchecks.io) – pri chybe pošle /fail
if [ -n "${HEALTHCHECK_URL:-}" ]; then
  if [ ${#FAILED[@]} -eq 0 ]; then
    curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL" > /dev/null || true
  else
    curl -fsS -m 10 --retry 3 --data-raw "$STATUS" "$HEALTHCHECK_URL/fail" > /dev/null || true
  fi
fi

# log nech nerastie donekonečna
tail -n 5000 "$ROOT/logs/backup.log" > "$ROOT/logs/backup.log.tmp" 2>/dev/null && mv "$ROOT/logs/backup.log.tmp" "$ROOT/logs/backup.log"

[ ${#FAILED[@]} -eq 0 ]
