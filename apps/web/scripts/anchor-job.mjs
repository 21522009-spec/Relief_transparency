// Anchor job: writes the Merkle root of new money records to the ReliefAnchor contract.
// Runs outside the web process (systemd timer). It only READS the live ledger.
//
//   node scripts/anchor-job.mjs new-key <key file>       create the server's signing key (prints the address only)
//   node scripts/anchor-job.mjs deploy <artifact.json>   deploy ReliefAnchor with that key (prints address and block)
//   node scripts/anchor-job.mjs run                      append new records and anchor one batch
//   node scripts/anchor-job.mjs status                   counts, without touching the chain
//
// Environment: ANCHOR_DB_PATH, LIVE_DONATIONS_DB_PATH, LIVE_CONNECTIONS_PATH, ANCHOR_RPC_URL (or ANCHOR_RPC_URL_FILE), ANCHOR_CHAIN_ID,
// ANCHOR_KEY_FILE, and for run: ANCHOR_CONTRACT, ANCHOR_DEPLOY_BLOCK. Never print the key or the RPC URL
// (it usually contains an API key).
// Under systemd, secrets come as credentials (LoadCredential=anchor.key, anchor-rpc.url, live-connections.json):
// the service user never needs read access to /etc/relief. A credential of that name wins over the path setting.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, createWalletClient, http } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { appendRecords, liveRecords, markConfirmed, markFailed, markSent, nextBatch, openAnchors } from '../src/lib/anchor-core.ts';

const abi = [
  { type: 'function', name: 'anchor', stateMutability: 'nonpayable', inputs: [{ name: 'fromSeq', type: 'uint64' }, { name: 'toSeq', type: 'uint64' }, { name: 'root', type: 'bytes32' }, { name: 'head', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'lastSeq', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'writer', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'event', name: 'Anchored', inputs: [{ name: 'batch', type: 'uint64', indexed: true }, { name: 'fromSeq', type: 'uint64', indexed: true },
    { name: 'toSeq', type: 'uint64', indexed: false }, { name: 'root', type: 'bytes32', indexed: false }, { name: 'head', type: 'bytes32', indexed: false }] },
];

const env = name => { const v = process.env[name]; if (!v) throw new Error(`missing ${name}`); return v; };
const credential = (name, setting) => {
  const dir = process.env.CREDENTIALS_DIRECTORY;
  return dir && existsSync(join(dir, name)) ? join(dir, name) : env(setting);
};
const log = (...parts) => console.log(new Date().toISOString(), ...parts);
// The RPC URL carries an API key: read it from a root-owned file rather than an environment file when possible.
let rpcUrlCache = process.env.ANCHOR_RPC_URL || '';
const rpcUrl = () => {
  if (!rpcUrlCache) rpcUrlCache = readFileSync(credential('anchor-rpc.url', 'ANCHOR_RPC_URL_FILE'), 'utf8').trim();
  if (!/^(https:\/\/\S+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/\S*)?)$/.test(rpcUrlCache)) throw new Error('missing ANCHOR_RPC_URL or ANCHOR_RPC_URL_FILE (https, or http on this machine only)');
  return rpcUrlCache;
};

function clients() {
  const chainId = Number(env('ANCHOR_CHAIN_ID'));
  const key = readFileSync(credential('anchor.key', 'ANCHOR_KEY_FILE'), 'utf8').trim();
  if (!/^0x[0-9a-f]{64}$/i.test(key)) throw new Error('key file is not a private key');
  const account = privateKeyToAccount(key);
  const chain = { id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl()] } } };
  const transport = http(rpcUrl(), { timeout: 30_000, retryCount: 2 });
  return { chainId, account, read: createPublicClient({ chain, transport }), write: createWalletClient({ chain, transport, account }) };
}

async function checkChain(read, chainId) {
  const actual = await read.getChainId();
  if (actual !== chainId) throw new Error(`RPC is chain ${actual}, expected ${chainId}`);
}

async function settle(db, read, batch, receipt) {
  if (receipt.status !== 'success') { markFailed(db, batch.id, 'transaction reverted'); log('batch', batch.id, 'reverted; it will be batched again'); return; }
  const block = await read.getBlock({ blockNumber: receipt.blockNumber });
  markConfirmed(db, batch.id, receipt.transactionHash, Number(receipt.blockNumber), Number(block.timestamp) * 1000);
  log('batch', batch.id, `records ${batch.fromSeq}-${batch.toSeq} anchored in block`, Number(receipt.blockNumber), receipt.transactionHash);
}

