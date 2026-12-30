// Tamper-evident timestamps for the website's money records, written to a public blockchain.
//
// The anchor job reads the live ledger READ-ONLY and appends one entry per confirmed donation receipt
// and per owner decision on an unmatched notification to its own ledger (anchors.sqlite). Entries are
// hash-chained and grouped into batches; each batch's Merkle root is written by the job to the
// ReliefAnchor contract. Only the root goes on chain. The live ledger is never written here.
//
// This file uses only node: modules and erasable TypeScript, so the job can load it with plain Node 24.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const ANCHOR_FORMAT = 'relief-anchor-v1';
export const GENESIS = '0x' + '00'.repeat(32);
export const MAX_BATCH = 500;
const HASH = /^0x[0-9a-f]{64}$/;

type Row = Record<string, unknown>;
export type AnchorKind = 'receipt' | 'decision';
export type Payload = Record<string, string>;
export type ProofStep = { side: 'left' | 'right'; hash: string };

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest();
const hex = (data: Buffer) => '0x' + data.toString('hex');
const bytes = (value: string) => { if (!HASH.test(value)) throw new Error('bad hash'); return Buffer.from(value.slice(2), 'hex'); };

// ---- Hashing (also used by the public verification script, so keep it stable).

/** Leaf of one record: SHA-256 of a canonical JSON array. Payload keys are sorted; values are strings. */
export function leafHash(kind: string, ref: string, payload: Payload, salt: string): string {
  const fields = Object.keys(payload).sort().map(k => [k, String(payload[k])]);
  return hex(sha(JSON.stringify([ANCHOR_FORMAT, kind, ref, fields, salt])));
}
/** Hash chain: head(n) = SHA-256(head(n-1) || leaf(n)); head(0) = GENESIS. Deleting or editing any
 * entry changes every later head, including the one written on chain. */
export const chainHead = (previous: string, leaf: string) => hex(sha(Buffer.concat([bytes(previous), bytes(leaf)])));
const pair = (a: string, b: string) => hex(sha(Buffer.concat([bytes(a), bytes(b)])));

/** Merkle root over leaves in sequence order. An odd node is carried up unchanged. */
export function merkleRoot(leaves: string[]): string {
  if (!leaves.length) throw new Error('empty batch');
  let level = leaves;
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pair(level[i], level[i + 1]) : level[i]);
    level = next;
  }
  return level[0];
}
export function merkleProof(leaves: string[], index: number): ProofStep[] {
  if (index < 0 || index >= leaves.length) throw new Error('index out of range');
  const proof: ProofStep[] = [];
  let level = leaves, i = index;
  while (level.length > 1) {
    const sibling = i % 2 ? i - 1 : i + 1;
    if (sibling < level.length) proof.push({ side: i % 2 ? 'left' : 'right', hash: level[sibling] });
    const next: string[] = [];
    for (let j = 0; j < level.length; j += 2) next.push(j + 1 < level.length ? pair(level[j], level[j + 1]) : level[j]);
    level = next; i = Math.floor(i / 2);
  }
  return proof;
}
export function verifyMerkle(leaf: string, proof: ProofStep[], root: string): boolean {
  let node = leaf;
  for (const step of proof) node = step.side === 'left' ? pair(step.hash, node) : pair(node, step.hash);
  return node === root;
}

// ---- Anchor ledger.

