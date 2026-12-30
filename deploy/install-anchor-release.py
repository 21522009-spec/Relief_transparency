"""Publish the product-only build (test/demo screens removed) with background blockchain timestamps.

Run on the VM with sudo AFTER building with OWNER_PORTAL_MODE=public-draft:
    sudo python3 install-anchor-release.py <source checkout with apps/web/.next> <release name>
Example release name: 2026-12-31-anchor

Needs, made beforehand by hand (never by this script, never pasted into chat):
    /etc/relief/anchor.key       the signing key from `anchor-job.mjs new-key`, root:relief, no world access
    /etc/relief/anchor-rpc.url   the https RPC URL (Alchemy, Sepolia), root:relief, no world access
/etc/relief itself stays 750 root:root: the job never reads it. systemd passes the key, the RPC URL and
the live connections file to it as credentials (drop-in 20-credentials.conf, LoadCredential).

Safe to run again for a later upgrade: existing anchor.env, units and drop-ins are checked, not rewritten.

What it does, in order:
  1. Checks the service (public-draft, no DISBURSEMENT_*), the build (guide present, removed pages absent),
     that this Node can run the job's TypeScript, and the two secret files' ownership.
  2. Online backup of /var/lib/relief/live-donations.sqlite. The ledger schema does not change (v3).
  3. Nginx: removes the allowlist lines for what this build no longer has (/transparency,
     /blockchain-evidence.json, and the simulation APIs /api/fiat/* and /api/webhooks/sepay, with the same
     filter as close-simulation-routes.py). Nothing is added: receipts and the receipt API are already open.
  4. Copies the release; besides .next it also brings apps/web/src and apps/web/scripts, which the
     anchor job runs from (the old installers only copied .next).
  5. Writes /etc/relief/anchor.env if missing (chain id, paths, key file, RPC URL file; no secret values),
     installs relief-anchor.service, relief-anchor.timer and the credentials drop-in, and gives the
     web service ANCHOR_DB_PATH through the drop-in 40-anchor.conf. The TIMER IS NOT ENABLED: deploy the contract
     first (see deploy/README.md). Until anchors.sqlite exists the receipt page shows no anchor line.
  6. Switches /srv/relief/current and restarts relief-test.
On any failure it restores Nginx and the previous release and removes what it added.
"""
from pathlib import Path
import grp, importlib.util, os, re, shutil, sqlite3, subprocess, sys

def run(*args): subprocess.run(args, check=True)

if len(sys.argv) != 3 or not re.fullmatch(r'\d{4}-\d{2}-\d{2}-[a-z0-9-]+', sys.argv[2]):
    sys.exit(__doc__)
source = Path(sys.argv[1]).resolve()
name = sys.argv[2]
here = Path(__file__).resolve().parent
release = Path('/srv/relief/releases') / name
current = Path('/srv/relief/current')
previous = current.resolve()
config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
backup = Path('/etc/nginx/relief-backup') / f'{name}-before-anchor.conf'
ledger = Path('/var/lib/relief/live-donations.sqlite')
ledger_backup = ledger.with_name(f'live-donations.{name}.backup.sqlite')
anchor_db = Path('/var/lib/relief/anchors.sqlite')
anchor_env = Path('/etc/relief/anchor.env')
key_file = Path('/etc/relief/anchor.key')
rpc_file = Path('/etc/relief/anchor-rpc.url')
units = {Path('/etc/systemd/system/relief-anchor.service'): here / 'relief-anchor.service',
         Path('/etc/systemd/system/relief-anchor.timer'): here / 'relief-anchor.timer'}
dropin = Path('/etc/systemd/system/relief-test.service.d/40-anchor.conf')
dropin_text = f'[Service]\nEnvironment=ANCHOR_DB_PATH={anchor_db}\n'
creds = Path('/etc/systemd/system/relief-anchor.service.d/20-credentials.conf')
web = source / 'apps/web'

# 1. Checks
assert not release.exists() and not backup.exists() and not ledger_backup.exists(), 'release or backup already exists; inspect before retry'
assert (web / '.next/BUILD_ID').exists(), 'build apps/web first'
assert (web / '.next/server/app/huong-dan.html').exists(), 'build has no /huong-dan page: wrong checkout?'
for gone in ('transparency.html', 'transparency', 'admin'):
    assert not (web / '.next/server/app' / gone).exists(), f'build still has {gone}: wrong checkout or stale .next'
