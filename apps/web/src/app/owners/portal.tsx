'use client';
import { FormEvent, useEffect, useState } from 'react';
import styles from './portal.module.css';
import { Reconciliation } from './reconcile';
type Overview = { user: { name: string; username: string }; funds: { id: string; name: string; purpose: string; canReceive: boolean; bankVerified: boolean; bank?: string; lastFour?: string }[] };
export default function OwnerPortal() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<number | null>(null);
  async function load() {
    const response = await fetch('/api/owners/session', { cache: 'no-store' });
    if (response.ok) setOverview(await response.json());
    else { setOverview(null); if (response.status !== 401) setMessage((await response.json()).error); }
  }
  useEffect(() => { void load().catch(() => setMessage('Không thể kết nối máy chủ.')); }, []);
  async function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/owners/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      form.reset();
      if (action === 'register') { setRegister(false); setMessage('Đã đăng ký. Bạn có thể đăng nhập.'); }
      else { await load(); if (action === 'funds') setMessage('Đã lưu quỹ nháp. Chưa bật nhận tiền.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Không thể xử lý yêu cầu.'); }
    finally { setBusy(false); }
  }
  return <main className={styles.page}>
    <header><p className={styles.eyebrow}>QUẢN LÝ QUỸ</p><h1>Quản lý quỹ của bạn</h1><p>Tạo quỹ, kiểm tra tiền đến và xử lý các khoản chưa khớp.</p></header>
    <aside className={styles.notice}>Quỹ mới ở dạng nháp. Chỉ quỹ được xác minh kết nối báo có mới được mở nhận tiền thật. Không nhập mật khẩu, API key hay dữ liệu cá nhân nhạy cảm vào mô tả quỹ.</aside>
    <p role="status" aria-live="polite">{message}</p>
    {!overview ? <section className={styles.card}>
      <h2>{register ? 'Đăng ký chủ quỹ' : 'Đăng nhập'}</h2>
      <form onSubmit={event => void submit(event, register ? 'register' : 'login')}>
        {register && <label>Tên hiển thị<input name="name" required minLength={2} maxLength={80} autoComplete="name" /><small>Tên này hiện công khai ở mục “Người tổ chức” khi quỹ của bạn được xác minh.</small></label>}
        <label>Tên đăng nhập<input name="username" required minLength={3} maxLength={64} autoComplete="username" pattern="[a-zA-Z0-9][a-zA-Z0-9._-]+" /></label>
        <label>Mật khẩu<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} /></label>
        <small>Tối thiểu 12 ký tự. Bản thử nghiệm chưa hỗ trợ khôi phục mật khẩu.</small>
        <button disabled={busy}>{busy ? 'Đang xử lý…' : register ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
      </form>
      <button className={styles.secondary} disabled={busy} onClick={() => { setRegister(!register); setMessage(''); }}>{register ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký'}</button>
    </section> : <>
      <section className={styles.card}><h2>Xin chào, {overview.user.name}</h2><p>@{overview.user.username} · Chỉ bạn xem được trang này.</p>
        <nav aria-label="Các mục quản lý" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <a className={styles.badge} style={{ padding: '10px 14px', textDecoration: 'none' }} href="#doi-soat">Chờ đối soát{pending ? ` (${pending})` : ''}</a>
          <a className={styles.badge} style={{ padding: '10px 14px', textDecoration: 'none' }} href="#quy-cua-toi">Quỹ của tôi</a>
          <a className={styles.badge} style={{ padding: '10px 14px', textDecoration: 'none' }} href="#tien-ra">Tiền ra</a>
          <a className={styles.badge} style={{ padding: '10px 14px', textDecoration: 'none' }} href="#giai-ngan">Giải ngân</a>
        </nav>
        <form onSubmit={event => void submit(event, 'logout')}><button className={styles.secondary} disabled={busy}>Đăng xuất</button></form>
      </section>
      <Reconciliation onCount={setPending} />
      <div className={styles.grid}><section className={styles.card}><h2>Tạo quỹ mới</h2>
        <form onSubmit={event => void submit(event, 'funds')}>
          <label>Tên quỹ<input name="name" required minLength={3} maxLength={120} /></label>
          <label>Mục đích quyên góp<textarea name="purpose" required minLength={10} maxLength={1000} rows={5} /></label>
          <button disabled={busy}>Lưu quỹ nháp</button>
        </form>
      </section><section className={styles.card} id="quy-cua-toi"><h2>Quỹ của bạn ({overview.funds.length})</h2>
        {!overview.funds.length && <p>Bạn chưa tạo quỹ nào.</p>}
        {overview.funds.map(fund => <article className={styles.fund} key={fund.id}><span className={styles.badge}>{fund.canReceive ? 'Đang nhận VND thật' : 'Bản nháp · Chưa nhận tiền'}</span><h3>{fund.name}</h3><p>{fund.purpose}</p><small>Mã quỹ: {fund.id}</small><p>{fund.bankVerified ? `${fund.bank} · VA ••••${fund.lastFour}` : 'Ngân hàng: chưa xác minh'}</p>{fund.bankVerified ? <a href={`/funds/${fund.id}`} style={{color:'#c7b8ff'}}>Mở trang công khai của quỹ</a> : <p>Liên hệ người vận hành để xác minh liên kết SePay của chính bạn. Không gửi mật khẩu hoặc khóa qua mô tả quỹ.</p>}</article>)}
      </section></div>
      <section className={styles.card} id="giai-ngan"><h2>Đề nghị chi và phê duyệt</h2>
        <p><strong>Đang chờ.</strong> Chưa có nhóm 5 người có quyền duyệt, nên chưa thể lập đề nghị chi trên website. Khi có, mỗi khoản chi cần ít nhất 3 người khác nhau duyệt cùng nội dung trước khi chủ tài khoản tự chuyển bằng app ngân hàng.</p>
        <a href="/disbursements" style={{ color: '#c7b8ff' }}>Xem quy trình giải ngân</a>
      </section>
    </>}
  </main>;
}
