"""Close the simulation API routes in Nginx. Only Nginx changes: no release switch, no ledger access.

The website no longer calls /api/fiat/* or /api/webhooks/sepay (the simulated donation flow). Real
donations use /api/live/... and are not touched. Run on the VM with sudo:
    sudo python3 close-simulation-routes.py           dry run: prints the allow lines it would remove
    sudo python3 close-simulation-routes.py --apply   removes them, checks nginx -t, reloads Nginx
Only allow lines (value 1) in the $relief_allowed map are removed; blocking rules stay. On failure the
previous config is restored. Safe to run again: with nothing left to remove it changes nothing.
"""
from datetime import datetime, timezone
from pathlib import Path
import re, shutil, subprocess, sys

SIMULATION_ALLOW = re.compile(r'^[ \t]+"?~\^(?:GET|POST):/api/(?:fiat/|webhooks/sepay)[^\n]*[ \t]1;[ \t]*\n', re.M)

def close_simulation(text):
    """Returns the config without simulation allow lines, and the removed lines."""
    start = text.find('$relief_allowed {')
    assert start >= 0 and text.count('$relief_allowed {') == 1, 'Nginx allow map not in the expected form'
    end = text.index('\n}', start) + 1  # keep the last line's newline inside the block
    block = text[start:end]
    removed = [m.group(0).strip() for m in SIMULATION_ALLOW.finditer(block)]
    return text[:start] + SIMULATION_ALLOW.sub('', block) + text[end:], removed

if __name__ == '__main__':
    if sys.argv[1:] not in ([], ['--apply']): sys.exit(__doc__)
    apply = sys.argv[1:] == ['--apply']
    config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
    old = config.read_text()
    new, removed = close_simulation(old)
    assert '/api/live/' in new and '/funds' in new, 'live routes missing from the allow map; inspect before changing'
    print('Allow lines to remove:' if removed else 'Nothing to remove: simulation routes are already closed.')
    for line in removed: print('   ', line)
    if not removed or not apply:
        if removed: print('Dry run only. Run again with --apply to remove them.')
        sys.exit(0)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup = Path('/etc/nginx/relief-backup') / f'{stamp}-before-close-simulation.conf'
    assert not backup.exists()
    shutil.copy2(config, backup)
    try:
        config.write_text(new)
        subprocess.run(['nginx', '-t'], check=True)
        subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    except Exception:
        shutil.copy2(backup, config)
        subprocess.run(['nginx', '-t'], check=True); subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
        print('Failed: restored', backup)
        raise
    print('Closed. Backup of the previous config:', backup)
