# syntax=docker/dockerfile:1.7
# Licam backup container — periodic pg_dump → S3-compatible bucket.
#
# Cron-driven; runs forever. The default schedule is daily at 03:17 UTC
# (off the round hour to dodge other backup jobs). Old dumps older than
# BACKUP_KEEP_DAYS get deleted.

FROM alpine:3.20

RUN apk add --no-cache \
      bash \
      curl \
      postgresql16-client \
      tini \
      busybox-suid \
      ca-certificates

# minio-mc for S3 uploads — cheap, supports any S3-compatible endpoint.
RUN curl -fsSL https://dl.min.io/client/mc/release/linux-amd64/mc -o /usr/local/bin/mc && \
    chmod +x /usr/local/bin/mc

COPY infrastructure/docker/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh

# Use tini so SIGTERM propagates to crond cleanly.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["/usr/local/bin/backup.sh", "loop"]
