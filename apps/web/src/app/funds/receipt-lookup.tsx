'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import styles from './history.module.css';
export function ReceiptLookup() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    const code = value.replace(/\s+/g, '').toUpperCase();
    if (!/^PG[0-9A-F]{16}$/.test(code)) { setError('Mã phiếu gồm chữ PG và 16 ký tự, ví dụ PG1A2B3C4D5E6F7A8B.'); return; }
    setError(''); router.push(`/receipts/${code}`);
  }
  return <form className={styles.lookup} onSubmit={submit} aria-label="Tra cứu phiếu ghi nhận">
    <input value={value} onChange={e => setValue(e.target.value)} placeholder="Nhập mã phiếu, ví dụ PG1A2B…" aria-label="Mã phiếu" autoComplete="off" inputMode="text" maxLength={24} />
    <button type="submit" className={styles.action}>Tra cứu</button>
    {error && <p role="alert" style={{ width: '100%', margin: 0, color: '#ffb3c1' }}>{error}</p>}
  </form>;
}
