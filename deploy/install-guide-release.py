"""Publish the build with simulated disbursement (steps A-C, statements, corrections) and the user guide.

Run on the VM with sudo AFTER building with OWNER_PORTAL_MODE=public-draft:
    sudo python3 install-guide-release.py <source checkout with apps/web/.next> <release name>
Example release name: 2026-12-30-guide

On Azure the disbursement gate stays OFF: it needs OWNER_PORTAL_MODE=local-preview AND
DISBURSEMENT_MODE=simulation AND DISBURSEMENT_DB_PATH, and the service runs public-draft with no
DISBURSEMENT_* variable. The script refuses to run if any DISBURSEMENT_* variable is configured.
/disbursements therefore keeps showing "Chờ cấu hình người phê duyệt"; the owner portal's
GET /api/owners/disbursements stays blocked by Nginx and the page shows the pending notice.

What it does, in order:
  1. Checks the service config (public-draft, no DISBURSEMENT_*) and the Nginx map form.
  2. Online backup of /var/lib/relief/live-donations.sqlite (sqlite3 backup API). This build does not
     change the ledger schema (still v3); the backup is only a safety copy.
  3. Allows exactly one more route in Nginx: GET /huong-dan (static guide page). Nothing else is opened.
  4. Switches /srv/relief/current to the new release and restarts relief-test.
On any failure it restores Nginx, switches back to the previous release and restarts it. That is safe
because the ledger schema is unchanged.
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
backup = Path('/etc/nginx/relief-backup') / f'{name}-before-guide.conf'
ledger = Path('/var/lib/relief/live-donations.sqlite')
ledger_backup = ledger.with_name(f'live-donations.{name}.backup.sqlite')
assert not release.exists() and not backup.exists() and not ledger_backup.exists(), 'release or backup already exists; inspect before retry'
assert (source / 'apps/web/.next/BUILD_ID').exists(), 'build apps/web first'
assert (source / 'apps/web/.next/server/app/huong-dan.html').exists(), 'build has no /huong-dan page: wrong checkout?'
assert previous != release

unit = subprocess.run(['systemctl', 'cat', 'relief-test'], check=True, capture_output=True, text=True).stdout
env_files = [Path(p) for p in re.findall(r'^EnvironmentFile=-?(\S+)', unit, re.M)]
service_env = unit + ''.join(p.read_text() for p in env_files if p.exists())
assert re.search(r'^Environment=OWNER_PORTAL_MODE=public-draft$', unit, re.M), 'service is not in public-draft mode'
assert 'DISBURSEMENT_' not in service_env, 'a DISBURSEMENT_* variable is configured; the gate must stay off on Azure'

old = config.read_text()
anchor = '    ~^GET:/$ 1;'
assert old.count(anchor) == 1, 'Nginx map not in the expected form'
assert '/api/live/public/' in old, 'public history routes missing: install-public-history.py first'
assert '/huong-dan' not in old, 'guide route already present'
new = old.replace(anchor, anchor + '\n    ~^GET:/huong-dan(?:\\?.*)?$ 1;')

def ledger_version():
    if not ledger.exists(): return 0
    db = sqlite3.connect(f'file:{ledger}?mode=ro', uri=True)
    try: return db.execute('PRAGMA user_version').fetchone()[0]
    finally: db.close()

before_version = ledger_version()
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
    print('Ledger backup:', ledger_backup, 'orders/events =', counts[1], 'schema =', before_version)

shutil.copy2(config, backup)
release.mkdir()
run('rsync', '-a', '--exclude=.next', str(previous) + '/', str(release) + '/')
run('rsync', '-a', str(source / 'apps/web/.next') + '/', str(release / 'apps/web/.next') + '/')
run('rsync', '-a', '--ignore-existing', str(previous / 'apps/web/.next/static') + '/', str(release / 'apps/web/.next/static') + '/')
run('chown', '-R', 'root:root', str(release))
(release / 'apps/web/.next/cache').mkdir(parents=True, exist_ok=True)
run('chown', '-R', 'relief:relief', str(release / 'apps/web/.next/cache'))

def switch(target):
    temp = Path('/srv/relief/guide-swap')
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
    if current.resolve() != previous: switch(previous)
    run('systemctl', 'restart', 'relief-test')
    run('nginx', '-t'); run('systemctl', 'reload', 'nginx')
    print('Failed: restored Nginx and the previous release', previous)
    raise
assert ledger_version() == before_version, 'ledger schema changed unexpectedly; investigate'
print('Published guide release. Previous release:', previous)
