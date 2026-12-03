#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Uso: sudo bash $0 <IP_BACKEND>"
  exit 1
fi

IP="$1"

openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /etc/ssl/private/apache-selfsigned.key \
  -out /etc/ssl/certs/apache-selfsigned.crt \
  -subj "/C=MX/ST=Veracruz/L=Xalapa/O=UV-FEI/OU=ProgramacionSegura/CN=${IP}" \
  -addext "subjectAltName=IP:${IP}" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign" \
  -addext "extendedKeyUsage=serverAuth"

chmod 600 /etc/ssl/private/apache-selfsigned.key
chmod 644 /etc/ssl/certs/apache-selfsigned.crt
echo "Certificado generado con SAN IP:${IP} en /etc/ssl/certs/apache-selfsigned.crt"
