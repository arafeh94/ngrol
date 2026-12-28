#!/bin/bash
# On the server: person.sh add <name> <email> | token <name> | remove <name>. For setting up and testing.
set -euo pipefail
sudo -u ngrol /opt/node/bin/node --disable-warning=ExperimentalWarning --input-type=module - "$@" <<'J'
import { readFileSync } from 'node:fs'; const { Store } = await import('/opt/ngrol/store.js');
const s = new Store('/var/lib/ngrol/ngrol.db', readFileSync('/etc/ngrol/key').subarray(0, 32)), [what, name, email] = process.argv.slice(2);
if (what === 'add') s.add({ name, email }); else if (what === 'remove') s.run('DELETE FROM people WHERE name = ?', name); else if (what === 'token') process.stdout.write(s.unbox(s.byName(name).token_box)); else throw new Error('add, token or remove');
J
