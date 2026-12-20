FROM nginx:alpine

RUN apk add --no-cache curl openssl
COPY 40-local-tls.sh /docker-entrypoint.d/40-local-tls.sh
RUN chmod 755 /docker-entrypoint.d/40-local-tls.sh
