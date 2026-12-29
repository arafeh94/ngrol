#!/bin/bash
# Runs on ocivm0, from the unpacked folder. Safe to run again: keys, accounts and settings are kept.
set -euo pipefail
cd "$(dirname "$0")/.."; V=0.72.1; N=v24.19.0
if [ "$(/opt/node/bin/node --version 2>/dev/null)" != $N ]; then
  T=$(mktemp -d); ( cd $T; curl -fsSLO https://nodejs.org/dist/$N/node-$N-linux-arm64.tar.xz; curl -fsSL https://nodejs.org/dist/$N/SHASUMS256.txt | grep " node-$N-linux-arm64.tar.xz\$" | sha256sum -c -; tar xJf node-$N-linux-arm64.tar.xz )
  sudo rm -rf /opt/node; sudo mv $T/node-$N-linux-arm64 /opt/node; sudo chown -R root:root /opt/node; rm -rf $T
fi
id ngrol >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin ngrol
sudo install -d -o root -g ngrol -m 750 /etc/ngrol; sudo test -s /etc/ngrol/key || { openssl rand 32 | sudo tee /etc/ngrol/key >/dev/null; }; sudo chown root:ngrol /etc/ngrol/key; sudo chmod 640 /etc/ngrol/key
# the tunnel server's own certificate: the ngrol command trusts only this one
if ! sudo test -s /etc/frp/ca.key; then
  T=$(mktemp -d); ( cd $T; umask 077; openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 7300 -subj "/CN=ngrol tunnel CA" -keyout ca.key -out ca.crt 2>/dev/null )
  sudo install -o root -g root -m 600 $T/ca.key /etc/frp/ca.key; sudo install -o root -g root -m 644 $T/ca.crt /etc/frp/ca.crt; rm -rf $T
fi
if ! sudo openssl x509 -in /etc/frp/server.crt -noout -checkhost frpc.ngrol.de 2>/dev/null | grep -q 'does match'; then
  T=$(mktemp -d); sudo cat /etc/frp/ca.crt > $T/ca.crt; ( umask 077; sudo cat /etc/frp/ca.key > $T/ca.key ); ( cd $T; umask 077
    openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=frpc.ngrol.de" -keyout server.key -out server.csr 2>/dev/null
    printf 'subjectAltName=DNS:frpc.ngrol.de,DNS:frp.ngrol.de\nextendedKeyUsage=serverAuth\n' > ext; openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 7300 -extfile ext -out server.crt 2>/dev/null )
  sudo install -o root -g frp -m 640 $T/server.key /etc/frp/server.key; sudo install -o root -g frp -m 644 $T/server.crt /etc/frp/server.crt; rm -rf $T
fi
# what the installers download
D=site/dl; mkdir -p $D; B=https://github.com/fatedier/frp/releases/download/v$V; C=$HOME/.cache/ngrol-frp-$V; mkdir -p $C
( cd $C; [ -s sums ] || curl -fsSL $B/frp_sha256_checksums.txt -o sums
  for a in linux_amd64.tar.gz linux_arm64.tar.gz windows_amd64.zip; do f=frp_${V}_$a; [ -s $f ] || curl -fsSLO $B/$f; grep " $f\$" sums | sha256sum -c - ; done )
for a in amd64 arm64; do tar xzOf $C/frp_${V}_linux_$a.tar.gz frp_${V}_linux_$a/frpc > $D/frpc-linux-$a; done
python3 -c "import zipfile,sys; open('$D/frpc-windows-amd64.exe','wb').write(zipfile.ZipFile('$C/frp_${V}_windows_amd64.zip').read('frp_${V}_windows_amd64/frpc.exe'))"
sudo cat /etc/frp/ca.crt > $D/ca.crt; cp client/ngrol.sh client/ngrol-run.ps1 client/ngrol.cmd $D/; cp client/install.sh client/install.ps1 site/
( cd $D; sha256sum frpc-* ca.crt ngrol* > SHA256SUMS.txt )
sudo rm -rf /opt/ngrol.new; sudo mkdir /opt/ngrol.new; sudo cp server/*.js server/package.json /opt/ngrol.new/; sudo cp -r site /opt/ngrol.new/site
[ ! -d server/site ] || sudo cp -r server/site/. /opt/ngrol.new/site/
sudo chown -R root:root /opt/ngrol.new; sudo chmod -R u=rwX,go=rX /opt/ngrol.new; sudo rm -rf /opt/ngrol.old; [ ! -d /opt/ngrol ] || sudo mv /opt/ngrol /opt/ngrol.old; sudo mv /opt/ngrol.new /opt/ngrol
sudo test -e /etc/frp/frps.toml.first || sudo cp -p /etc/frp/frps.toml /etc/frp/frps.toml.first
sudo install -o root -g root -m 644 deploy/silent.html /etc/frp/silent.html; sudo install -o root -g frp -m 640 deploy/frps.toml /etc/frp/frps.toml; sudo install -m 644 deploy/ngrol.service /etc/systemd/system/ngrol.service
sudo sed -i 's/^After=.*/After=network-online.target ngrol.service/' /etc/systemd/system/frps.service
L=5.10.3; if ! /usr/local/bin/lego --version 2>/dev/null | grep -q " $L "; then   # makes the certificate for *.frp.ngrol.de, see wildcard.sh
  T=$(mktemp -d); ( cd $T; B=https://github.com/go-acme/lego/releases/download/v$L; curl -fsSLO $B/lego_v${L}_linux_arm64.tar.gz; curl -fsSL $B/lego_${L}_checksums.txt | grep " lego_v${L}_linux_arm64.tar.gz\$" | sha256sum -c -; tar xzf lego_v${L}_linux_arm64.tar.gz lego ); sudo install -o root -g root -m 755 $T/lego /usr/local/bin/lego; rm -rf $T
fi
sudo install -o root -g root -m 755 deploy/wildcard.sh /usr/local/bin/ngrol-hide-names; sudo install -m 644 deploy/ngrol-cert.service deploy/ngrol-cert.timer /etc/systemd/system/
for f in frp-tls frp-tls-ngroq; do sudo test -e /etc/caddy/$f.conf || sudo install -m 644 deploy/frp-tls.conf /etc/caddy/$f.conf; done
sudo -u frp /usr/local/bin/frps verify -c /etc/frp/frps.toml; sudo -H -u caddy caddy validate --config - --adapter caddyfile < deploy/Caddyfile 2>&1 | tail -1   # as caddy: only it may read the certificates' keys
sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl daemon-reload; sudo systemctl enable -q ngrol frps; sudo systemctl restart ngrol; sleep 2; sudo systemctl restart frps; sudo systemctl reload caddy; sleep 3
systemctl is-active ngrol frps caddy; sudo ss -tlnp | grep -E 'frps|node' | awk '{print $4, $6}'; sudo journalctl -u ngrol -u frps --since "-20 sec" -o cat --no-pager | tail -12
