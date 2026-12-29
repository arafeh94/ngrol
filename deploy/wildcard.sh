#!/bin/bash
# One certificate for *.frp.ngrol.de and one for *.frp.ngroq.de, so new names stay off the public certificate lists. Run by hand once: ngrol-hide-names
# Asks for the Porkbun key (kept in /etc/ngrol/porkbun.env, only root reads it). A timer then renews the certificate.
set -euo pipefail
[ "$(id -u)" = 0 ] || exec sudo "$0" "$@"
E=/etc/ngrol/porkbun.env; D=/var/lib/ngrol-cert
if [ "${1:-}" != renew ]; then
  echo "This makes one certificate each for *.frp.ngrol.de and *.frp.ngroq.de with Let's Encrypt, and accepts their terms: https://letsencrypt.org/repository/"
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
install -d -m 700 $D; install -d -o root -g caddy -m 750 /etc/caddy/frp; BAD=0
certificate() {   # certificate <domain> <name> <Caddy's settings file> <start of the file names>: each domain has its own, so trouble with one leaves the other alone
  local d=$1 n=$2 t=/etc/caddy/$3.conf c=/etc/caddy/frp/$4
  if ! /usr/local/bin/lego run --accept-tos --env-file $E --path $D --dns porkbun --domains "*.frp.$d" --cert.name $n --key-type EC256 > $D/log-$n 2>&1; then
    tail -n 4 $D/log-$n; echo
    if grep -q API_ACCESS_DISABLED $D/log-$n; then echo "API Access is still off for $d. Turn it on at porkbun.com: Domain Management, Details next to $d. Then run this again and press only Enter."
    else echo "It didn't work for $d. The earlier setup is unchanged."; fi
    return 1
  fi
  if ! cmp -s $D/certificates/$n.crt ${c}cert.pem || ! grep -q '^tls /etc' $t; then
    install -o root -g caddy -m 640 $D/certificates/$n.key ${c}key.pem; install -o root -g caddy -m 644 $D/certificates/$n.crt ${c}cert.pem
    [ ! -e $t ] || cp -p $t $t.before; echo "tls ${c}cert.pem ${c}key.pem" > $t
    systemctl reload caddy || { [ ! -e $t.before ] || cp -p $t.before $t; systemctl reload caddy; echo "Caddy refused the new certificate for $d. The earlier setup is back."; return 1; }
  fi
  echo "Done. *.frp.$d uses one certificate, valid until $(openssl x509 -in ${c}cert.pem -noout -enddate | cut -d= -f2). It renews by itself."
}
certificate ngrol.de frp frp-tls "" || BAD=1
certificate ngroq.de frp-ngroq frp-tls-ngroq ngroq- || BAD=1
systemctl enable -q --now ngrol-cert.timer
exit $BAD
