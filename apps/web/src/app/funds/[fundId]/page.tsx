import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FiatError } from '@/lib/fiat-error';
import { publicFundHistory } from '@/lib/live-donations';
import LiveFunds from '../../donate/live-funds';
import styles from '../../owners/portal.module.css';
import h from '../history.module.css';
import { vnd, vnTime } from '../format';
import { ReceiptLookup } from '../receipt-lookup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Chi tiết quỹ · Relief Transparency' };

export default async function FundPage({ params }: { params: Promise<{ fundId: string }> }) {
  const { fundId } = await params;
  let data: ReturnType<typeof publicFundHistory>;
  try { data = publicFundHistory(fundId); }
  catch (error) {
    if (error instanceof FiatError && error.status === 404) notFound();
    return <main className={styles.page}><p className={styles.eyebrow}>CHI TIẾT QUỸ</p><h1>Chưa tải được thông tin quỹ</h1>
      <aside className={styles.notice}>Máy chủ chưa đọc được sổ nhận tiền. Vui lòng thử lại sau. Nếu bạn vừa chuyển khoản, không chuyển lại.</aside>
      <p><Link className={h.link} href="/funds">← Danh sách quỹ</Link></p></main>;
  }
  const { fund, income, spending } = data;
  return <main className={styles.page}>
    <p><Link className={h.link} href="/funds">← Tất cả quỹ</Link></p>
    <p className={styles.eyebrow}>CHI TIẾT QUỸ · VND THẬT</p>
    <h1>{fund.name}</h1>
    <p className={`${h.verified} ${fund.acceptingDonations ? '' : h.paused}`}>{fund.acceptingDonations ? '✓ Đã xác minh tài khoản nhận · Đang nhận ủng hộ' : '⏸ Tạm ngưng nhận ủng hộ'}</p>
    {fund.purpose && <p style={{ fontSize: 17 }}>{fund.purpose}</p>}
    <p>{fund.organizer && <>Người tổ chức: <strong>{fund.organizer}</strong><br /></>}
      Người nhận tiền: <strong>{fund.holder}</strong> · {fund.bank} · tài khoản đuôi {fund.lastFour}<br />
      <small>Mã quỹ: {fund.id}</small></p>

    <div className={h.metrics}>
      <div><span>Tổng đã nhận</span><strong>{vnd(income.confirmedAmountVnd)}</strong></div>
      <div><span>Số lượt đã nhận</span><strong>{income.confirmedCount}</strong></div>
      <div><span>Đối soát gần nhất</span><strong style={{ fontSize: 18 }}>{vnTime(income.lastConfirmedAt)}</strong></div>
    </div>

    {fund.acceptingDonations && <LiveFunds fundId={fund.id} embedded />}

    <aside className={styles.notice}>
      Tổng chỉ gồm các khoản ngân hàng đã báo có cho quỹ này: khớp tự động với mã ủng hộ, hoặc được chủ quỹ đối soát thủ công (có ghi rõ). Mỗi khoản được tính một lần. Mã QR đã tạo nhưng chưa có tiền về không được cộng.
      {income.unresolvedNotificationCount > 0 && <><br /><strong>{income.unresolvedNotificationCount} khoản tiền đến đang chờ chủ quỹ đối soát</strong>, chưa được cộng vào tổng.</>}
      {income.rejectedNotificationCount > 0 && <><br />{income.rejectedNotificationCount} khoản được chủ quỹ xác định không thuộc quỹ.</>}
    </aside>

    <section className={styles.card} style={{ marginTop: 24 }}><h2>Các khoản đã nhận</h2>
      {income.receipts.length === 0 ? <p>Chưa có khoản ủng hộ nào được ghi nhận cho quỹ này.</p> : <table className={h.table}>
        <thead><tr><th>Thời gian ghi nhận</th><th>Số tiền</th><th>Mã phiếu</th><th>Trạng thái</th></tr></thead>
        <tbody>{income.receipts.map(r => <tr key={r.receiptId}>
          <td>{vnTime(r.confirmedAt)}</td><td className={h.amount}>{vnd(r.amountVnd)}</td>
          <td><Link className={h.link} href={`/receipts/${r.receiptId}`}>{r.receiptId}</Link></td>
          <td className={h.ok}>Đã nhận<span className={h.source}>{r.source === 'owner-reconciled' ? 'Chủ quỹ đối soát' : 'Khớp tự động'}</span></td>
        </tr>)}</tbody></table>}
      {income.shownCount < income.confirmedCount && <p><small>Đang hiện {income.shownCount} khoản gần nhất trong tổng số {income.confirmedCount} khoản.</small></p>}
      <h3 style={{ marginTop: 24 }}>Tra cứu phiếu của bạn</h3>
      <ReceiptLookup />
    </section>

    <section className={styles.card}><h2>Tiền chi ra</h2>
      <p><strong>{spending.message}.</strong> Website chưa có dữ liệu đầy đủ về các khoản chi từ tài khoản này, nên không hiển thị số đã chi hay số dư còn lại. Tổng đã nhận ở trên không phải là số dư khả dụng.</p>
      <p>Chứng từ chi: chưa có chứng từ nào được đăng.</p>
      <p><Link className={h.link} href="/disbursements">Xem quy trình giải ngân VND</Link></p>
    </section>

    <section className={styles.card}>
      <details className={h.tech}><summary>Xem bằng chứng kỹ thuật</summary>
        <p>Phiếu ghi nhận do website tạo từ báo có của ngân hàng qua SePay, không phải chứng từ ngân hàng. Trang không công khai tên, số tài khoản hay nội dung chuyển khoản của người gửi.</p>
        <p>Phần blockchain của đồ án (multi-sig 3/5, Groth16) là <strong>ví dụ thử nghiệm chung</strong> bằng token rVND, không gắn với tiền của quỹ này. <Link className={h.link} href="/transparency">Xem nhật ký rVND</Link></p>
        <p><small>Dữ liệu cập nhật lúc {vnTime(data.generatedAt)}.</small></p>
      </details>
    </section>
  </main>;
}
