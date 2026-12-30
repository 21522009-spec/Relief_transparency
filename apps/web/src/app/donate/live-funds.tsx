'use client';
import Image from 'next/image';
import { useEffect, useState, type FormEvent } from 'react';
import styles from '../owners/portal.module.css';
import s from './live.module.css';

type Fund = { id: string; name: string; bank: string; holder: string; lastFour: string };
type Order = { id: string; fundId: string; receiptId: string | null; fundName: string; bank: string; va: string; holder: string;
  amountMode: 'fixed' | 'open'; amountVnd: string | null; receivedAmountVnd: string | null; transferContent: string; status: string;
  expiresAt: string; qrUrl: string | null; qrDownloadUrl: string | null };
const money = (amount: string) => new Intl.NumberFormat('vi-VN').format(Number(amount)) + ' ₫';
const time = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
const STEPS = ['Chọn quỹ', 'Xác nhận', 'Chuyển khoản', 'Hoàn tất'];

function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return <div className={s.field}><span>{label}</span><strong>{value}</strong>
    <button type="button" className={s.copy} onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => setDone(false))}>
      {done ? 'Đã chép' : 'Chép'}</button></div>;
}

// Keep the current page (/donate or /funds/<id>) and only change our own query keys.
function setQuery(update: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(update)) { if (value) params.set(key, value); else params.delete(key); }
  const query = params.toString();
  window.history.replaceState({}, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
}

