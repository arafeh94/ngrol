#!/bin/sh
# ngrol: a public address for a program on this computer.
set -eu
HOME_URL="${NGROL_URL:-https://frpc.ngrol.de}"; DIR="${NGROL_DIR:-$HOME/.ngrol}"
die() { echo "$1" >&2; exit 1; }
usage() { cat <<'T'
ngrol login <token>           sign in on this computer (once)
ngrol 3000                    public https address for localhost:3000
ngrol tcp 22                  public TCP address for port 22
ngrol logout                  forget the token on this computer

  --password                  ask visitors for a password (web only)
  --allow-servers             also let in servers, such as webhooks; most bots are servers (web only)
  --name <name>               another name, if your account allows it (web only)
  --host <host>               the host name your program expects, such as localhost:3000 (web only)
T
}
field() { printf %s "$answer" | sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\).*/\1/p"; }
account() {
  answer=$(curl -sS -m 20 -X POST -H "@$DIR/header" "$HOME_URL/cli/login") || die "Can't reach $HOME_URL."
  case $answer in *'"name"'*) ;; *'"error"'*) die "$(field error)";; *) die "The server gave no usable answer.";; esac
  NAME=$(field name); SERVER=$(field server); PORT=$(field port); TCP=$(field tcp); ZONE=$(field url); ZONE=${ZONE#*.}
}
[ $# -gt 0 ] || { usage; exit 0; }
umask 077; mkdir -p "$DIR"
case $1 in
  login) [ $# -eq 2 ] || die "Use: ngrol login <token>"
    case $2 in *[!A-Za-z0-9_-]*) die "That doesn't look like a token.";; esac
    printf %s "$2" > "$DIR/token"; printf 'Authorization: Bearer %s' "$2" > "$DIR/header"
    [ -s "$DIR/machine" ] || od -An -N16 -tx1 /dev/urandom | tr -d ' \n' > "$DIR/machine"
    if ! ( account ); then rm -f "$DIR/token" "$DIR/header"; exit 1; fi
    account; echo "Signed in as $NAME."; exit 0;;
  logout) rm -f "$DIR/token" "$DIR/header"; echo "Signed out."; exit 0;;
  help|-h|--help) usage; exit 0;;
esac
KIND=http; case $1 in tcp|http) KIND=$1; shift;; esac
LOCAL=${1:-}; [ $# -eq 0 ] || shift
case $LOCAL in ''|*[!0-9]*) usage >&2; exit 1;; esac
{ [ "$LOCAL" -ge 1 ] && [ "$LOCAL" -le 65535 ]; } || die "$LOCAL is not a port."
WANT=; EXPECTS=; SERVERS=; NGROL_PASSWORD=
while [ $# -gt 0 ]; do case $1 in
  --name) [ $# -ge 2 ] || die "Use: --name <name>"; WANT=$2; shift 2; case $WANT in ''|*[!a-z0-9-]*) die "A name uses small letters, digits and dashes.";; esac;;
  --host) [ $# -ge 2 ] || die "Use: --host <host>"; EXPECTS=$2; shift 2; case $EXPECTS in ''|*[!A-Za-z0-9.:-]*) die "That host is not valid.";; esac;;
  --allow-servers) SERVERS=yes; shift;;
  --password) shift; [ ! -t 0 ] || stty -echo; printf 'Password for visitors: ' >&2; IFS= read -r NGROL_PASSWORD || true; [ ! -t 0 ] || stty echo; echo >&2
    [ -n "$NGROL_PASSWORD" ] || die "The password is empty."; case $NGROL_PASSWORD in *[\"\\]*) die "The password can't contain \" or \\.";; esac;;
  *) die "Unknown option: $1";; esac; done
[ "$KIND" = http ] || [ -z "$WANT$EXPECTS$SERVERS$NGROL_PASSWORD" ] || die "Those options are for web addresses only."
[ -s "$DIR/token" ] || die "Sign in first: ngrol login <token>"
account
if [ "$KIND" = tcp ]; then ADDRESS=$TCP; else ADDRESS="https://${WANT:-$NAME}.$ZONE"; fi
CONF="$DIR/run-$$.toml"; PIPE="$DIR/run-$$.log"; PID=
clean() { [ -z "$PID" ] || kill "$PID" 2>/dev/null || true; rm -f "$CONF" "$PIPE"; }
trap clean EXIT; trap 'exit 130' INT TERM HUP
{ cat <<T
user = "$NAME"
serverAddr = "$SERVER"
serverPort = $PORT
loginFailExit = true
log.disablePrintColor = true
transport.tls.serverName = "$SERVER"
transport.tls.trustedCaFile = "$DIR/ca.crt"
metadatas.token = "{{ .Envs.NGROL_TOKEN }}"
metadatas.machine = "$(cat "$DIR/machine")"
[[proxies]]
name = "$KIND-$([ "$KIND" = http ] && echo "${WANT:-$NAME}" || echo "$LOCAL")"
type = "$KIND"
localIP = "localhost"
localPort = $LOCAL
T
if [ "$KIND" = http ]; then printf 'subdomain = "%s"\nhostHeaderRewrite = "%s"\n' "${WANT:-$NAME}" "$EXPECTS"; else echo 'remotePort = 0'; fi
[ -z "$SERVERS" ] || echo 'metadatas.servers = "yes"'
[ -z "$NGROL_PASSWORD" ] || echo 'metadatas.password = "{{ .Envs.NGROL_PASSWORD }}"'; } > "$CONF"
NGROL_TOKEN=$(cat "$DIR/token"); export NGROL_TOKEN NGROL_PASSWORD
mkfifo "$PIPE"; "$DIR/frpc" -c "$CONF" > "$PIPE" 2>&1 & PID=$!
FAILED=0; SHOWN=
while IFS= read -r line; do case $line in
  *'ngrol: '*) printf '%s\n' "${line##*ngrol: }" | sed 's/\.\{0,1\}\. With loginFailExit.*/./' >&2; FAILED=1; break;;
  *'start proxy success'*) if [ -n "$SHOWN" ]; then echo 'Connected again.'; else SHOWN=1; echo "$ADDRESS  ->  localhost:$LOCAL"; echo 'Press Ctrl+C to stop.'; fi;;
  *'start error: '*) printf '%s\n' "${line##*start error: }" | sed 's/^new proxy \[[^]]*\] error: //' >&2; FAILED=1; kill "$PID" 2>/dev/null || true;;
  *'server failed: '*) printf '%s\n' "${line##*server failed: }" | sed 's/^register control error: //; s/\.\{0,1\}\. With loginFailExit.*/./' >&2; FAILED=1;;
  *'connect to local service'*) echo "Nothing answers on localhost:$LOCAL." >&2;;
  *'connect to server error'*|*'pool is full'*) ;;   # the second: frp had more spare connections than it needs
  *'[W]'*|*'[E]'*) printf '%s\n' "$line" | sed 's/^.*\[[WE]\] *\(\[[^]]*\] *\)*//' >&2;;
esac; done < "$PIPE"
exit $FAILED
