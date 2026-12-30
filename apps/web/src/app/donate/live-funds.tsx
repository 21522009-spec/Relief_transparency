'use client';
import Image from 'next/image';
import { useEffect, useState, type FormEvent } from 'react';
import styles from '../owners/portal.module.css';
type Fund = { id: string; name: string; bank: string; holder: string; lastFour: string };
type Order = { id: string; fundId: string; receiptId: string | null; fundName: string; bank: string; va: string; holder: string; amountVnd: string; transferContent: string; status: string; expiresAt: string; qrUrl: string | null };
const money = (amount: string) => new Intl.NumberFormat('vi-VN').format(Number(amount)) + ' ₫';
export default function LiveFunds() {
  const [funds, setFunds] = useState<Fund[]>([]);
  const [fundId, setFundId] = useState('');
  const [amount, setAmount] = useState('10000');
  const [order, setOrder] = useState<Order | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const saved = new URLSearchParams(window.location.search).get('liveToken');
    if (saved && /^[a-f0-9]{64}$/.test(saved)) setToken(saved);
    void fetch('/api/live/funds', { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Không tải được danh sách quỹ nhận tiền thật.');
      const list: Fund[] = (await response.json()).funds;
      setFunds(list);
      const selectedId = new URLSearchParams(window.location.search).get('fund');
      if (selectedId && list.some(f => f.id === selectedId)) setFundId(selectedId);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!token || busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (document.hidden) { timer = setTimeout(poll, 10000); return; }
        const response = await fetch(`/api/live/orders/${token}`, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Chưa tra cứu được yêu cầu. Nếu đã chuyển khoản, không chuyển lại.');
        const value = await response.json();
        if (controller.signal.aborted) return;
        setOrder(value); setError('');
        if (value.status === 'pending') timer = setTimeout(poll, 6000);
      } catch (e) {
        if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : 'Không thể cập nhật.'); timer = setTimeout(poll, 15000); }
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [token, busy]);
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setQrFailed(false);
    const key = token || Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2, '0')).join('');
    // Persist before POST; retry uses the same key if the network loses its response.
    window.history.replaceState({}, '', `/donate?mode=live&liveToken=${key}`);
    setToken(key);
    try {
      const response = await fetch('/api/live/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fundId, amountVnd: amount, acceptRealMoney: accepted, lookupToken: key }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setOrder(result); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể tạo yêu cầu.'); }
    finally { setBusy(false); }
  }
  const selected = funds.find(f => f.id === fundId);
  return <main className={styles.page}>
    <p className={styles.eyebrow}>QUYÊN GÓP · VND THẬT</p><h1>Chọn quỹ để ủng hộ</h1>
    <aside className={styles.notice}>Tiền chuyển trực tiếp đến tài khoản ngân hàng của chủ quỹ. Website không giữ tiền. Multi-sig blockchain không kiểm soát việc rút tiền từ ngân hàng.</aside>
    <p role="status">{error}</p>
    {!order && <section className={styles.card}><h2>Quỹ đã mở nhận tiền</h2>
      {funds.length === 0 ? <p>Chưa có quỹ hoàn tất kết nối báo có. Quỹ nháp chưa thể nhận tiền.</p> : <form onSubmit={create}>
        <label>Chọn quỹ<select value={fundId} onChange={e => setFundId(e.target.value)} required disabled={busy || !!token}>
          <option value="">Chọn quỹ và người nhận</option>{funds.map(f => <option value={f.id} key={f.id}>{f.name} · {f.holder} · {f.bank} ••••{f.lastFour} · {f.id.slice(0, 8)}</option>)}
        </select></label>
        {selected && <p>Mã quỹ: {selected.id}<br />Người nhận: {selected.holder}<br /><a href={`/funds/${selected.id}`} target="_blank" rel="noopener" style={{ color: '#c7b8ff' }}>Xem lịch sử thu công khai của quỹ</a></p>}
        <label>Số tiền (₫)<input type="number" min="1000" max="10000000" step="1" required value={amount} disabled={busy || !!token} onChange={e => setAmount(e.target.value)} /></label>
        <label><span><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} required /> Tôi hiểu đây là chuyển tiền thật, không phải mô phỏng.</span></label>
        <small>QR sẽ được hiển thị từ dịch vụ SePay; số tài khoản nhận, số tiền và nội dung được gửi đến dịch vụ tạo QR.</small>
        <button disabled={busy || !accepted || !fundId}>{busy ? 'Đang tạo…' : token ? 'Thử lại cùng yêu cầu' : 'Hiện mã QR chuyển khoản'}</button>
      </form>}
    </section>}
    {order && <section className={styles.card}>
      <h2>{order.status === 'confirmed' ? 'Đã nhận · SePay đã báo có' : order.status === 'expired' ? 'Yêu cầu đã hết hạn' : order.status === 'review' ? 'Cần kiểm tra giao dịch đến muộn' : 'Đang chờ chuyển khoản'}</h2>
      <h3>{order.fundName} · {money(order.amountVnd)}</h3><p>{order.bank} · {order.holder}<br />Tài khoản nhận (VA): <strong>{order.va}</strong></p>
      <p>Nội dung: <strong>{order.transferContent}</strong></p>
      {order.qrUrl && !qrFailed && <Image unoptimized src={order.qrUrl} width={280} height={360} alt="QR chuyển khoản thật cho quỹ đã chọn" onError={() => setQrFailed(true)} style={{ maxWidth: '100%', height: 'auto', background: 'white', borderRadius: 12 }} />}
      {qrFailed && <p>Không tải được ảnh QR. Không dùng mã khác hoặc chuyển lại nếu đã thanh toán.</p>}
      <p>Kiểm tra người nhận, số tiền và nội dung trong ứng dụng ngân hàng trước khi xác nhận. Nếu ứng dụng đã báo thành công mà website còn chờ, <strong>không chuyển lại</strong>.</p>
      <p>Hạn QR: {new Date(order.expiresAt).toLocaleString('vi-VN')}. Giữ liên kết trang này để tra cứu; không chia sẻ mã tra cứu riêng tư.</p>
      {!order.qrUrl && order.status === 'pending' && <p>Quỹ tạm ngưng nhận tiền. Không chuyển vào QR đã lưu.</p>}
      {order.receiptId && <p><a href={`/receipts/${order.receiptId}`} style={{ color: '#c7b8ff' }}>Xem phiếu ghi nhận {order.receiptId}</a> · <a href={`/funds/${order.fundId}`} style={{ color: '#c7b8ff' }}>Lịch sử thu của quỹ</a><br /><small>Mã phiếu có thể chia sẻ công khai. Mã tra cứu trên địa chỉ trang này thì không.</small></p>}
    </section>}
  </main>;
}
