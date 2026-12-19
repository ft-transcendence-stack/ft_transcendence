FROM postgres:15-alpine

COPY --chmod=755 backup.sh /usr/local/bin/database-backup
COPY --chmod=755 schedule.sh /usr/local/bin/schedule-backups

ENTRYPOINT ["schedule-backups"]