for f in ('scripts/anchor-job.mjs', 'src/lib/anchor-core.ts'):
    assert (web / f).exists(), f'{f} missing in source'
assert previous != release
features = subprocess.run(['/usr/local/bin/node', '-p', 'process.features.typescript'], check=True, capture_output=True, text=True).stdout.strip()
assert features in ('strip', 'transform'), f'Node cannot run the job TypeScript (process.features.typescript={features})'
relief_gid = grp.getgrnam('relief').gr_gid
for f in (key_file, rpc_file):
    st = f.stat()
    assert st.st_uid == 0 and st.st_gid == relief_gid and st.st_mode & 0o007 == 0 and st.st_mode & 0o040, f'{f} must be root:relief, group-readable, no world access'

unit = subprocess.run(['systemctl', 'cat', 'relief-test'], check=True, capture_output=True, text=True).stdout
env_files = [Path(p) for p in re.findall(r'^EnvironmentFile=-?(\S+)', unit, re.M)]
service_env = unit + ''.join(p.read_text() for p in env_files if p.exists())
assert re.search(r'^Environment=OWNER_PORTAL_MODE=public-draft$', unit, re.M), 'service is not in public-draft mode'
assert 'DISBURSEMENT_' not in service_env, 'a DISBURSEMENT_* variable is configured; the gate must stay off on Azure'

def value(key):
    found = None
    for text in [unit] + [p.read_text() for p in env_files if p.exists()]:
        for m in re.finditer(rf'^\s*(?:Environment=)?"?{key}=([^"\n]*)"?\s*$', text, re.M): found = m.group(1).strip().strip("'")
    return found
live_db, live_conn = value('LIVE_DONATIONS_DB_PATH'), value('LIVE_CONNECTIONS_PATH')
assert live_db and live_conn, 'LIVE_DONATIONS_DB_PATH / LIVE_CONNECTIONS_PATH not found in the service config'
assert Path(live_db).resolve() == ledger, f'unexpected ledger path {live_db}'
dropin_existed = dropin.exists()
if dropin_existed:
    assert dropin.read_text() == dropin_text, f'{dropin} has other content; inspect before retry'
    service_env = re.sub(rf'^Environment=ANCHOR_DB_PATH={re.escape(str(anchor_db))}$', '', service_env, count=1, flags=re.M)
assert 'ANCHOR_' not in service_env, 'the web service has other ANCHOR_* settings; inspect before retry'

# The live connections file, as a path root can read: the web service may itself receive it as a credential.
web_cred = '/run/credentials/relief-test.service/'
if live_conn.startswith(web_cred):
    m = re.search(rf'^LoadCredential={re.escape(live_conn[len(web_cred):])}:(\S+)$', unit, re.M)
    assert m, f'cannot find the source of {live_conn} in the web service'
    conn_src = Path(m.group(1))
else:
    conn_src = Path(live_conn)
assert conn_src.is_file(), f'live connections file {conn_src} missing'
creds_text = (f'[Service]\nLoadCredential=anchor.key:{key_file}\nLoadCredential=anchor-rpc.url:{rpc_file}\n'
              f'LoadCredential=live-connections.json:{conn_src}\n')
creds_existed = creds.exists()
if creds_existed:
    sources = set(re.findall(r'^LoadCredential=[^:\s]+:(\S+)$', creds.read_text(), re.M))
    assert {str(key_file), str(rpc_file), str(conn_src)} <= sources, f'{creds} does not load the key, RPC URL and connections; inspect'

old = config.read_text()
assert old.count('    ~^GET:/$ 1;') == 1, 'Nginx map not in the expected form'
assert '/huong-dan' in old, 'guide route missing: install-guide-release.py first'
stale = ['    ~^GET:/transparency(?:\\?.*)?$ 1;\n', '    ~^GET:/blockchain-evidence\\.json$ 1;\n']
new = old
for line in stale:
    assert new.count(line) <= 1, f'unexpected duplicate {line!r}'
    new = new.replace(line, '')
removed = [l.strip() for l in stale if l in old]
spec = importlib.util.spec_from_file_location('close_simulation_routes', here / 'close-simulation-routes.py')
closer = importlib.util.module_from_spec(spec); spec.loader.exec_module(closer)
new, closed = closer.close_simulation(new)
removed += closed

