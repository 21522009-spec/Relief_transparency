import type { Proposal } from './dashboard';

export const SCALAR_FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const BASE_FIELD = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;
type Pair = readonly [bigint, bigint];
export type ProofBundle = {
  proof: { a: Pair; b: readonly [Pair, Pair]; c: Pair };
  signals: readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint];
};

function integer(value: unknown, bound: bigint): bigint {
  // Never accept JS numbers: JSON parsing could already have rounded them.
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(value)) throw new Error('Proof phải dùng chuỗi số nguyên thập phân.');
  const parsed = BigInt(value);
  if (parsed >= bound) throw new Error('Giá trị proof nằm ngoài field.');
  return parsed;
}
function array(value: unknown, length: number): unknown[] {
  if (!Array.isArray(value) || value.length !== length) throw new Error('Sai cấu trúc proof hoặc public signals.');
  return value;
}
function pair(value: unknown): Pair {
  const entries = array(value, 2);
  return [integer(entries[0], BASE_FIELD), integer(entries[1], BASE_FIELD)];
}
function json(text: string): unknown {
  if (text.length > 16_384) throw new Error('File proof quá lớn.');
  return JSON.parse(text) as unknown;
}

/** Parse snarkjs proof.json + public.json locally. This is NOT proof verification. */
export function parseProofBundle(proofText: string, signalsText: string): ProofBundle {
  const raw = json(proofText);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Proof không hợp lệ.');
  const p = raw as Record<string, unknown>;
  if (p.protocol !== 'groth16' || p.curve !== 'bn128') throw new Error('Chỉ hỗ trợ Groth16 bn128.');
  const a = array(p.pi_a, 3), b = array(p.pi_b, 3), c = array(p.pi_c, 3);
  const bz = pair(b[2]);
  if (a[2] !== '1' || c[2] !== '1' || bz[0] !== 1n || bz[1] !== 0n) throw new Error('Sai tọa độ projective snarkjs.');
  const s = array(json(signalsText), 7).map(v => integer(v, SCALAR_FIELD));
  return {
    // Adapter, not this frontend, swaps Fq2 coefficients for the EVM verifier.
    proof: { a: pair(a.slice(0, 2)), b: [pair(b[0]), pair(b[1])], c: pair(c.slice(0, 2)) },
    signals: [s[0], s[1], s[2], s[3], s[4], s[5], s[6]],
  };
}

export function requireMatchingProposal(bundle: ProofBundle, proposal: Pick<Proposal,
  'beneficiaryRoot' | 'campaignId' | 'id' | 'payoutAddress' | 'amount' | 'allocationId'>): void {
  const expected = [proposal.beneficiaryRoot, proposal.campaignId, proposal.id,
    BigInt(proposal.payoutAddress), proposal.amount, proposal.allocationId];
  expected.forEach((v, i) => {
    if (bundle.signals[i] !== v) throw new Error(`Public signal ${i} không khớp proposal.`);
  });
  // Nullifier spent status, quorum, expiry and cryptographic validity are checked on-chain.
}
