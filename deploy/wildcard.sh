#!/bin/bash
# One certificate for *.frp.ngrol.de, so new names stay off the public certificate lists. Run by hand once: ngrol-hide-names
# Asks for the Porkbun key (kept in /etc/ngrol/porkbun.env, only root reads it). A timer then renews the certificate.
set -euo pipefail
[ "$(id -u)" = 0 ] || exec sudo "$0" "$@"
E=/etc/ngrol/porkbun.env; D=/var/lib/ngrol-cert; T=/etc/caddy/frp-tls.conf; new=
if [ "${1:-}" != renew ]; then
  echo "This makes one certificate for *.frp.ngrol.de with Let's Encrypt, and accepts their terms: https://letsencrypt.org/repository/"
  echo "Nothing you paste is shown."
  read -rsp "Porkbun API key (pk1_...): " k; echo; read -rsp "Porkbun secret key (sk1_...): " s; echo
  [[ $k =~ ^pk1_[A-Za-z0-9]+$ && $s =~ ^sk1_[A-Za-z0-9]+$ ]] || { echo "These don't look like Porkbun keys. Nothing was changed."; exit 1; }
  new=$(umask 077; mktemp /etc/ngrol/porkbun.XXXXXX); trap 'rm -f "$new"' EXIT; printf 'PORKBUN_API_KEY=%s\nPORKBUN_SECRET_API_KEY=%s\n' "$k" "$s" > "$new"; unset k s
fi
install -d -m 700 $D
/usr/local/bin/lego run --accept-tos --env-file "${new:-$E}" --path $D --dns porkbun --domains '*.frp.ngrol.de' --cert.name frp --key-type EC256
[ -z "$new" ] || mv "$new" $E
install -d -o root -g caddy -m 750 /etc/caddy/frp
if ! cmp -s $D/certificates/frp.crt /etc/caddy/frp/cert.pem || ! grep -q '^tls /etc' $T; then
  install -o root -g caddy -m 640 $D/certificates/frp.key /etc/caddy/frp/key.pem; install -o root -g caddy -m 644 $D/certificates/frp.crt /etc/caddy/frp/cert.pem
  cp -p $T $T.before; echo 'tls /etc/caddy/frp/cert.pem /etc/caddy/frp/key.pem' > $T
  systemctl reload caddy || { cp -p $T.before $T; systemctl reload caddy; echo "Caddy refused the new certificate. The earlier setup is back."; exit 1; }
fi
systemctl enable -q --now ngrol-cert.timer
echo "Done. *.frp.ngrol.de uses one certificate, valid until $(openssl x509 -in /etc/caddy/frp/cert.pem -noout -enddate | cut -d= -f2). It renews by itself."
