'use client';
import { useState } from 'react';

// Lets anyone check a downloaded voucher against the published SHA-256, in the browser only:
// the file never leaves the device.
export function HashCheck({ expected, label, statement = false }: { expected: string; label: string; statement?: boolean }) {
  const what = statement ? 'sao kê đã nhập' : 'file đã đăng';
  const [result, setResult] = useState<'' | 'match' | 'differ' | 'error'>('');
  async function check(file: File | undefined) {
    if (!file) return;
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
      setResult(hex === expected ? 'match' : 'differ');
    } catch { setResult('error'); }
  }
  return <div style={{ display: 'grid', gap: 6 }}>
    <label style={{ fontWeight: 400 }}>{statement ? 'Kiểm tra file sao kê gốc chủ quỹ gửi bạn' : 'Kiểm tra file bạn đã tải về'}
      <input type="file" accept={statement ? '.xlsx,.csv' : '.png,.jpg,.jpeg,.pdf'} aria-label={`Chọn file để kiểm tra: ${label}`} onChange={e => void check(e.target.files?.[0])} />
    </label>
    {result === 'match' && <p role="status" style={{ margin: 0, color: '#9be7c4' }}>✓ Khớp. File này đúng là {what}, không bị sửa.</p>}
    {result === 'differ' && <p role="status" style={{ margin: 0, color: '#ffb3c1' }}>✗ Không khớp. File này khác với {what} (có thể đã bị sửa, nén lại hoặc là file khác).</p>}
    {result === 'error' && <p role="status" style={{ margin: 0 }}>Trình duyệt này không kiểm tra được. Hãy thử trình duyệt khác.</p>}
    <small>Kiểm tra ngay trên máy của bạn, file không được gửi đi đâu.</small>
  </div>;
}
