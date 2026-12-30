"use client";
import React, { useState, type FormEvent } from 'react';
import { parseProofBundle, requireMatchingProposal, type ProofBundle } from '@/lib/zkp-proof';
import type { Proposal } from '@/lib/dashboard';

export function ProofExecution({ proposal, disabled, onExecute }: {
  proposal: Proposal; disabled: boolean;
  onExecute: (id: bigint, bundle: ProofBundle) => Promise<void>;
}) {
  const [proof, setProof] = useState<File>();
  const [signals, setSignals] = useState<File>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || reading || !proof || !signals) return;
    setReading(true); setError('');
    try {
      if (proof.size > 16_384 || signals.size > 16_384) throw new Error('Mỗi file tối đa 16 KiB.');
      const [p, s] = await Promise.all([proof.text(), signals.text()]);
      const bundle = parseProofBundle(p, s);
      requireMatchingProposal(bundle, proposal);
      await onExecute(proposal.id, bundle);
    } catch (e) { setError(e instanceof Error ? e.message : 'Không đọc được proof.'); }
    finally { setReading(false); }
  }
  return <form onSubmit={event => void submit(event)}>
    <h4>Giải ngân với Groth16 proof</h4>
    <p>Chọn proof.json và public.json từ snarkjs. Không chọn private.json, witness hoặc secret. File được đọc tại máy; proof và public signals sẽ được gửi tới RPC và công khai khi giao dịch được ghi lên chain.</p>
    <label>Proof JSON<input type="file" accept=".json,application/json" disabled={reading || disabled}
      onChange={e => { setProof(e.target.files?.[0]); setError(''); }} /></label>
    <label>Public signals JSON<input type="file" accept=".json,application/json" disabled={reading || disabled}
      onChange={e => { setSignals(e.target.files?.[0]); setError(''); }} /></label>
    <button disabled={disabled || reading || !proof || !signals}>{reading ? 'Đang kiểm tra / chờ giao dịch…' : 'Kiểm tra và yêu cầu ví ký giải ngân'}</button>
    <p>Đọc file thành công không có nghĩa proof đúng. Contract kiểm tra proof, quorum và nullifier khi thực thi.</p>
    {error && <p role="alert" className="error">{error}</p>}
  </form>;
}
