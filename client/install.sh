#!/bin/sh
# Installs the ngrol command for this user: curl -fsSL https://frpc.ngrol.de/install.sh | sh
set -eu
B=https://frpc.ngrol.de/dl; D="$HOME/.ngrol"; P="$HOME/.local/bin"
[ "$(uname -s)" = Linux ] || { echo "This installer is for Linux." >&2; exit 1; }
case $(uname -m) in x86_64|amd64) A=amd64;; aarch64|arm64) A=arm64;; *) echo "This computer's processor is not supported." >&2; exit 1;; esac
mkdir -p "$D" "$P"; chmod 700 "$D"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; cd "$T"
for f in "frpc-linux-$A" ca.crt ngrol.sh SHA256SUMS.txt; do curl -fsSLO "$B/$f"; done
grep -E "  (frpc-linux-$A|ca\.crt|ngrol\.sh)\$" SHA256SUMS.txt | sha256sum -c - >/dev/null
install -m 700 "frpc-linux-$A" "$D/frpc"; install -m 600 ca.crt "$D/ca.crt"; install -m 755 ngrol.sh "$P/ngrol"
if grep -q "ngrol" "$P/tunnel" 2>/dev/null; then rm -f "$P/tunnel"; fi   # its first name
echo "Installed. Next: ngrol login <your token>"
case ":$PATH:" in *":$P:"*) ;; *) echo "Open a new terminal first, or add $P to your PATH.";; esac
