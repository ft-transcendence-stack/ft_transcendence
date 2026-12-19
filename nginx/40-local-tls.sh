#!/bin/sh
set -eu

cert_dir=/etc/nginx/tls
if [ -s "$cert_dir/localhost.crt" ] && [ -s "$cert_dir/localhost.key" ]; then
    exit 0
fi

umask 077
work_dir=$(mktemp -d "$cert_dir/.new.XXXXXX")
trap 'rm -f "$work_dir/localhost.key" "$work_dir/localhost.crt"; rmdir "$work_dir"' EXIT

openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 365 \
    -subj '/CN=localhost' \
    -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1' \
    -addext 'basicConstraints=critical,CA:FALSE' \
    -addext 'extendedKeyUsage=serverAuth' \
    -keyout "$work_dir/localhost.key" -out "$work_dir/localhost.crt"

mv "$work_dir/localhost.key" "$cert_dir/localhost.key"
mv "$work_dir/localhost.crt" "$cert_dir/localhost.crt"
