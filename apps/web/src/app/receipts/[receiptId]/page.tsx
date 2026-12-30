import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FiatError } from '@/lib/fiat-error';
import { publicReceipt } from '@/lib/live-donations';
import { receiptAnchor } from '@/lib/anchor-core';
import styles from '../../owners/portal.module.css';
import h from '../../funds/history.module.css';
import { vnd, vnTime } from '../../funds/format';
import { PrintButton } from '../../funds/print-button';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Phiếu ghi nhận ủng hộ · Relief Transparency' };

export default async function ReceiptPage({ params }: { params: Promise<{ receiptId: string }> }) {
  const { receiptId } = await params;
  let r: ReturnType<typeof publicReceipt>;
  try { r = publicReceipt(receiptId); }
  catch (error) {
    if (error instanceof FiatError && error.status === 404) notFound();
    return <main className={styles.page}><h1>Chưa tải được phiếu</h1><p>Vui lòng thử lại sau.</p></main>;
  }
  return <main className={styles.page}><div className={h.receipt}>
    <p className={styles.eyebrow}>PHIẾU GHI NHẬN ỦNG HỘ · DO WEBSITE TẠO</p>
    <h1>Đã nhận ủng hộ</h1>
    <p className={h.big}>{vnd(r.amountVnd)}</p>
    <section className={styles.card}><dl>
      <dt>Mã phiếu</dt><dd><strong>{r.receiptId}</strong></dd>
      <dt>Quỹ</dt><dd>{r.fundName}<br /><small>Mã quỹ: {r.fundId}</small></dd>
      <dt>Tài khoản nhận</dt><dd>{r.holder} · {r.bank} ••••{r.lastFour}</dd>
      <dt>Thời điểm ghi nhận</dt><dd>{vnTime(r.confirmedAt)}</dd>
      {r.source === 'owner-reconciled' && <><dt>Tiền đến lúc</dt><dd>{vnTime(r.receivedAt)}</dd></>}
      <dt>Căn cứ</dt><dd>{r.source === 'owner-reconciled' ? 'Ngân hàng báo có qua SePay; chủ quỹ đối soát thủ công vì khoản này không khớp tự động' : 'Ngân hàng báo có qua SePay, khớp yêu cầu ủng hộ của quỹ'}</dd>
    </dl></section>
    <AnchorLine receiptId={r.receiptId} />
    <aside className={styles.notice}>Đây là phiếu website tạo khi đối soát báo có, <strong>không phải chứng từ hay biên lai của ngân hàng</strong>. Phiếu không chứa tên, số tài khoản hay nội dung chuyển khoản của người gửi.</aside>
    <div className={h.actions}><PrintButton /><Link className={`${h.action} ${h.ghost}`} href={`/funds/${r.fundId}`}>Xem lịch sử thu của quỹ</Link></div>
  </div></main>;
}

// One small line: when the receipt was written to the public blockchain, with a link to check it there.
function AnchorLine({ receiptId }: { receiptId: string }) {
  const a = receiptAnchor(receiptId);
  if (!a) return null;
  if (a.status === 'pending') return <p className={h.anchor}>Đang chờ ghi dấu thời gian lên blockchain, thường xong trong khoảng 20 phút.</p>;
  return <p className={h.anchor}>Đã ghi dấu thời gian lên blockchain lúc {vnTime(a.anchoredAt)}, không thể sửa về sau.
    {a.explorerUrl && <> <a className={h.link} href={a.explorerUrl} target="_blank" rel="noopener noreferrer">Xem trên Etherscan</a></>}</p>;
}
