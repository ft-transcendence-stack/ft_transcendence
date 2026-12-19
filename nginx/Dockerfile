FROM nginx:alpine

RUN apk add --no-cache curl openssl
COPY --chmod=755 40-local-tls.sh /docker-entrypoint.d/40-local-tls.sh
