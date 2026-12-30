"""Allow the two Next.js client chunks whose path contains an encoded dynamic segment.

Next names the chunk of app/funds/[fundId] and app/receipts/[receiptId] as
/_next/static/chunks/app/funds/%5BfundId%5D/page-<16 hex>.js. The Nginx raw-path filter rejects every
'%' before the query, so those pages failed with ChunkLoadError. This opens exactly those two chunk
shapes; every other encoded path is still rejected.

Run on the VM with sudo: sudo python3 allow-route-chunks.py
"""
from pathlib import Path
import shutil, subprocess, time

config = Path('/etc/nginx/conf.d/relief-donor-https.conf')
backup = Path('/etc/nginx/relief-backup') / f'{time.strftime("%Y%m%d-%H%M%S")}-before-route-chunks.conf'
chunk = r'/_next/static/chunks/app/(?:funds/%5BfundId%5D|receipts/%5BreceiptId%5D)/page-[0-9a-f]{16}\.js$'

old = config.read_text()
assert '%5BfundId%5D' not in old, 'route chunks already allowed'
bad_anchor = '    ~^[^?]*% 1;'
allow_anchor = '    ~^GET:/_next/static/[a-zA-Z0-9_./-]+(?:\\?.*)?$ 1;'
assert old.count(bad_anchor) == 1 and old.count(allow_anchor) == 1, 'Nginx maps not in the expected form'
# Nginx tests map regexes in order of appearance, so the exception must come before the '%' rule.
new = old.replace(bad_anchor, f'    "~^{chunk}" 0;\n' + bad_anchor)
new = new.replace(allow_anchor, allow_anchor + f'\n    "~^GET:{chunk}" 1;')

shutil.copy2(config, backup)
try:
    config.write_text(new)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
except Exception:
    shutil.copy2(backup, config)
    subprocess.run(['nginx', '-t'], check=True)
    subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    raise
print('Allowed fund and receipt page chunks. Nginx backup:', backup)
