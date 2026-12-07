FROM postgres:17-alpine

RUN apk add --no-cache bash git openssh-client rclone tzdata ca-certificates curl

ENV TZ=Europe/Bratislava

COPY backup.sh /usr/local/bin/backup.sh
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/entrypoint.sh

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
