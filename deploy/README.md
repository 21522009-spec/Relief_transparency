# Azure Test deployment candidates (not installed)

These files are review inputs, not an installer and not a public-ready release.

2026-11-28: Node and nginx are installed on the test VM; nginx service remains
masked. `node deploy/check-nginx-runtime.mjs` passed on that Linux host using
temporary loopback listeners and a self-signed test certificate. It validates
the rendered proxy with a synthetic upstream, not the real app or public TLS.
The harness needs nginx, openssl, Node, and free local ports18443/13100.

## Contents

- `render-nginx.mjs`: emits a TLS nginx server for an explicitly supplied DNS hostname.
  Usage: `node deploy/render-nginx.mjs relief.example.org` (example only).
- `render-nginx.test.mjs`: generator/regex regression tests; run
  `node --test deploy/render-nginx.test.mjs`.
- `relief-test.service`: non-root Next production service bound to loopback.
- `relief-anchor.service` / `relief-anchor.timer`: the background timestamp job,
  every 10 minutes, as user `relief` with only `/etc/relief/anchor.env`.

## Required before installation

1. Confirm Azure disk/IP SKU, spending limit and budget; select DNS/HTTPS hostname.
2. Review current Next security advisories and patch dependencies if required.
3. Install a verified Node24 runtime; verify `/usr/local/bin/node` matches service.
   Build on Linux with frozen lockfile, not Windows node_modules. VM has about
   892MiB RAM and no swap; select a controlled build strategy before building.
4. Create service user `relief`, immutable release at `/srv/relief/current`, and
   writable `/var/lib/relief` and `.next/cache`. Keep `.next/cache` writable only
   to this user. Provision `/etc/relief/test.env` root-owned mode0600; systemd
   reads it before dropping privileges. Use a NEW Test DB and admin secret.
5. Environment must include `FIAT_MODE=test`, `FIAT_PUBLIC_ORIGIN=https://HOST`,
   `FIAT_TEST_DB_PATH=/var/lib/relief/test.sqlite`, `FIAT_TEST_ADMIN_KEY`.
   SePay remains disabled until separately provisioned Test HMAC/account/VA;
   never copy local env wholesale. Live is not enabled by these templates.
6. TLS certificates must exist at paths emitted by renderer. No port80 listener
   or ACME challenge flow is provided; choose certificate bootstrap/renewal first.
   A DNS name alone is not a valid certificate.
7. Run `nginx -t` and `systemd-analyze verify` in the actual server environment.
   Tests here do NOT certify nginx parsing or runtime behavior.
8. Test on loopback with synthetic upstream and then real Next before exposing:
   unknown Host, encoded/dot/slash/admin routes, wrong method, wrong Origin,
   oversized body, rate limiting (429), forged forwarded headers, bad HMAC,
   and duplicate webhook. Verify legitimate Next chunks load in a browser.
9. Request approval for public ingress, then configure only80/443 as required.
   Never open3100/8545. Do not replace the working SePay webhook yet.

## Public fund history and open-amount QR (live ledger schema v2)

`install-public-history.py <source> <release>` opens exactly four GET routes:
`/funds/<fund uuid>`, `/receipts/PG<16 hex>` and the matching
`/api/live/public/...` JSON. Build with `OWNER_PORTAL_MODE=public-draft`.
The script takes a sqlite3 online backup of `live-donations.sqlite` first. On
first access the app migrates the ledger and keeps `.pre-v1.bak` / `.pre-v2.bak`:
v1 adds `receipt_id` and `received_amount`; v2 lets `live_orders.amount` be NULL
for open-amount QR (`amount_mode='open'`) and stores `amount`/`direction` for
every notification in `live_events`. No table is added.
v3 adds the owner's reconciliation decision to `live_events` (`resolution`,
`resolved_at`, `resolver_id`, `resolution_note`, `receipt_id`); v2-aware releases
keep working on a v3 ledger.
Rollback: releases before v2 insert events positionally and FAIL on a v2 ledger.
Roll back only to a v2-aware release. Restoring a backup is acceptable only if
`SELECT MAX(created_at) FROM live_events` shows nothing newer than the backup.
Old fixed-amount QR codes still valid at deploy time keep the exact-amount rule.
Before announcing open-amount QR, scan one with the banking app used for the
demo and confirm it asks for the amount and keeps the transfer content.
After deploying, check from a logged-out browser: the fund page total equals
`SELECT SUM(received_amount) FROM live_orders WHERE fund_id=? AND status='confirmed'`,
a pending request is not counted, and `/api/live/public/receipts/RF...` is 404.

## Simulated disbursement and user guide (no ledger schema change)

