#!/bin/sh
set -eu

hour=${BACKUP_HOUR_UTC:-2}
minute=${BACKUP_MINUTE_UTC:-0}
case "$hour" in
    '*'|[0-9]|[01][0-9]|2[0-3]) ;;
    *) echo 'BACKUP_HOUR_UTC must be between 0 and 23 or *.' >&2; exit 1 ;;
esac
case "$minute" in
    '*'|[0-9]|[0-5][0-9]) ;;
    *) echo 'BACKUP_MINUTE_UTC must be between 0 and 59 or *.' >&2; exit 1 ;;
esac

export TZ=UTC
umask 077
printf '%s %s * * * /usr/local/bin/database-backup >>/proc/1/fd/1 2>>/proc/1/fd/2\n' \
    "$minute" "$hour" > /etc/crontabs/root
printf 'PostgreSQL backup schedule (UTC): %s %s * * *\n' "$minute" "$hour"
exec crond -f -l 8 -L /dev/stdout
