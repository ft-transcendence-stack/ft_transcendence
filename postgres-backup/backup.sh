#!/bin/sh
set -eu

retention_days=${BACKUP_RETENTION_DAYS:-14}
case "$retention_days" in
    [1-9]|[1-9][0-9]|[1-9][0-9][0-9]|[1-9][0-9][0-9][0-9]) ;;
    *) echo 'BACKUP_RETENTION_DAYS must be an integer between 1 and 9999.' >&2; exit 1 ;;
esac

umask 077
exec 9>/backups/.backup.lock
if ! flock -n 9; then
    echo 'A PostgreSQL backup is already running.' >&2
    exit 1
fi

pending=$(mktemp /backups/.pending-XXXXXX)
trap 'rm -f "$pending"' EXIT
trap 'exit 1' HUP INT TERM

archive="/backups/onboardme-$(date -u +%Y%m%dT%H%M%SZ)-${pending##*-}.dump"
pg_dump --format=custom --no-password --file="$pending"
pg_restore --list "$pending" >/dev/null
mv "$pending" "$archive"
printf 'Backup saved: %s\n' "$archive"

find /backups -maxdepth 1 -type f -name 'onboardme-*.dump' \
    -mmin "+$((retention_days * 1440 - 1))" -delete