`install-guide-release.py <source> <release>` publishes the build with steps A-C,
statement import, corrections and `/huong-dan`. It opens exactly one route,
`GET /huong-dan`. It refuses to run unless the service is `public-draft` with no
`DISBURSEMENT_*` variable, so the disbursement gate stays off on Azure and
`/api/owners/disbursement*`, `/api/owners/voucher`, `/api/owners/statement` and
`/api/disbursements/vouchers/...` remain blocked by Nginx. The live ledger stays
at v3; on failure the script switches back to the previous release.

## Product-only build with background blockchain timestamps

`install-anchor-release.py <source> <release>` publishes the build without the
test/demo screens and with the receipt timestamp line. It removes the Nginx lines
for `/transparency` and `/blockchain-evidence.json`, adds no route, copies
`apps/web/src` and `apps/web/scripts` (the anchor job runs from them), writes
`/etc/relief/anchor.env` (no secret values), installs `relief-anchor.service` and
`relief-anchor.timer` without enabling the timer, and gives the web service
`ANCHOR_DB_PATH` through `relief-test.service.d/40-anchor.conf`.

Prepared by hand beforehand, never pasted anywhere: `/etc/relief/anchor.key`
(from `anchor-job.mjs new-key`) and `/etc/relief/anchor-rpc.url` (https RPC
URL), both `root:relief` mode 640. The wallet needs Sepolia test ETH.

`/etc/relief` stays `750 root:root`, so user `relief` cannot read anything in
it. Do not widen it: the installer writes the drop-in
`relief-anchor.service.d/20-credentials.conf`, and systemd hands the key, the
RPC URL and the live connections file to the job with `LoadCredential`. The job
prefers `$CREDENTIALS_DIRECTORY/{anchor.key,anchor-rpc.url,live-connections.json}`
over the path settings. Running the installer again for an upgrade checks the
existing `anchor.env`, units and drop-ins and leaves them as they are.

After the first install, once: copy the compiled
`packages/contracts/artifacts/contracts/ReliefAnchor.sol/ReliefAnchor.json` to
`/tmp` (mode 644) and deploy it in a transient unit with the same credentials
(`sudo -u relief` cannot read `anchor.env` or the secrets):

    sudo systemd-run --wait --pipe --collect --uid=relief --gid=relief \
      --working-directory=/srv/relief/current/apps/web \
      -p EnvironmentFile=/etc/relief/anchor.env \
      -p LoadCredential=anchor.key:/etc/relief/anchor.key \
      -p LoadCredential=anchor-rpc.url:/etc/relief/anchor-rpc.url \
      /usr/local/bin/node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
      --disable-warning=ExperimentalWarning scripts/anchor-job.mjs deploy /tmp/ReliefAnchor.json

Append the printed `ANCHOR_CONTRACT=` and `ANCHOR_DEPLOY_BLOCK=` lines to
`anchor.env`, run `systemctl start relief-anchor.service` once and read its
journal, then `systemctl enable --now relief-anchor.timer`. On Azure this was
done on 30/12/2026: do not deploy again. The job reads the live ledger
read-only and writes only `/var/lib/relief/anchors.sqlite`; never delete that
file, since the contract only accepts the next contiguous batch.

## Closing the simulation APIs (Nginx only)

The simulated donation flow is removed from the code: `/api/fiat/*`, `/api/webhooks/sepay`,
their libraries, tests and the webhook relay. Real donations use `/api/live/...` only.
`close-simulation-routes.py` removes the matching allow lines from the live Nginx map
without switching releases (dry run by default, `--apply` to write, rollback on a
failed `nginx -t`). `install-anchor-release.py` and `render-nginx.mjs` apply the same
rule, so a later install does not reopen them.

## Security and operational notes

- Raw URI/method allowlist intentionally rejects extra/trailing API querystrings,
  HEAD and encoded paths. Change only with corresponding negative tests.
- Preserve public Host, strip cookies/Authorization and spoofable forwarding
  headers. Public access never authorizes administrative routes. Native OpenSSH
  forwarding to port3100 is the separate admin path; bearer key is still required.
- Limits are initial conservative values, not load-tested production capacity.
- nginx access and request-bearing error logs are disabled to avoid leaking
  private lookup tokens. Add aggregate health metrics without request URLs or
  payloads; inspect application logs separately before production.
- No generic '/' redirect, dashboard, image optimizer or public Hardhat routes.
- Restart/persistence, SQLite consistent backup + restore, rollback and TLS
  renewal remain required acceptance checks. Never copy an active SQLite DB
  without its WAL using a plain filesystem copy.

References: https://nginx.org/en/docs/http/ngx_http_proxy_module.html and
https://nginx.org/en/docs/http/ngx_http_limit_req_module.html .
