import type { Metadata } from 'next';
import Link from 'next/link';
import { publicFundList } from '@/lib/live-donations';
import styles from '../owners/portal.module.css';
import h from './history.module.css';
import { vnd, vnTime } from './format';
import { ReceiptLookup } from './receipt-lookup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Khám phá quỹ · Relief Transparency' };

export default function ExploreFundsPage() {
  let data: ReturnType<typeof publicFundList> | null = null;
  try { data = publicFundList(); } catch { data = null; }
  return <main className={styles.page}>
    <p className={styles.eyebrow}>KHÁM PHÁ QUỸ</p>
    <h1>Chọn một quỹ để ủng hộ</h1>
    <p>Ủng hộ bằng ứng dụng ngân hàng, không cần ví hay tài khoản. Mỗi quỹ có trang công khai cho biết đã nhận bao nhiêu và từ lúc nào. Lần đầu ủng hộ? <Link className={h.link} href="/huong-dan#nguoi-ung-ho">Xem hướng dẫn từng bước</Link>.</p>
    {!data ? <aside className={styles.notice}>Chưa tải được danh sách quỹ. Vui lòng thử lại sau ít phút.</aside>
    : data.funds.length === 0 ? <aside className={styles.notice}>Hiện chưa có quỹ nào được xác minh để nhận tiền. Quỹ chỉ xuất hiện ở đây sau khi tài khoản nhận tiền của chủ quỹ được kiểm tra.</aside>
    : <div className={h.list}>{data.funds.map(f => <article className={h.fundCard} key={f.id}>
        <span className={`${h.verified} ${f.acceptingDonations ? '' : h.paused}`}>{f.acceptingDonations ? '✓ Đã xác minh tài khoản nhận · Đang nhận ủng hộ' : '⏸ Tạm ngưng nhận ủng hộ'}</span>
        <h2>{f.name}</h2>
        {f.purpose && <p className={h.purpose}>{f.purpose}</p>}
        <p>{f.organizer && <>Người tổ chức: <strong>{f.organizer}</strong><br /></>}Người nhận tiền: <strong>{f.holder}</strong> · {f.bank} đuôi {f.lastFour}</p>
        <p><span className={h.raised}>{vnd(f.confirmedAmountVnd)}</span> <small>đã nhận · {f.confirmedCount} lượt</small><br /><small>Cập nhật gần nhất: {vnTime(f.lastConfirmedAt)}</small></p>
        <div className={h.cardActions}>
          {f.acceptingDonations && <Link className={h.action} href={`/funds/${f.id}#ung-ho`}>Ủng hộ</Link>}
          <Link className={`${h.action} ${h.ghost}`} href={`/funds/${f.id}`}>Xem chi tiết</Link>
        </div>
      </article>)}</div>}
    <section className={styles.card} style={{ marginTop: 28 }}><h2>Đã ủng hộ? Tra cứu phiếu ghi nhận</h2>
      <p>Nhập mã phiếu (bắt đầu bằng PG) hiện sau khi quỹ nhận được tiền của bạn.</p>
      <ReceiptLookup />
    </section>
    <p><small>Muốn thử trước mà không chuyển tiền? <Link className={h.link} href="/donate">Dùng chế độ mô phỏng</Link>. Mọi số liệu mô phỏng được tách riêng, không cộng vào quỹ thật.</small></p>
  </main>;
}
