import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASE_FIELD, SCALAR_FIELD, parseProofBundle, requireMatchingProposal } from './zkp-proof';

const root = new URL('../../../../packages/circuits/test-vectors/', import.meta.url);
const proofText = readFileSync(new URL('proof.synthetic.json', root), 'utf8');
const signalsText = readFileSync(new URL('public.synthetic.json', root), 'utf8');

test('parses real synthetic vector with native snarkjs coefficient order', () => {
  const bundle = parseProofBundle(proofText, signalsText);
  const raw = JSON.parse(proofText);
  assert.equal(bundle.proof.b[0][0], BigInt(raw.pi_b[0][0]));
  const s = bundle.signals;
  const proposal = { beneficiaryRoot:s[0], campaignId:s[1], id:s[2], payoutAddress:`0x${s[3].toString(16).padStart(40,'0')}` as const, amount:s[4], allocationId:s[5] };
  requireMatchingProposal(bundle, proposal);
  for (let i=0; i<6; i++) {
    const changed = [...s]; changed[i] += 1n;
    assert.throws(() => requireMatchingProposal({ ...bundle, signals: changed as unknown as typeof s }, proposal), /không khớp/);
  }
});
test('rejects malformed, rounded, out-of-field and oversized files', () => {
  const signals = JSON.parse(signalsText);
  for (const value of [1, '-1', '01', '1e3', SCALAR_FIELD.toString()]) {
    assert.throws(() => parseProofBundle(proofText, JSON.stringify([value, ...signals.slice(1)])));
  }
  assert.throws(() => parseProofBundle(proofText, JSON.stringify(signals.slice(1))));
  const raw = JSON.parse(proofText); raw.pi_a[0] = BASE_FIELD.toString();
  assert.throws(() => parseProofBundle(JSON.stringify(raw), signalsText));
  raw.pi_a[0] = '0'; raw.pi_b[2] = ['0', '1'];
  assert.throws(() => parseProofBundle(JSON.stringify(raw), signalsText));
  assert.throws(() => parseProofBundle(' '.repeat(16_385), signalsText));
});
