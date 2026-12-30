from pathlib import Path
import subprocess
import os

def run(*args):
    subprocess.run(args, check=True)

current = Path('/srv/relief/current')
old = current.resolve()
assert old == Path('/srv/relief/releases/2026-12-03-owner-draft')
release = Path('/srv/relief/releases/2026-12-03-owner-draft-ui2')
assert not release.exists()
release.mkdir()
run('rsync', '-a', '--exclude=.next', str(old) + '/', str(release) + '/')
run('rsync', '-a', '/home/azureuser/relief-owners-20261203/apps/web/.next/', str(release / 'apps/web/.next') + '/')
run('rsync', '-a', '--ignore-existing', str(old / 'apps/web/.next/static') + '/', str(release / 'apps/web/.next/static') + '/')
run('chown', '-R', 'root:root', str(release))
run('chown', '-R', 'relief:relief', str(release / 'apps/web/.next/cache'))
temp = Path('/srv/relief/owner-css-swap')
assert not temp.exists() and not temp.is_symlink()
os.symlink(release, temp)
os.replace(temp, current)
try:
    run('systemctl', 'restart', 'relief-test')
    run('systemctl', 'is-active', '--quiet', 'relief-test')
except Exception:
    os.symlink(old, temp)
    os.replace(temp, current)
    run('systemctl', 'restart', 'relief-test')
    raise
print('Owner draft CSS release active')