existing_units = {dst: dst.exists() for dst in units}
for dst, src in units.items():
    assert not dst.exists() or dst.read_text() == src.read_text(), f'{dst} exists with other content; inspect before retry'

# 2. Ledger backup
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
    os.chown(ledger_backup, 0, relief_gid)
    print('Ledger backup:', ledger_backup, 'orders/events =', counts[1], 'schema =', before_version)

# 4. Release copy
shutil.copy2(config, backup)
release.mkdir()
run('rsync', '-a', '--exclude=.next', str(previous) + '/', str(release) + '/')
run('rsync', '-a', str(web / '.next') + '/', str(release / 'apps/web/.next') + '/')
run('rsync', '-a', '--ignore-existing', str(previous / 'apps/web/.next/static') + '/', str(release / 'apps/web/.next/static') + '/')
for d in ('src', 'scripts'):
    run('rsync', '-a', '--delete', str(web / d) + '/', str(release / 'apps/web' / d) + '/')
run('chown', '-R', 'root:root', str(release))
(release / 'apps/web/.next/cache').mkdir(parents=True, exist_ok=True)
run('chown', '-R', 'relief:relief', str(release / 'apps/web/.next/cache'))

# 5. Anchor config (no secret values in it)
env_created = not anchor_env.exists()
wanted = {'ANCHOR_CHAIN_ID': '11155111', 'ANCHOR_DB_PATH': str(anchor_db), 'ANCHOR_KEY_FILE': str(key_file),
          'ANCHOR_RPC_URL_FILE': str(rpc_file), 'LIVE_DONATIONS_DB_PATH': live_db, 'LIVE_CONNECTIONS_PATH': live_conn}
if env_created:
    anchor_env.write_text(''.join(f'{k}={v}\n' for k, v in wanted.items()))
    os.chown(anchor_env, 0, relief_gid); os.chmod(anchor_env, 0o640)
else:
    have = dict(l.split('=', 1) for l in anchor_env.read_text().splitlines() if '=' in l and not l.startswith('#'))
    assert 'ANCHOR_RPC_URL' not in have, 'anchor.env must not hold the RPC URL; use ANCHOR_RPC_URL_FILE'
    for k, v in wanted.items(): assert have.get(k) == v, f'anchor.env {k} differs; inspect before retry'

def switch(target):
    temp = Path('/srv/relief/anchor-swap')
    assert not temp.exists() and not temp.is_symlink()
    os.symlink(target, temp); os.replace(temp, current)
try:
    for dst, src in units.items(): shutil.copy2(src, dst); os.chmod(dst, 0o644)
    if not dropin_existed: dropin.write_text(dropin_text); os.chmod(dropin, 0o644)
    if not creds_existed:
        creds.parent.mkdir(exist_ok=True); creds.write_text(creds_text); os.chmod(creds, 0o644)
    run('systemctl', 'daemon-reload')
    config.write_text(new)
    run('nginx', '-t')
    switch(release)
    run('systemctl', 'restart', 'relief-test')
    run('systemctl', 'is-active', '--quiet', 'relief-test')
    run('systemctl', 'reload', 'nginx')
except Exception:
    shutil.copy2(backup, config)
    if not dropin_existed: dropin.unlink(missing_ok=True)
    if not creds_existed: creds.unlink(missing_ok=True)
    for dst, existed in existing_units.items():
        if not existed: dst.unlink(missing_ok=True)
    if env_created: anchor_env.unlink(missing_ok=True)
    run('systemctl', 'daemon-reload')
    if current.resolve() != previous: switch(previous)
    run('systemctl', 'restart', 'relief-test')
    run('nginx', '-t'); run('systemctl', 'reload', 'nginx')
    print('Failed: restored Nginx and the previous release', previous)
    raise
assert ledger_version() == before_version, 'ledger schema changed unexpectedly; investigate'
print('Nginx lines removed:', removed or 'none (already absent)')
print('anchor.env:', 'created' if env_created else 'kept as is', '| credentials drop-in:', 'kept as is' if creds_existed else 'created')
print('Published anchor release. Previous release:', previous)
if 'ANCHOR_CONTRACT=' not in anchor_env.read_text():
    print('Next: deploy ReliefAnchor, add ANCHOR_CONTRACT/ANCHOR_DEPLOY_BLOCK to anchor.env, then enable relief-anchor.timer (deploy/README.md).')
else:
    print('Contract already configured; the timer, if enabled, runs the job from the new release.')
