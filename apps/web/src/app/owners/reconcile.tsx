'use client';
import { useEffect, useState, type FormEvent } from 'react';
import styles from './portal.module.css';

type Item = { key: string; fundId: string; fundName: string; eventId: string; outcome: string; reason: string; amountVnd: string | null; direction: string | null;
  receivedAt: string | null; transferCode: string | null; orderCreatedAt: string | null; resolution: string | null; resolvedAt: string | null; note: string | null;
  receiptId: string | null; canAccept: boolean; canReject: boolean };
type Data = { funds: { id: string; name: string }[]; items: Item[]; outgoing: Item[] };
const money = (v: string | null) => v == null ? 'Không rõ số tiền' : new Intl.NumberFormat('vi-VN').format(Number(v)) + ' ₫';
const time = (v: string | null) => v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';

function Decide({ item, decision, onDone, onCancel }: { item: Item; decision: 'accept' | 'reject'; onDone: (message: string) => void; onCancel: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/owners/reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: item.key, decision, note }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      onDone(decision === 'accept' ? `Đã ghi nhận ${money(item.amountVnd)} vào quỹ. Mã phiếu ${result.receiptId}.` : 'Đã đánh dấu khoản này không thuộc quỹ.');
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'Chưa lưu được. Kiểm tra kết nối rồi thử lại.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} style={{ marginTop: 12 }}>
    <p style={{ margin: 0, fontWeight: 700 }}>{decision === 'accept'
      ? `Ghi nhận ${money(item.amountVnd)} vào tổng công khai của “${item.fundName}”? Không thể hoàn tác.`
      : 'Đánh dấu khoản này không thuộc quỹ? Không thể hoàn tác. Khoản này sẽ không được cộng.'}</p>
    <label>Ghi chú đối soát (bắt buộc)
      <textarea value={note} onChange={e => setNote(e.target.value)} required minLength={5} maxLength={300} rows={3}
        placeholder={decision === 'accept' ? 'Ví dụ: khớp sao kê BIDV lúc 9:05, người gửi đã báo qua điện thoại' : 'Ví dụ: tiền cá nhân, không phải ủng hộ'} />
    </label>
    <small>Ghi chú chỉ bạn thấy, không hiện trên trang công khai. Không ghi số tài khoản hay thông tin riêng của người gửi.</small>
    {error && <p role="alert" style={{ color: '#ffb3c1' }}>{error}</p>}
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      <button disabled={busy || note.trim().length < 5}>{busy ? 'Đang lưu…' : 'Xác nhận'}</button>
      <button type="button" className={styles.secondary} style={{ marginTop: 0 }} onClick={onCancel} disabled={busy}>Hủy</button>
    </div>
  </form>;
}

export function Reconciliation({ onCount }: { onCount?: (n: number) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<{ key: string; decision: 'accept' | 'reject' } | null>(null);
  async function load() {
    try {
      const response = await fetch('/api/owners/reconciliation', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData(result); setError('');
      onCount?.(result.items.filter((i: Item) => !i.resolution).length);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'Chưa tải được danh sách đối soát.'); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);
  if (error) return <section className={styles.card} id="doi-soat"><h2>Khoản chờ đối soát</h2><p role="alert">{error}</p><button onClick={() => void load()}>Thử lại</button></section>;
  if (!data) return <section className={styles.card} id="doi-soat"><h2>Khoản chờ đối soát</h2><p role="status">Đang tải…</p></section>;
  const pending = data.items.filter(i => !i.resolution), done = data.items.filter(i => i.resolution);
  return <>
    <section className={styles.card} id="doi-soat"><h2>Khoản chờ đối soát ({pending.length})</h2>
      {!data.funds.length ? <p>Chưa có quỹ nào của bạn được kết nối nhận tiền thật, nên chưa có khoản nào cần đối soát.</p> : <>
      <p>Đây là tiền đã vào tài khoản quỹ nhưng không khớp tự động với một mã ủng hộ. Mở ứng dụng ngân hàng, đối chiếu số tiền và thời gian, rồi chọn cách xử lý. Khoản chưa xử lý <strong>không được cộng</strong> vào tổng công khai.</p>
      {message && <p role="status" style={{ background: '#1d3a30', padding: 12, borderRadius: 10 }}>{message}</p>}
      {pending.length === 0 && <p>Không có khoản nào đang chờ. Mọi tiền đến đã được xử lý.</p>}
      {pending.map(item => <article className={styles.fund} key={item.key}>
        <h3 style={{ fontSize: 26, margin: '0 0 6px' }}>{money(item.amountVnd)}</h3>
        <p style={{ margin: 0 }}><strong>{item.fundName}</strong> · tiền đến lúc {time(item.receivedAt)}</p>
        <p style={{ margin: '6px 0' }}>Lý do chưa khớp: {item.reason}.</p>
        {item.transferCode && <p style={{ margin: 0 }}><small>Mã ủng hộ liên quan: {item.transferCode} (tạo lúc {time(item.orderCreatedAt)})</small></p>}
        <p style={{ margin: 0 }}><small>Mã giao dịch SePay: {item.eventId}</small></p>
        {!item.canAccept && item.canReject && <p><small>Khoản này được ghi trước bản cập nhật nên thiếu số tiền. Hãy đối chiếu trên SePay; chỉ có thể đánh dấu không thuộc quỹ ở đây.</small></p>}
        {open?.key === item.key
          ? <Decide item={item} decision={open.decision} onCancel={() => setOpen(null)} onDone={m => { setOpen(null); setMessage(m); void load(); }} />
          : <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              {item.canAccept && <button onClick={() => { setOpen({ key: item.key, decision: 'accept' }); setMessage(''); }}>Ghi nhận cho quỹ</button>}
              {item.canReject && <button className={styles.secondary} style={{ marginTop: 0 }} onClick={() => { setOpen({ key: item.key, decision: 'reject' }); setMessage(''); }}>Không thuộc quỹ</button>}
            </div>}
      </article>)}
      {done.length > 0 && <details style={{ marginTop: 16 }}><summary style={{ cursor: 'pointer', minHeight: 44 }}>Đã xử lý ({done.length})</summary>
        {done.map(item => <article className={styles.fund} key={item.key}>
          <p style={{ margin: 0 }}><strong>{money(item.amountVnd)}</strong> · {item.fundName} · {item.resolution === 'accepted' ? 'Đã ghi nhận' : 'Không thuộc quỹ'} lúc {time(item.resolvedAt)}</p>
          <p style={{ margin: '4px 0' }}><small>Ghi chú: {item.note}</small></p>
          {item.receiptId && <a href={`/receipts/${item.receiptId}`} style={{ color: '#c7b8ff' }}>Phiếu {item.receiptId}</a>}
        </article>)}
      </details>}
      </>}
    </section>
    <section className={styles.card} id="tien-ra"><h2>Tiền ra khỏi tài khoản ({data.outgoing.length})</h2>
      <p>Ngân hàng báo các khoản tiền ra dưới đây. Trang công khai của quỹ vẫn ghi “Chưa đủ dữ liệu đối soát chi”. Khi chức năng giải ngân được mở, bạn phân loại từng khoản ở mục Giải ngân bên dưới.</p>
      {data.outgoing.length === 0 ? <p>Chưa có khoản tiền ra nào được báo.</p> : data.outgoing.map(item => <article className={styles.fund} key={item.key}>
        <p style={{ margin: 0 }}><strong>{money(item.amountVnd)}</strong> · {item.fundName} · {time(item.receivedAt)}</p>
      </article>)}
    </section>
  </>;
}
