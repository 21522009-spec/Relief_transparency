"""Publish public fund history, website receipts and open-amount QR (live ledger schema v2).

Run on the VM with sudo AFTER building with OWNER_PORTAL_MODE=public-draft:
    sudo python3 install-public-history.py <source checkout with apps/web/.next> <release name>
Example release name: 2026-12-31-public-history

What it does, in order:
  1. Online backup of /var/lib/relief/live-donations.sqlite (sqlite3 backup API) next to the ledger.
  2. Allows in the Nginx method/URI allowlist: GET /funds, /funds/<uuid>, /receipts/PG..., the matching
     /api/live/public/... JSON, and the owner reconciliation API (GET /api/owners/reconciliation,
     POST /api/owners/reconcile; session cookie + same-origin checks in the app). Nothing else is opened.
  3. Switches /srv/relief/current to the new release and restarts relief-test.
The app migrates the ledger on first access (writes <ledger>.pre-v1.bak / .pre-v2.bak). Releases from before
v2 cannot record bank notifications on a v2 ledger. So on failure the script restores Nginx and switches back
ONLY while the ledger is still below v2; otherwise it keeps the new release and stops for a manual decision.
Never restore a backup over the ledger if notifications arrived after it was taken.
"""
from pathlib import Path
import grp, os, re, shutil, sqlite3, subprocess, sys

def run(*args): subprocess.run(args, check=True)

if len(sys.argv) != 3 or not re.fullmatch(r'\d{4}-\d{2}-\d{2}-[a-z0-9-]+', sys.argv[2]):
    sys.exit(__doc__)
source = Path(sys.argv[1]).resolve()
name = sys.argv[2]
release = Path('/srv/relief/releases') / name
current = Path('/srv/relief/current')
previous = current.resolve()
config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
backup = Path('/etc/nginx/relief-backup') / f'{name}-before-public-history.conf'
ledger = Path('/var/lib/relief/live-donations.sqlite')
ledger_backup = ledger.with_name(f'live-donations.{name}.backup.sqlite')
assert not release.exists() and not backup.exists() and not ledger_backup.exists()
assert (source / 'apps/web/.next/BUILD_ID').exists(), 'build apps/web first'
assert previous != release

old = config.read_text()
anchor = '    ~^GET:/$ 1;'
assert old.count(anchor) == 1
assert '/api/live/public/' not in old, 'public history routes already present'
owner_get, owner_post = '    ~^GET:/api/owners/session$ 1;', '    ~^POST:/api/owners/(?:register|login|logout|funds)$ 1;'
assert old.count(owner_get) == 1 and old.count(owner_post) == 1, 'owner portal routes not in the expected form'
new = old.replace(anchor, anchor + '''
    "~^GET:/funds(?:/[0-9a-f-]{36})?(?:\\?.*)?$" 1;
    "~^GET:/receipts/PG[0-9A-F]{16}(?:\\?.*)?$" 1;
    "~^GET:/api/live/public/funds(?:/[0-9a-f-]{36})?$" 1;
    "~^GET:/api/live/public/receipts/PG[0-9A-F]{16}$" 1;''')
new = new.replace(owner_get, '    ~^GET:/api/owners/(?:session|reconciliation)$ 1;')
new = new.replace(owner_post, '    ~^POST:/api/owners/(?:register|login|logout|funds|reconcile)$ 1;')

if ledger.exists():
    src = sqlite3.connect(f'file:{ledger}?mode=ro', uri=True)
    dst = sqlite3.connect(ledger_backup)
    with dst: src.backup(dst)
    assert dst.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    counts = [db.execute('SELECT (SELECT COUNT(*) FROM live_orders),(SELECT COUNT(*) FROM live_events)').fetchone() for db in (src, dst)]
    assert counts[0] == counts[1], counts
    src.close(); dst.close()
    os.chmod(ledger_backup, 0o600)
    os.chown(ledger_backup, 0, grp.getgrnam('relief').gr_gid)
    print('Ledger backup:', ledger_backup, 'orders/events =', counts[1])

shutil.copy2(config, backup)
release.mkdir()
run('rsync', '-a', '--exclude=.next', str(previous) + '/', str(release) + '/')
run('rsync', '-a', str(source / 'apps/web/.next') + '/', str(release / 'apps/web/.next') + '/')
run('rsync', '-a', '--ignore-existing', str(previous / 'apps/web/.next/static') + '/', str(release / 'apps/web/.next/static') + '/')
run('chown', '-R', 'root:root', str(release))
(release / 'apps/web/.next/cache').mkdir(parents=True, exist_ok=True)
run('chown', '-R', 'relief:relief', str(release / 'apps/web/.next/cache'))

def ledger_version():
    if not ledger.exists(): return 0
    db = sqlite3.connect(f'file:{ledger}?mode=ro', uri=True)
    try: return db.execute('PRAGMA user_version').fetchone()[0]
    finally: db.close()

def switch(target):
    temp = Path('/srv/relief/history-swap')
    assert not temp.exists() and not temp.is_symlink()
    os.symlink(target, temp); os.replace(temp, current)
try:
    config.write_text(new)
    run('nginx', '-t')
    switch(release)
    run('systemctl', 'restart', 'relief-test')
    run('systemctl', 'is-active', '--quiet', 'relief-test')
    run('systemctl', 'reload', 'nginx')
except Exception:
    shutil.copy2(backup, config)
    if ledger_version() >= 2:
        run('nginx', '-t'); run('systemctl', 'reload', 'nginx')
        print('Ledger already migrated to v2: kept the new release, restored Nginx only. Investigate before any rollback.')
        raise
    if current.resolve() != previous: switch(previous)
    run('systemctl', 'restart', 'relief-test')
    run('nginx', '-t'); run('systemctl', 'reload', 'nginx')
    raise
print('Published public fund history. Previous release:', previous)
