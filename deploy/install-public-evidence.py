"""Publish read-only synthetic chain evidence and the explicitly blocked fiat payout page."""
from pathlib import Path
import os, subprocess, shutil

def run(*args): subprocess.run(args, check=True)

release = Path('/srv/relief/releases/2026-12-04-public-evidence')
source = Path('/home/azureuser/relief-live-20261204')
current = Path('/srv/relief/current')
previous = current.resolve()
config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
backup = Path('/etc/nginx/relief-backup/20261204-before-public-evidence.conf')
assert not release.exists() and not backup.exists()
assert (source/'apps/web/.next/BUILD_ID').exists()
old = config.read_text()
assert old.count('    ~^GET:/$ 1;') == 1
new = old.replace('    ~^GET:/$ 1;', '''    ~^GET:/$ 1;
    ~^GET:/transparency(?:\\?.*)?$ 1;
    ~^GET:/disbursements(?:\\?.*)?$ 1;
    ~^GET:/blockchain-evidence\\.json$ 1;''')
shutil.copy2(config, backup)
release.mkdir()
run('rsync','-a','--exclude=.next',str(previous)+'/',str(release)+'/')
run('rsync','-a',str(source/'apps/web/.next')+'/',str(release/'apps/web/.next')+'/')
run('rsync','-a','--ignore-existing',str(previous/'apps/web/.next/static')+'/',str(release/'apps/web/.next/static')+'/')
shutil.copy2(source/'apps/web/public/blockchain-evidence.json',release/'apps/web/public/blockchain-evidence.json')
run('chown','-R','root:root',str(release))
(release/'apps/web/.next/cache').mkdir(parents=True,exist_ok=True)
run('chown','-R','relief:relief',str(release/'apps/web/.next/cache'))
def switch(target):
    temp=Path('/srv/relief/evidence-swap')
    assert not temp.exists() and not temp.is_symlink()
    os.symlink(target,temp); os.replace(temp,current)
try:
    config.write_text(new)
    run('nginx','-t')
    switch(release)
    run('systemctl','restart','relief-test')
    run('systemctl','is-active','--quiet','relief-test')
    run('systemctl','reload','nginx')
except Exception:
    shutil.copy2(backup,config)
    if current.resolve()!=previous: switch(previous)
    run('systemctl','restart','relief-test')
    run('nginx','-t'); run('systemctl','reload','nginx')
    raise
print('Published read-only evidence; fiat payouts remain unimplemented and blocked.')
