import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FiatError } from '@/lib/fiat-error';
import { publicFundHistory } from '@/lib/live-donations';
import styles from '../../owners/portal.module.css';
import h from '../history.module.css';
import { vnd, vnTime } from '../format';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Lịch sử thu của quỹ · Relief Transparency' };

export default async function FundHistoryPage({ params }: { params: Promise<{ fundId: string }> }) {
  const { fundId } = await params;
  let data: ReturnType<typeof publicFundHistory>;
  try { data = publicFundHistory(fundId); }
  catch (error) {
    if (error instanceof FiatError && error.status === 404) notFound();
    return <main className={styles.page}><p className={styles.eyebrow}>LỊCH SỬ THU · VND THẬT</p><h1>Chưa tải được lịch sử quỹ</h1>
      <aside className={styles.notice}>Máy chủ chưa đọc được sổ nhận tiền. Vui lòng thử lại sau. Nếu bạn vừa chuyển khoản, không chuyển lại.</aside></main>;
  }
  const { fund, income, spending } = data;
  return <main className={styles.page}>
    <p className={styles.eyebrow}>LỊCH SỬ THU · VND THẬT</p>
    <h1>{fund.name}</h1>
    <p>Người nhận: <strong>{fund.holder}</strong> · {fund.bank} ••••{fund.lastFour}<br />
      <small>Mã quỹ: {fund.id}</small></p>
    <p><span className={styles.badge}>{fund.acceptingDonations ? 'Đang nhận ủng hộ' : 'Tạm ngưng nhận ủng hộ'}</span></p>
    {fund.acceptingDonations && <div className={h.actions}><Link className={h.action} href={`/donate?mode=live&fund=${fund.id}`}>Ủng hộ quỹ này</Link></div>}

    <div className={h.metrics}>
      <div><span>Tổng đã nhận</span><strong>{vnd(income.confirmedAmountVnd)}</strong></div>
      <div><span>Số lượt đã nhận</span><strong>{income.confirmedCount}</strong></div>
      <div><span>Lần xác nhận gần nhất</span><strong style={{ fontSize: 18 }}>{vnTime(income.lastConfirmedAt)}</strong></div>
    </div>
    <aside className={styles.notice}>
      Chỉ tính các khoản ngân hàng đã báo có qua SePay và khớp đúng yêu cầu ủng hộ của quỹ này. Mỗi khoản được tính một lần. Yêu cầu đã tạo QR nhưng chưa có tiền về không được cộng.
      {income.unresolvedNotificationCount > 0 && <><br /><strong>Có {income.unresolvedNotificationCount} báo có chưa khớp yêu cầu nào.</strong> Các khoản này đang chờ đối soát thủ công và chưa được cộng vào tổng.</>}
    </aside>

    <section className={styles.card} style={{ marginTop: 24 }}><h2>Tiền chi ra</h2>
      <p><strong>{spending.message}.</strong> Website chưa có dữ liệu đầy đủ về các khoản chi từ tài khoản này, nên không hiển thị số đã chi hay số dư còn lại. Tổng đã nhận ở trên không phải là số dư khả dụng.</p>
      <p><Link className={h.link} href="/disbursements">Xem quy trình giải ngân VND</Link></p>
    </section>

    <section className={styles.card}><h2>Các khoản đã nhận</h2>
      {income.receipts.length === 0 ? <p>Chưa có khoản ủng hộ nào được xác nhận cho quỹ này.</p> : <table className={h.table}>
        <thead><tr><th>Thời gian xác nhận</th><th>Số tiền</th><th>Mã phiếu</th><th>Trạng thái</th></tr></thead>
        <tbody>{income.receipts.map(r => <tr key={r.receiptId}>
          <td>{vnTime(r.confirmedAt)}</td><td className={h.amount}>{vnd(r.amountVnd)}</td>
          <td><Link className={h.link} href={`/receipts/${r.receiptId}`}>{r.receiptId}</Link></td><td className={h.ok}>Đã nhận</td>
        </tr>)}</tbody></table>}
      {income.shownCount < income.confirmedCount && <p><small>Đang hiện {income.shownCount} khoản gần nhất trong tổng số {income.confirmedCount} khoản.</small></p>}
    </section>
    <p><small>Phiếu do website tạo từ báo có của ngân hàng, không phải chứng từ ngân hàng. Trang không công khai tên người gửi, số tài khoản người gửi hay nội dung chuyển khoản. Dữ liệu cập nhật lúc {vnTime(data.generatedAt)}.</small></p>
  </main>;
}
