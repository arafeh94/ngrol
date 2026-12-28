#!/bin/bash
# One certificate for *.frp.ngrol.de, so new names stay off the public certificate lists. Run by hand once: ngrol-hide-names
# Asks for the Porkbun key (kept in /etc/ngrol/porkbun.env, only root reads it). A timer then renews the certificate.
set -euo pipefail
[ "$(id -u)" = 0 ] || exec sudo "$0" "$@"
E=/etc/ngrol/porkbun.env; D=/var/lib/ngrol-cert; T=/etc/caddy/frp-tls.conf
if [ "${1:-}" != renew ]; then
  echo "This makes one certificate for *.frp.ngrol.de with Let's Encrypt, and accepts their terms: https://letsencrypt.org/repository/"
  key() {   # key <question> <start>: asks until the answer holds such a key; found is empty when Enter alone is allowed
    found=; while :; do
      read -rsp "$1: " line || { echo; echo "Nothing was changed."; exit 1; }; echo
      if [[ $line =~ $2_[A-Za-z0-9]+ ]]; then found=${BASH_REMATCH[0]}; echo "  Got it."; return; fi
      [ -n "$line" ] || [ "${3:-}" != saved ] || return 0
      echo "  That doesn't hold a key that starts with $2_. Try again."
    done
  }
  echo "Paste each key and press Enter. What you paste is not shown."
  if [ -s $E ]; then key "API key (pk1_...), or only Enter to use the keys from last time" pk1 saved; else key "API key (pk1_...)" pk1; fi
  if [ -n "$found" ]; then
    k=$found; key "Secret key (sk1_...)" sk1
    ( umask 077; printf 'PORKBUN_API_KEY=%s\nPORKBUN_SECRET_API_KEY=%s\n' "$k" "$found" > $E.new; mv $E.new $E )
  fi
  unset k found line; echo "Making the certificate. This can take a few minutes."
fi
install -d -m 700 $D
if ! /usr/local/bin/lego run --accept-tos --env-file $E --path $D --dns porkbun --domains '*.frp.ngrol.de' --cert.name frp --key-type EC256 > $D/log 2>&1; then
  tail -n 4 $D/log; echo
  if grep -q API_ACCESS_DISABLED $D/log; then echo "API Access is still off for ngrol.de. Turn it on at porkbun.com: Domain Management, Details next to ngrol.de. Then run this again and press only Enter."
  else echo "It didn't work. The earlier setup is unchanged."; fi
  exit 1
fi
install -d -o root -g caddy -m 750 /etc/caddy/frp
if ! cmp -s $D/certificates/frp.crt /etc/caddy/frp/cert.pem || ! grep -q '^tls /etc' $T; then
  install -o root -g caddy -m 640 $D/certificates/frp.key /etc/caddy/frp/key.pem; install -o root -g caddy -m 644 $D/certificates/frp.crt /etc/caddy/frp/cert.pem
  cp -p $T $T.before; echo 'tls /etc/caddy/frp/cert.pem /etc/caddy/frp/key.pem' > $T
  systemctl reload caddy || { cp -p $T.before $T; systemctl reload caddy; echo "Caddy refused the new certificate. The earlier setup is back."; exit 1; }
fi
systemctl enable -q --now ngrol-cert.timer
echo "Done. *.frp.ngrol.de uses one certificate, valid until $(openssl x509 -in /etc/caddy/frp/cert.pem -noout -enddate | cut -d= -f2). It renews by itself."
