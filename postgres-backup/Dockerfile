FROM postgres:15-alpine

COPY backup.sh /usr/local/bin/database-backup
COPY schedule.sh /usr/local/bin/schedule-backups
RUN chmod 755 /usr/local/bin/database-backup /usr/local/bin/schedule-backups

ENTRYPOINT ["schedule-backups"]