async function run() {
  const db = openAnchors(env('ANCHOR_DB_PATH'));
  try {
    const added = appendRecords(db, liveRecords(env('LIVE_DONATIONS_DB_PATH'), credential('live-connections.json', 'LIVE_CONNECTIONS_PATH')));
    if (added) log('appended', added, 'new records');
    const { chainId, account, read, write } = clients();
    const contract = env('ANCHOR_CONTRACT').toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(contract)) throw new Error('ANCHOR_CONTRACT is not an address');
    const batch = nextBatch(db, { chainId, contract });
    if (!batch) { log('nothing to anchor'); return; }
    await checkChain(read, chainId);
    const writer = (await read.readContract({ address: contract, abi, functionName: 'writer' })).toLowerCase();
    if (writer !== account.address.toLowerCase()) throw new Error('this key is not the contract writer');

    // A transaction sent by an earlier run: settle it, or send again if the network dropped it.
    if (batch.status === 'sent' && batch.txHash) {
      const receipt = await read.getTransactionReceipt({ hash: batch.txHash }).catch(() => null);
      if (receipt) return settle(db, read, batch, receipt);
      const pending = await read.getTransaction({ hash: batch.txHash }).catch(() => null);
      if (pending) { log('batch', batch.id, 'still pending', batch.txHash); return; }
      log('batch', batch.id, 'transaction not found on the network; checking the contract before sending again');
    }

    const lastSeq = Number(await read.readContract({ address: contract, abi, functionName: 'lastSeq' }));
    if (lastSeq >= batch.toSeq) {
      // Anchored already (for example the run stopped right after sending). Find it instead of sending again.
      const events = await read.getContractEvents({ address: contract, abi, eventName: 'Anchored', args: { fromSeq: BigInt(batch.fromSeq) },
        fromBlock: BigInt(process.env.ANCHOR_DEPLOY_BLOCK || 0), strict: true });
      const match = events.find(e => Number(e.args.toSeq) === batch.toSeq && e.args.root.toLowerCase() === batch.root && e.args.head.toLowerCase() === batch.head);
      if (!match) { markFailed(db, batch.id, `contract already at ${lastSeq} with a different batch`); throw new Error('contract and anchor ledger disagree; investigate before anchoring'); }
      return settle(db, read, batch, await read.getTransactionReceipt({ hash: match.transactionHash }));
    }
    if (lastSeq + 1 !== batch.fromSeq) { markFailed(db, batch.id, `contract expects ${lastSeq + 1}`); throw new Error('contract and anchor ledger disagree; investigate before anchoring'); }

    const hash = await write.writeContract({ address: contract, abi, functionName: 'anchor', args: [BigInt(batch.fromSeq), BigInt(batch.toSeq), batch.root, batch.head] });
    markSent(db, batch.id, hash);
    log('batch', batch.id, `records ${batch.fromSeq}-${batch.toSeq} sent`, hash);
    const receipt = await read.waitForTransactionReceipt({ hash, timeout: 180_000 }).catch(() => null);
    if (!receipt) { log('batch', batch.id, 'not mined yet; the next run checks it'); return; }
    await settle(db, read, batch, receipt);
  } finally { db.close(); }
}

async function deploy(artifactPath) {
  const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
  if (artifact.contractName !== 'ReliefAnchor' || !/^0x[0-9a-f]+$/i.test(artifact.bytecode)) throw new Error('not the ReliefAnchor artifact');
  const { chainId, account, read, write } = clients();
  await checkChain(read, chainId);
  const balance = await read.getBalance({ address: account.address });
  if (balance === 0n) throw new Error(`address ${account.address} has no ETH for gas yet`);
  const hash = await write.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [account.address] });
  log('deploy sent', hash);
  const receipt = await read.waitForTransactionReceipt({ hash, timeout: 300_000 });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error('deployment failed');
  console.log(`ANCHOR_CONTRACT=${receipt.contractAddress}\nANCHOR_DEPLOY_BLOCK=${receipt.blockNumber}`);
}

function newKey(file) {
  if (!file) throw new Error('usage: new-key <key file>');
  if (existsSync(file)) throw new Error('key file already exists; never overwrite a key');
  const key = generatePrivateKey();
  writeFileSync(file, key + '\n', { mode: 0o600, flag: 'wx' });
  console.log('Anchor address (send test ETH here):', privateKeyToAccount(key).address);
}

function status() {
  const db = openAnchors(env('ANCHOR_DB_PATH'));
  try {
    const rows = db.prepare('SELECT status, COUNT(*) n, MAX(to_seq) last FROM anchor_batches GROUP BY status').all();
    const entries = db.prepare('SELECT COUNT(*) n, MAX(seq) last FROM anchor_entries').get();
    console.log('entries:', entries.n, 'last seq:', entries.last ?? 0);
    for (const r of rows) console.log(`batches ${r.status}:`, r.n, 'up to seq', r.last);
  } finally { db.close(); }
}

const [command, arg] = process.argv.slice(2);
const jobs = { run: () => run(), status: () => status(), deploy: () => deploy(arg), 'new-key': () => newKey(arg) };
if (!jobs[command]) { console.error('usage: anchor-job.mjs run | status | deploy <artifact.json> | new-key <key file>'); process.exit(2); }
// viem errors can quote the RPC URL, which usually carries an API key: never print it.
const redact = text => (rpcUrlCache ? text.split(rpcUrlCache).join('[rpc]') : text);
Promise.resolve().then(jobs[command]).catch(error => {
  const message = error instanceof Error ? (error.shortMessage || error.message) : String(error);
  console.error(new Date().toISOString(), 'anchor job failed:', redact(message).replace(/https?:\/\/\S+/g, '[url]'));
  process.exitCode = 1;
});
