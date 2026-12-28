#!/bin/bash
# One certificate for *.frp.ngrol.de, so new names stay off the public certificate lists. Run by hand once: ngrol-hide-names
# Asks for the Porkbun key (kept in /etc/ngrol/porkbun.env, only root reads it). A timer then renews the certificate.
set -euo pipefail
[ "$(id -u)" = 0 ] || exec sudo "$0" "$@"
E=/etc/ngrol/porkbun.env; D=/var/lib/ngrol-cert; T=/etc/caddy/frp-tls.conf
if [ "${1:-}" != renew ]; then
  echo "This makes one certificate for *.frp.ngrol.de with Let's Encrypt, and accepts their terms: https://letsencrypt.org/repository/"
  if [ -s $E ]; then echo "Paste the text with your two Porkbun keys, or press Enter to use the ones from last time. Nothing you paste is shown."
  else echo "Paste the text with your two Porkbun keys and press Enter. Nothing you paste is shown."; fi
  k=; s=; [ ! -t 0 ] || { stty -echo; trap 'stty echo' EXIT; }
  while [ -z "$k" ] || [ -z "$s" ]; do
    IFS= read -r line || break; [ -n "$line$k$s" ] || [ ! -s $E ] || break
    [[ ! $line =~ pk1_[A-Za-z0-9]+ ]] || k=${BASH_REMATCH[0]}; [[ ! $line =~ sk1_[A-Za-z0-9]+ ]] || s=${BASH_REMATCH[0]}
  done
  while IFS= read -r -t 1 line; do :; done   # the rest of the pasted text
  [ ! -t 0 ] || { stty echo; trap - EXIT; }
  if [ -n "$k" ] && [ -n "$s" ]; then ( umask 077; printf 'PORKBUN_API_KEY=%s\nPORKBUN_SECRET_API_KEY=%s\n' "$k" "$s" > $E.new; mv $E.new $E ); echo "Got both keys. This can take a few minutes."
  elif [ -n "$k$s" ] || [ ! -s $E ]; then echo "The text needs both keys, pk1_... and sk1_.... Nothing was changed."; exit 1; fi
  unset k s line
fi
install -d -m 700 $D
if ! /usr/local/bin/lego run --accept-tos --env-file $E --path $D --dns porkbun --domains '*.frp.ngrol.de' --cert.name frp --key-type EC256 > $D/log 2>&1; then
  tail -n 4 $D/log; echo
  if grep -q API_ACCESS_DISABLED $D/log; then echo "API Access is still off for ngrol.de. Turn it on at porkbun.com: Domain Management, Details next to ngrol.de. Then run this again and only press Enter."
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
