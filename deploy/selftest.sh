#!/bin/bash
# On ocivm0: the whole way with a temporary person and the real Linux command. Leaves nothing behind.
cd ~/ngrol-deploy; REAL=$HOME; P="bash $REAL/ngrol-deploy/deploy/person.sh"; H="10.0.0.205 frpc.ngrol.de # ngrol-selftest"
export HOME=$(mktemp -d); W=; A=
done_() { kill $A $W 2>/dev/null; sudo sed -i '/# ngrol-selftest$/d' /etc/hosts; HOME=$REAL $P remove selftest; rm -rf "$HOME"; }; trap done_ EXIT
HOME=$REAL $P remove selftest; HOME=$REAL $P add selftest selftest@example.invalid; echo "$H" | sudo tee -a /etc/hosts >/dev/null
cd $HOME; curl -fsSL https://frpc.ngrol.de/install.sh | sh >/dev/null; export PATH=$HOME/.local/bin:$PATH
ngrol login "$(HOME=$REAL $P token selftest)"; U=https://selftest.frp.ngrol.de; C="curl -s -m 60"
mkdir www; echo "hello from the tunnel" > www/index.html; head -c 700000 /dev/urandom > www/big.bin; python3 -m http.server 38917 --bind 127.0.0.1 --directory www >/dev/null 2>&1 & W=$!
stop() { kill $A 2>/dev/null; wait $A 2>/dev/null; sleep 1; }; start() { "$@" > run.log 2>&1 & A=$!; sleep 5; cat run.log; }
echo "--- web"; start ngrol 38917; $C -w "  [%{http_code}, certificate %{ssl_verify_result}]\n" $U/; $C -o big -w "700 KB in %{time_total}s, %{speed_download} bytes/s\n" $U/big.bin; cmp big www/big.bin && echo "same file"
echo "--- the other domain"; $C -w "  [%{http_code}, certificate %{ssl_verify_result}]\n" ${U/ngrol/ngroq}/
echo "--- second tunnel on this computer"; timeout 15 ngrol tcp 38917; echo "exit $?"
echo "--- second computer"; cp -r .ngrol other; echo ffff > other/machine; NGROL_DIR=$HOME/other timeout 15 ngrol 38917; echo "exit $?"
echo "--- 110 requests"; sleep $((62 - 10#$(date +%S))); for i in $(seq 110); do $C -o /dev/null -w "%{http_code}\n" $U/; done | sort | uniq -c
stop; $C -o /dev/null -w "after stopping: %{http_code}\n" $U/
echo "--- tcp"; start ngrol tcp 38917; PORT=$(grep -oE ':2[0-9]{4} ' run.log | tr -d ': '); $C http://10.0.0.205:$PORT/
for i in $(seq 13); do ( exec 3<>/dev/tcp/10.0.0.205/$PORT; sleep 4 ) 2>/dev/null & done; sleep 2; echo "13 connections, open now: $(ss -tnH state established "sport = :$PORT" | wc -l)"; sleep 4; stop
echo "--- names that are not theirs"; ngrol 38917 --name store; ngrol 38917 --name other
echo "--- password"; echo "open sesame" > pw; "$HOME/.local/bin/ngrol" 38917 --password < pw > run.log 2>&1 & A=$!; sleep $((62 - 10#$(date +%S) + 1)); cat run.log
$C -o /dev/null -w "without: %{http_code}\n" $U/; $C -o /dev/null -w "wrong: %{http_code}\n" --data-urlencode "password=nope" $U/__ngrol/open; $C -c jar -o /dev/null -w "right: %{http_code}\n" --data-urlencode "password=open sesame" $U/__ngrol/open; $C -b jar $U/
echo "--- blocked while connected"; sudo -u ngrol /opt/node/bin/node --disable-warning=ExperimentalWarning -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/ngrol/ngrol.db');console.log('counted:',JSON.stringify(d.prepare(\"SELECT down+up AS bytes, requests FROM usage WHERE person=(SELECT id FROM people WHERE name='selftest')\").get()));d.exec(\"UPDATE people SET state='blocked' WHERE name='selftest'\")"
sleep 14; $C -b jar -o /dev/null -w "address: %{http_code}\n" $U/; tail -2 run.log