/** fundId locks the fund (fund detail page); embedded renders a section instead of a full page. */
export default function LiveFunds({ fundId: lockedFund, embedded = false }: { fundId?: string; embedded?: boolean } = {}) {
  const [funds, setFunds] = useState<Fund[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [fundId, setFundId] = useState(lockedFund ?? '');
  const [order, setOrder] = useState<Order | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(window.location.search);
    const saved = params.get('liveToken');
    if (saved && /^[a-f0-9]{64}$/.test(saved)) setToken(saved);
    setLoadError('');
    void fetch('/api/live/funds', { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const list: Fund[] = (await response.json()).funds;
      setFunds(list);
      const selectedId = lockedFund ?? params.get('fund');
      if (selectedId && list.some(f => f.id === selectedId)) setFundId(selectedId);
    }).catch(() => { if (!controller.signal.aborted) setLoadError('Chưa tải được danh sách quỹ. Kiểm tra kết nối mạng rồi thử lại.'); });
    return () => controller.abort();
  }, [reload, lockedFund]);

  useEffect(() => {
    if (!token || busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (document.hidden) { timer = setTimeout(poll, 10000); return; }
        const response = await fetch(`/api/live/orders/${token}`, { cache: 'no-store', signal: controller.signal });
        if (response.status === 404) { setError('Yêu cầu chưa được tạo xong do mất kết nối. Bấm “Thử lại” để tiếp tục, hệ thống không tạo khoản trùng.'); return; }
        if (!response.ok) throw new Error();
        const value: Order = await response.json();
        if (controller.signal.aborted) return;
        setOrder(value); setError('');
        if (value.status === 'pending') timer = setTimeout(poll, 5000);
      } catch {
        if (!controller.signal.aborted) {
          setError('Mất kết nối, trang sẽ tự thử lại. Nếu bạn đã chuyển khoản, đừng chuyển lại.');
          timer = setTimeout(poll, 15000);
        }
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [token, busy]);

  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setQrFailed(false);
    const key = token || Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2, '0')).join('');
    // Persist before POST; retry uses the same key if the network loses its response.
    setQuery(embedded ? { liveToken: key } : { fund: fundId, liveToken: key });
    setToken(key);
    try {
      const response = await fetch('/api/live/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fundId, acceptRealMoney: accepted, lookupToken: key }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setOrder(result); setError('');
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'Chưa tạo được mã QR. Bấm nút lần nữa để thử lại.'); }
    finally { setBusy(false); }
  }
  function choose(id: string) {
    if (lockedFund && id !== lockedFund) return;
    setFundId(id); setAccepted(false); setError('');
    setQuery(embedded ? { liveToken: null } : { fund: id || null, liveToken: null });
  }
  function startOver() {
    const id = order?.fundId || fundId;
    setOrder(null); setToken(''); setAccepted(false); setQrFailed(false); setError('');
    choose(id);
  }

  const selected = funds?.find(f => f.id === fundId);
  const step = order ? (order.status === 'pending' ? 2 : 3) : token ? 2 : selected ? 1 : 0;

  const Wrapper = embedded ? 'section' : 'main';
  return <Wrapper className={embedded ? undefined : styles.page} id={embedded ? 'ung-ho' : undefined} aria-label={embedded ? 'Ủng hộ quỹ' : undefined}>
    {!embedded && <><p className={styles.eyebrow}>ỦNG HỘ · CHUYỂN KHOẢN THẬT</p><h1>Ủng hộ bằng ứng dụng ngân hàng</h1>
    <p>Không cần ví điện tử hay tài khoản. Tiền chuyển thẳng vào tài khoản ngân hàng của quỹ, website không giữ tiền.</p></>}
    {embedded && lockedFund && funds && !selected && !token && <section className={styles.card}><h2>Quỹ đang tạm ngưng nhận ủng hộ</h2>
      <p>Bạn vẫn có thể xem các khoản quỹ đã nhận bên dưới. Đừng chuyển vào mã QR cũ đã lưu.</p></section>}
    {embedded && loadError && !token && <section className={styles.card}><p className={s.error}>{loadError}</p><button type="button" className={s.secondary} onClick={() => setReload(n => n + 1)}>Thử lại</button></section>}
    <ol className={s.steps} aria-label="Các bước">{STEPS.map((label, i) => <li key={label} aria-current={i === step ? 'step' : undefined}>{i + 1}. {label}</li>)}</ol>
    {error && <p className={s.error} role="alert">{error}</p>}

    {!embedded && !order && !token && !selected && <section className={styles.card}><h2>Chọn quỹ bạn muốn ủng hộ</h2>
      {loadError ? <><p className={s.error}>{loadError}</p><button type="button" className={s.secondary} onClick={() => setReload(n => n + 1)}>Thử lại</button></>
        : funds === null ? <p role="status">Đang tải danh sách quỹ…</p>
        : funds.length === 0 ? <p>Hiện chưa có quỹ nào mở nhận tiền thật. Bạn có thể quay lại sau hoặc thử chế độ mô phỏng.</p>
        : <div className={s.funds}>{funds.map(f => <article className={s.fundCard} key={f.id}>
            <h3>{f.name}</h3>
            <p>Người nhận: <strong>{f.holder}</strong></p>
            <p>{f.bank} · tài khoản đuôi {f.lastFour}</p>
            <button type="button" className={s.primary} onClick={() => choose(f.id)}>Ủng hộ quỹ này</button>
            <a className={s.link} href={`/funds/${f.id}`}>Xem quỹ đã nhận bao nhiêu</a>
          </article>)}</div>}
    </section>}

    {!order && !token && selected && <section className={styles.card}><h2>{selected.name}</h2>
      <p>Người nhận: <strong>{selected.holder}</strong> · {selected.bank} · tài khoản đuôi {selected.lastFour}</p>
      <form onSubmit={create}>
        <p className={s.warning}><strong>Đây là chuyển khoản tiền thật.</strong> Bạn sẽ tự nhập số tiền muốn ủng hộ trong ứng dụng ngân hàng. Website không tự trừ tiền của bạn.</p>
        <label className={s.check}><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} required />
          <span>Tôi hiểu đây là chuyển tiền thật, không phải mô phỏng.</span></label>
        <div className={s.row}>
          <button className={s.primary} disabled={busy || !accepted}>{busy ? 'Đang tạo mã…' : 'Hiện mã QR để chuyển khoản'}</button>
          {!lockedFund && <button type="button" className={s.secondary} onClick={() => choose('')} disabled={busy}>Chọn quỹ khác</button>}
        </div>
      </form>
    </section>}

    {!order && token && <section className={styles.card}><h2>Đang mở yêu cầu ủng hộ…</h2>
      <p>Nếu trang chờ lâu, bấm nút bên dưới. Hệ thống dùng lại đúng yêu cầu cũ, không tạo khoản mới.</p>
      {selected ? <form onSubmit={create}><button className={s.primary} disabled={busy}>Thử lại</button></form>
        : funds && <button type="button" className={s.secondary} onClick={startOver}>Chọn quỹ để bắt đầu lại</button>}
    </section>}

    {order && order.status === 'pending' && <section className={styles.card}>
      <p className={s.status} role="status"><span className={s.pulse} aria-hidden="true" />{order.qrUrl ? 'Đang chờ tiền về. Trang tự cập nhật.' : 'Quỹ đang tạm ngưng nhận tiền.'}</p>
      {!order.qrUrl ? <p>Quỹ này vừa tạm ngưng nhận tiền. <strong>Đừng chuyển vào mã QR đã lưu.</strong> Nếu bạn đã chuyển trước đó, khoản tiền vẫn được ghi lại để chủ quỹ kiểm tra.</p>
      : <div className={s.qrLayout}>
        <div>
          {!qrFailed && <Image unoptimized priority className={s.qr} src={order.qrUrl} width={320} height={400} alt={`Mã QR chuyển khoản cho ${order.fundName}`} onError={() => setQrFailed(true)} />}
          {qrFailed && <p className={s.error}>Không tải được ảnh QR. Bạn có thể chuyển khoản bằng cách nhập tay các thông tin bên cạnh.</p>}
          {order.qrDownloadUrl && !qrFailed && <div className={s.row}><a className={s.secondary} href={order.qrDownloadUrl} download>Tải ảnh QR về máy</a></div>}
        </div>
        <div>
          <h2 style={{ marginTop: 0 }}>{order.fundName}</h2>
          <ol className={s.howto}>
            <li>Mở ứng dụng ngân hàng, chọn <strong>Quét mã QR</strong>. Nếu đang dùng điện thoại này, bấm “Tải ảnh QR” rồi chọn ảnh từ thư viện.</li>
            <li>{order.amountMode === 'fixed' && order.amountVnd ? <>Số tiền đã có sẵn: <strong>{money(order.amountVnd)}</strong>.</> : <><strong>Nhập số tiền bạn muốn ủng hộ</strong> trong ứng dụng.</>}</li>
            <li>Kiểm tra tên người nhận là <strong>{order.holder}</strong> và <strong>giữ nguyên nội dung chuyển khoản</strong>.</li>
            <li>Xác nhận chuyển. Trang này sẽ tự báo khi quỹ nhận được tiền.</li>
          </ol>
          <details style={{ marginTop: 16 }}><summary style={{ cursor: 'pointer', fontSize: 16 }}>Chuyển khoản bằng cách nhập tay</summary>
            <CopyField label="Ngân hàng" value={order.bank} />
            <CopyField label="Số tài khoản nhận" value={order.va} />
            <CopyField label="Tên người nhận" value={order.holder} />
            <CopyField label="Nội dung chuyển khoản (bắt buộc, giữ nguyên)" value={order.transferContent} />
          </details>
        </div>
      </div>}
      <p className={s.warning} style={{ marginTop: 20 }}>Nếu ứng dụng đã báo chuyển thành công mà trang vẫn đang chờ, <strong>đừng chuyển lại</strong>. Hãy giữ trang này, tiền thường về sau vài phút. Mã QR dùng được đến {time(order.expiresAt)}.</p>
      <p><small>Không chia sẻ địa chỉ trang này: nó chứa mã tra cứu riêng của bạn.</small></p>
    </section>}

    {order && order.status === 'confirmed' && <section className={styles.card}><div className={s.success} role="status">
      <h2>Cảm ơn bạn! Quỹ đã nhận được tiền</h2>
      {order.receivedAmountVnd && <p className={s.amount}>{money(order.receivedAmountVnd)}</p>}
      <p>{order.fundName}</p>
      <div className={s.row} style={{ justifyContent: 'center' }}>
        {order.receiptId && <a className={s.primary} href={`/receipts/${order.receiptId}`}>Xem phiếu ghi nhận</a>}
        <a className={s.secondary} href={`/funds/${order.fundId}`}>Xem quỹ đã nhận bao nhiêu</a>
      </div>
      {order.receiptId && <p><small>Mã phiếu {order.receiptId} có thể chia sẻ công khai.</small></p>}
      <button type="button" className={s.secondary} onClick={startOver}>Ủng hộ thêm một lần nữa</button>
    </div></section>}

    {order && order.status === 'expired' && <section className={styles.card}><h2>Mã QR này đã hết hạn</h2>
      <p><strong>Nếu bạn đã chuyển tiền:</strong> đừng chuyển lại. Khoản tiền vẫn được ghi lại để chủ quỹ kiểm tra, chưa được cộng vào tổng công khai cho đến khi kiểm tra xong.</p>
      <p>Nếu bạn chưa chuyển, hãy tạo mã mới.</p>
      <button type="button" className={s.primary} onClick={startOver}>Tạo mã QR mới</button>
    </section>}

    {order && (order.status === 'review' || order.status === 'duplicate_payment') && <section className={styles.card}><h2>Đã nhận được tiền, đang chờ kiểm tra</h2>
      <p>Tiền đến sau khi mã QR hết hạn nên chủ quỹ cần kiểm tra trước khi ghi nhận. <strong>Bạn không cần chuyển lại.</strong> Khoản này chưa được cộng vào tổng công khai cho đến khi kiểm tra xong.</p>
      <a className={s.secondary} href={`/funds/${order.fundId}`}>Xem trang của quỹ</a>
    </section>}
  </Wrapper>;
}