export function openAnchors(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS anchor_entries (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ref TEXT NOT NULL, payload TEXT NOT NULL,
      salt TEXT NOT NULL, leaf TEXT NOT NULL, head TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(kind, ref));
    CREATE TABLE IF NOT EXISTS anchor_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT, from_seq INTEGER NOT NULL, to_seq INTEGER NOT NULL,
      root TEXT NOT NULL, head TEXT NOT NULL, chain_id INTEGER NOT NULL, contract TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('prepared','sent','confirmed','failed')),
      tx_hash TEXT, block_number INTEGER, anchored_at INTEGER, error TEXT, created_at INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS anchor_batch_live ON anchor_batches(from_seq) WHERE status <> 'failed';
    CREATE TRIGGER IF NOT EXISTS anchor_entries_no_update BEFORE UPDATE ON anchor_entries
      BEGIN SELECT RAISE(ABORT, 'anchor entries are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS anchor_entries_no_delete BEFORE DELETE ON anchor_entries
      BEGIN SELECT RAISE(ABORT, 'anchor entries are append-only'); END;
    CREATE TRIGGER IF NOT EXISTS anchor_batches_no_delete BEFORE DELETE ON anchor_batches
      BEGIN SELECT RAISE(ABORT, 'anchor batches are kept'); END;
    CREATE TRIGGER IF NOT EXISTS anchor_batches_fixed BEFORE UPDATE ON anchor_batches
      WHEN NEW.from_seq IS NOT OLD.from_seq OR NEW.to_seq IS NOT OLD.to_seq OR NEW.root IS NOT OLD.root
        OR NEW.head IS NOT OLD.head OR NEW.chain_id IS NOT OLD.chain_id OR NEW.contract IS NOT OLD.contract
        OR OLD.status IN ('confirmed','failed')
      BEGIN SELECT RAISE(ABORT, 'anchor batch is final'); END;`);
  return db;
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

export type SourceRecord = { kind: AnchorKind; ref: string; at: number; payload: Payload };

/** Appends records not yet anchored, in time order. Returns how many were added. */
export function appendRecords(db: DatabaseSync, records: SourceRecord[], now = Date.now()): number {
  return inTransaction(db, () => {
    const known = db.prepare('SELECT 1 FROM anchor_entries WHERE kind=? AND ref=?');
    const fresh = records.filter(r => !known.get(r.kind, r.ref))
      .sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind) || a.ref.localeCompare(b.ref));
    let head = String((db.prepare('SELECT head FROM anchor_entries ORDER BY seq DESC LIMIT 1').get() as Row | undefined)?.head ?? GENESIS);
    const insert = db.prepare('INSERT INTO anchor_entries (kind, ref, payload, salt, leaf, head, created_at) VALUES (?,?,?,?,?,?,?)');
    for (const r of fresh) {
      const salt = randomBytes(16).toString('hex');
      const leaf = leafHash(r.kind, r.ref, r.payload, salt);
      head = chainHead(head, leaf);
      insert.run(r.kind, r.ref, JSON.stringify(r.payload), salt, leaf, head, now);
    }
    return fresh.length;
  });
}

/** Reads the live ledger without writing to it and lists every record that should be anchored. */
export function liveRecords(ledgerPath: string, connectionsPath: string): SourceRecord[] {
  if (!existsSync(ledgerPath)) return [];
  const fundOf = new Map<string, string>();
  // Missing file: no fund is connected yet. Unreadable (permissions): stop, instead of silently skipping owner decisions.
  let text: string | null = null;
  try { text = readFileSync(connectionsPath, 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`cannot read the live connections file (${(error as NodeJS.ErrnoException).code})`); }
  if (text !== null) {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) for (const c of parsed as Row[]) if (typeof c.id === 'string' && typeof c.fundId === 'string') fundOf.set(c.id, c.fundId);
  }
  const db = new DatabaseSync(ledgerPath, { readOnly: true });
  try {
    const iso = (ms: unknown) => new Date(Number(ms)).toISOString();
    const columns = new Set((db.prepare('PRAGMA table_info(live_events)').all() as Row[]).map(c => String(c.name)));
    const out: SourceRecord[] = [];
    // Matched automatically. Fields equal the public receipt, so anyone can recompute the leaf.
    for (const r of db.prepare("SELECT receipt_id, fund_id, received_amount, confirmed_at FROM live_orders WHERE status='confirmed' AND receipt_id IS NOT NULL AND confirmed_at IS NOT NULL").all() as Row[])
      out.push({ kind: 'receipt', ref: String(r.receipt_id), at: Number(r.confirmed_at),
        payload: { fundId: String(r.fund_id), amountVnd: String(r.received_amount), confirmedAt: iso(r.confirmed_at), source: 'sepay-live' } });
    if (columns.has('resolution')) {
      for (const r of db.prepare('SELECT connection_id, event_id, amount, resolution, resolved_at, resolution_note, receipt_id FROM live_events WHERE resolution IS NOT NULL AND resolved_at IS NOT NULL').all() as Row[]) {
        const fundId = fundOf.get(String(r.connection_id));
        if (!fundId) continue;
        if (r.resolution === 'accepted' && r.receipt_id != null)
          out.push({ kind: 'receipt', ref: String(r.receipt_id), at: Number(r.resolved_at),
            payload: { fundId, amountVnd: String(r.amount), confirmedAt: iso(r.resolved_at), source: 'owner-reconciled' } });
        // Every owner decision, accepted or not. The reference is a hash: bank transaction ids never leave the server.
        out.push({ kind: 'decision', ref: 'D' + sha(`${r.connection_id}:${r.event_id}`).toString('hex').slice(0, 32), at: Number(r.resolved_at),
          payload: { fundId, decision: String(r.resolution), amountVnd: r.amount == null ? '' : String(r.amount), resolvedAt: iso(r.resolved_at),
            noteSha256: sha(String(r.resolution_note ?? '')).toString('hex') } });
      }
    }
    return out;
  } finally { db.close(); }
}

// ---- Batches. Chain I/O happens in the job; these functions only keep the bookkeeping.

export type Batch = { id: number; fromSeq: number; toSeq: number; root: string; head: string; chainId: number; contract: string;
  status: 'prepared' | 'sent' | 'confirmed' | 'failed'; txHash: string | null; blockNumber: number | null; anchoredAt: number | null };
const toBatch = (r: Row): Batch => ({ id: Number(r.id), fromSeq: Number(r.from_seq), toSeq: Number(r.to_seq), root: String(r.root), head: String(r.head),
  chainId: Number(r.chain_id), contract: String(r.contract), status: r.status as Batch['status'], txHash: r.tx_hash == null ? null : String(r.tx_hash),
  blockNumber: r.block_number == null ? null : Number(r.block_number), anchoredAt: r.anchored_at == null ? null : Number(r.anchored_at) });

/** The batch to work on: an unfinished one first, otherwise a new one over the next unanchored entries. */
export function nextBatch(db: DatabaseSync, target: { chainId: number; contract: string }, now = Date.now()): Batch | null {
  return inTransaction(db, () => {
    const open = db.prepare("SELECT * FROM anchor_batches WHERE status IN ('prepared','sent') ORDER BY from_seq LIMIT 1").get() as Row | undefined;
    if (open) {
      if (Number(open.chain_id) !== target.chainId || String(open.contract) !== target.contract) throw new Error('an unfinished batch belongs to another chain or contract');
      return toBatch(open);
    }
    const done = Number((db.prepare("SELECT MAX(to_seq) n FROM anchor_batches WHERE status='confirmed' AND chain_id=? AND contract=?").get(target.chainId, target.contract) as Row).n ?? 0);
    const entries = db.prepare('SELECT seq, leaf, head FROM anchor_entries WHERE seq > ? ORDER BY seq LIMIT ?').all(done, MAX_BATCH) as Row[];
    if (!entries.length) return null;
    const fromSeq = Number(entries[0].seq), toSeq = Number(entries[entries.length - 1].seq);
    if (toSeq - fromSeq + 1 !== entries.length) throw new Error('anchor entries have a gap');
    const root = merkleRoot(entries.map(e => String(e.leaf))), head = String(entries[entries.length - 1].head);
    const id = Number(db.prepare("INSERT INTO anchor_batches (from_seq, to_seq, root, head, chain_id, contract, status, created_at) VALUES (?,?,?,?,?,?,'prepared',?)")
      .run(fromSeq, toSeq, root, head, target.chainId, target.contract, now).lastInsertRowid);
    return toBatch(db.prepare('SELECT * FROM anchor_batches WHERE id=?').get(id) as Row);
  });
}
export function markSent(db: DatabaseSync, id: number, txHash: string) {
  db.prepare("UPDATE anchor_batches SET status='sent', tx_hash=?, error=NULL WHERE id=? AND status IN ('prepared','sent')").run(txHash, id);
}
export function markConfirmed(db: DatabaseSync, id: number, txHash: string, blockNumber: number, anchoredAt: number) {
  db.prepare("UPDATE anchor_batches SET status='confirmed', tx_hash=?, block_number=?, anchored_at=?, error=NULL WHERE id=? AND status IN ('prepared','sent')")
    .run(txHash, blockNumber, anchoredAt, id);
}
export function markFailed(db: DatabaseSync, id: number, error: string) {
  db.prepare("UPDATE anchor_batches SET status='failed', error=? WHERE id=? AND status IN ('prepared','sent')").run(error.slice(0, 500), id);
}

// ---- Public read for a receipt (website and API). Never throws: anchoring must not break the receipt.

export type ReceiptAnchor =
  | { status: 'pending' }
  | { status: 'anchored'; anchoredAt: string; chainId: number; contract: string; txHash: string; blockNumber: number; explorerUrl: string | null;
      seq: number; fromSeq: number; toSeq: number; salt: string; leaf: string; root: string; proof: ProofStep[] };

const EXPLORERS: Record<number, string> = { 11155111: 'https://sepolia.etherscan.io', 84532: 'https://sepolia.basescan.org' };

export function receiptAnchor(receiptId: string, env: Record<string, string | undefined> = process.env): ReceiptAnchor | null {
  const path = env.ANCHOR_DB_PATH;
  if (!path || !existsSync(path)) return null;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const entry = db.prepare("SELECT seq, salt, leaf FROM anchor_entries WHERE kind='receipt' AND ref=?").get(receiptId) as Row | undefined;
    if (!entry) return { status: 'pending' };
    const seq = Number(entry.seq);
    const batch = db.prepare("SELECT * FROM anchor_batches WHERE status='confirmed' AND from_seq<=? AND to_seq>=? ORDER BY id DESC LIMIT 1").get(seq, seq) as Row | undefined;
    if (!batch) return { status: 'pending' };
    const b = toBatch(batch);
    const leaves = (db.prepare('SELECT leaf FROM anchor_entries WHERE seq BETWEEN ? AND ? ORDER BY seq').all(b.fromSeq, b.toSeq) as Row[]).map(r => String(r.leaf));
    const base = (env.ANCHOR_EXPLORER_URL || EXPLORERS[b.chainId] || '').replace(/\/+$/, '');
    return { status: 'anchored', anchoredAt: new Date(b.anchoredAt ?? 0).toISOString(), chainId: b.chainId, contract: b.contract, txHash: b.txHash!,
      blockNumber: b.blockNumber ?? 0, explorerUrl: /^https:\/\/[a-z0-9.-]+$/i.test(base) ? `${base}/tx/${b.txHash}` : null,
      seq, fromSeq: b.fromSeq, toSeq: b.toSeq, salt: String(entry.salt), leaf: String(entry.leaf), root: b.root, proof: merkleProof(leaves, seq - b.fromSeq) };
  } catch { return null; }
  finally { db?.close(); }
}
