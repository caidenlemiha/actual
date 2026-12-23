# Deploying the Actual fork

Production uses a tested snapshot of `main`. Publishing a commit does not
restart the server. The commands here target a Debian 13 x86-64 host using
systemd and Caddy. Run them at the checkout root in a trusted administrative
shell. Use the same account and home directory for build and activation.
Review changes before running scripts with host privileges.

## First installation

1. Use a dedicated hostname with DNS pointing to the host. Allow HTTPS and
   HTTP for Caddy. Keep 3001, 5006 and 5007 private. Keep the new hostname
   out of the proxy configuration until the server has a password.
2. Install Git, curl, Python 3, Caddy, build-essential, util-linux, iproute2
   and the Node 24 runtime from [the project pin](../.nvmrc) with Corepack.
   Use a host with enough memory for Chromium and the frontend build. Run
   large checks sequentially. The live server needs no compiler.
3. Clone your fork. Change the example URL if you maintain another copy.

```sh
git clone --branch main https://github.com/caidenlemiha/actual.git
cd actual
git remote add upstream https://github.com/actualbudget/actual.git
corepack enable
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
yarn install --immutable
yarn prepare
yarn playwright install --with-deps chromium --only-shell
```

4. Review the [service definitions](../infra/systemd). Check that service
   names, /opt/actual, /var/lib/actual-budget, and /var/backups/actual-budget
   are available. The installer writes systemd units and a backup program.
   It leaves existing Caddy sites alone.

```sh
scripts/ops/build
scripts/ops/install-host
scripts/ops/release deploy
scripts/ops/initialize
systemctl start actual-budget-backup.service
systemctl start actual-budget-backup.timer
```

5. Read `$HOME/.local/actual/initial-password` in a private terminal. Store
   it in a password manager. The initializer refuses an existing password
   file or an initialized instance. Never run it against an existing budget
   server to reset credentials.
6. Copy only the site block from [the Caddy example](../infra/Caddyfile.example)
   into the host Caddyfile. Substitute the real hostname locally. Preserve
   other routes. Validate before reloading.

```sh
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
export ACTUAL_URL=https://budget.example.com
node scripts/ops/browser-check.cjs "$ACTUAL_URL"
```

7. Sign in through HTTPS. Change the initial password and confirm the new
   one works. Remove the obsolete local password file. Keep the hostname,
   live Caddyfile, credentials, exports, archives and data outside the fork.

## Release an update

Start with the [development checklist](DEVELOPMENT.md). Review upstream
migrations, sync clients and export local-only budgets before any upgrade.
Keep an independent copy of the pre-upgrade snapshot for migrations.
Confirm the exact revision and the previous release path.

```sh
git switch main
git pull --ff-only origin main
git status --short --branch
readlink -f /opt/actual/current
scripts/ops/build
cat "$HOME/.local/actual/ready/revision"
```

The build makes a clean local clone, installs from the lockfile, fetches
the translation commit in [translations.rev](../infra/translations.rev),
and packages Node, the web client and the production server. The smoke test
uses Chromium, a temporary data directory and loopback port 5007. It creates
a synthetic budget and checks the server file list after restart. Only a
passing candidate replaces `ready`. Keep 5007 free. Repeat the test with
`node scripts/ops/smoke.cjs "$HOME/.local/actual/ready"`.

When service definitions or the backup script change, review the diff,
run `scripts/ops/install-host` again and restart the timer. Review Caddy
changes separately. Set ACTUAL_URL to the live HTTPS origin before checking
the browser. Activate only after approving the exact candidate.

```sh
scripts/ops/release deploy
scripts/ops/check
node scripts/ops/browser-check.cjs "$ACTUAL_URL"
systemctl is-active actual-budget actual-budget-backup.timer
systemctl list-timers actual-budget-backup.timer
```

Activation compares the candidate revision with local and remote `main`.
It copies a new release into /opt/actual, runs the backup service on
upgrades, switches the current symlink and restarts Actual. Expect a short
interruption. The check tests health, server metadata, HTML and the loopback
listener. The browser check tests sign-in screen availability and browser
isolation. A failed check after activation leaves the new release selected.
Inspect `journalctl -u actual-budget -n 40 --no-pager` privately.

## Roll back a compatible release

If the old version supports the current data, use the saved directory name
from before deployment. Replace the example suffix with the real one.

```sh
ls -ld /opt/actual/current /opt/actual/release.*
scripts/ops/release rollback release.ABC123xy
node scripts/ops/browser-check.cjs "$ACTUAL_URL"
```

Rollback switches application files only. Review changes to service units
and the proxy separately. Retain at least one known working release.
Monitor free space in /opt/actual and ~/.local/actual. Old release and
candidate directories remain until an operator removes them.

## Back up and restore data

The timer runs at 03:15 UTC. It keeps 14 daily archives in
/var/backups/actual-budget. A second backup on the same UTC day replaces
that day's archive. The job retries if files change while copying. Check
`journalctl -u actual-budget-backup.service` for errors. These archives
contain authentication state and financial data. Encrypt off-host copies
and store encryption keys separately. Local backups cannot cover disk loss.

For a restore drill, extract a trusted archive into a fresh private
directory. Use the matching release and an unused loopback port. Set
ARCHIVE and RELEASE to the absolute paths you verified.

```sh
umask 077
restore=$(mktemp -d)
tar --no-same-owner -xzf "${ARCHIVE:?}" -C "$restore"
python3 - "$restore/server-files/account.sqlite" <<'PY'
import sqlite3, sys
db = sqlite3.connect('file:' + sys.argv[1] + '?mode=ro', uri=True)
if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
    raise SystemExit('Integrity check failed')
PY
(
  cd "${RELEASE:?}/packages/sync-server" || exit 1
  NODE_ENV=production ACTUAL_DATA_DIR="$restore" ACTUAL_HOSTNAME=127.0.0.1 \
    ACTUAL_PORT=5007 "$RELEASE/node" build/app.js
)
```

Use a separate browser profile through a private tunnel. Verify login and
the expected budgets without syncing live clients. Stop the temporary
process and protect or remove the restored copy after testing.

If a migration makes rollback incompatible, stop new writes, preserve the
failed state and reconcile any changes since the backup. Stop the timer and
service before recovering the verified data. Restore both server-files and
user-files together. Preserve the systemd StateDirectory mapping and its
ownership. Start the matching release, confirm health, login and budget
contents, then resume backups and client sync.
