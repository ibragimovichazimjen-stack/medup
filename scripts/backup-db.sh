#!/usr/bin/env bash
# PostgreSQL zaxira nusxasi. Cron: 0 3 * * * /var/www/medup/scripts/backup-db.sh
set -euo pipefail
APP_DIR="${APP_DIR:-/var/www/medup}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/medup}"
KEEP_DAYS="${KEEP_DAYS:-14}"

set -a; source "$APP_DIR/.env"; set +a
mkdir -p "$BACKUP_DIR"
FILE="$BACKUP_DIR/medup_$(date +%F_%H%M).sql.gz"

PGPASSWORD="$DB_PASSWORD" pg_dump -h "${DB_HOST:-127.0.0.1}" -p "${DB_PORT:-5432}" -U "$DB_USER" "$DB_NAME" | gzip > "$FILE"
find "$BACKUP_DIR" -name 'medup_*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "Zaxira: $FILE"
