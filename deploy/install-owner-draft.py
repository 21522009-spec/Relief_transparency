"""Run on the existing VM with sudo; deploy drafts only, preserve BIDV pilot location."""
from pathlib import Path
import subprocess
import shutil
import os

def run(*args):
    subprocess.run(args, check=True)

source = Path('/home/azureuser/relief-owners-20261203')
release = Path('/srv/relief/releases/2026-12-03-owner-draft')
current = Path('/srv/relief/current')
previous = current.resolve()
config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
backup = Path('/etc/nginx/relief-backup/20261203-before-owners.conf')
dropin = Path('/etc/systemd/system/relief-test.service.d/30-owner-draft.conf')
assert not release.exists(), 'Release already exists; inspect before retry'
assert not backup.exists(), 'Backup already exists; inspect before retry'
assert not dropin.exists(), 'Owner override already exists'
assert (source / 'apps/web/.next/BUILD_ID').exists()
old = config.read_text()
assert old.count('    location / {') == 1
assert 'location = /bidv-pilot/sepay' in old
new = old.replace('    ~^GET:/$ 1;', '''    ~^GET:/$ 1;
    ~^GET:/owners(?:\\?.*)?$ 1;
    ~^GET:/api/owners/session$ 1;
    ~^POST:/api/owners/(?:register|login|logout|funds)$ 1;''')
new = new.replace('limit_conn_zone $binary_remote_addr', 'limit_req_zone $binary_remote_addr zone=relief_owner_auth:1m rate=2r/s;\nlimit_conn_zone $binary_remote_addr')
new = new.replace('    location / {', '''    location ^~ /api/owners/ {
        limit_req zone=relief_owner_auth burst=8 nodelay;
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header Connection "";
        proxy_set_header Cookie $http_cookie;
        proxy_set_header Authorization "";
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Middleware-Subrequest "";
        proxy_connect_timeout 3s;
        proxy_read_timeout 15s;
        proxy_send_timeout 15s;
        proxy_hide_header X-Powered-By;
        proxy_no_cache 1;
        proxy_cache off;
    }
    location / {''')
backup.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(config, backup)
release.mkdir()
run('rsync', '-a', '--exclude=.next', '--exclude=.next.previous', str(previous) + '/', str(release) + '/')
run('rsync', '-a', str(source / 'apps/web/.next') + '/', str(release / 'apps/web/.next') + '/')
run('rsync', '-a', '--ignore-existing', str(previous / 'apps/web/.next/static') + '/', str(release / 'apps/web/.next/static') + '/')
run('chown', '-R', 'root:root', str(release))
cache = release / 'apps/web/.next/cache'
cache.mkdir(parents=True, exist_ok=True)
run('chown', '-R', 'relief:relief', str(cache))
dropin.write_text('''[Service]
Environment=OWNER_PORTAL_MODE=public-draft
Environment=OWNER_PUBLIC_ORIGIN=https://relief-transparency-demo.eastasia.cloudapp.azure.com
Environment=OWNER_DB_PATH=/var/lib/relief/owners.sqlite
''')
def switch(target):
    temp = Path('/srv/relief/current-owner-swap')
    assert not temp.exists() and not temp.is_symlink()
    os.symlink(target, temp)
    os.replace(temp, current)
try:
    config.write_text(new)
    run('nginx', '-t')
    switch(release)
    run('systemctl', 'daemon-reload')
    run('systemctl', 'restart', 'relief-test')
    run('systemctl', 'is-active', '--quiet', 'relief-test')
    run('systemctl', 'reload', 'nginx')
except Exception:
    shutil.copy2(backup, config)
    dropin.unlink(missing_ok=True)
    if current.resolve() != previous:
        switch(previous)
    run('systemctl', 'daemon-reload')
    run('systemctl', 'restart', 'relief-test')
    run('nginx', '-t')
    run('systemctl', 'reload', 'nginx')
    raise
print('Deployed owner drafts; prior release:', previous)
