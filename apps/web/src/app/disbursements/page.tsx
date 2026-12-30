import styles from '../owners/portal.module.css';
import { publicDisbursements } from '../../lib/disbursement-store';
import { HashCheck } from './hash-check';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Giải ngân VND · Relief Transparency' };

const money = (v: string) => new Intl.NumberFormat('vi-VN').format(Number(v)) + ' ₫';
const day = (v: string) => v.split('-').reverse().join('/');
const when = (v: string | null, dateOnly: boolean) => !v ? '—' : dateOnly ? 'ngày ' + new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'lúc ' + time(v);
const time = (v: string | null) => v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';
const kind = (t: string) => t === 'application/pdf' ? 'PDF' : t === 'image/png' ? 'Ảnh PNG' : 'Ảnh JPG';
const size = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
function Process() {
  return <>
    <section className={styles.card}><h2>Quy trình đã thống nhất</h2><ol>
      <li>Chủ quỹ lập đề nghị, ghi rõ mục đích, số tiền và người nhận.</li>
      <li>Ít nhất 3 trong 5 người được phân quyền duyệt cùng một nội dung. Sửa nội dung thì phải duyệt lại.</li>
      <li>Sau khi đủ phê duyệt, chủ tài khoản tự chuyển bằng app ngân hàng.</li>
      <li>Đăng chứng từ đã che dữ liệu riêng tư để mọi người xem và đối chiếu hash.</li>
    </ol></section>
    <section className={styles.card}><h2>Cách ghi nhận minh bạch</h2>
      <p>Chứng từ do người chuyển cung cấp sẽ được ghi là “Người chuyển đã báo chi”. Chỉ dùng nhãn xác nhận từ ngân hàng nếu có bằng chứng đối soát độc lập phù hợp.</p>
      <p>Phê duyệt trên web là quy trình quản lý. Nó không khóa tài khoản ngân hàng và không ngăn chủ tài khoản chuyển tiền ngoài website. Multi-sig rVND áp dụng cho token thử nghiệm, không tự giải ngân VND.</p>
      <p>Không công khai CCCD, địa chỉ, số tài khoản đầy đủ hoặc chứng từ chưa che thông tin riêng tư.</p>
    </section>
  </>;
}
export default function DisbursementsPage() {
  let data: ReturnType<typeof publicDisbursements> = { enabled: false };
  try { data = publicDisbursements(); } catch { /* unavailable: show the pending notice */ }
  return <main className={styles.page}>
    <p className={styles.eyebrow}>GIẢI NGÂN · VND</p><h1>Giải ngân qua ngân hàng</h1>
    <p>Mỗi khoản chi cần 3 trong 5 người duyệt. <a href="/huong-dan#nguoi-ung-ho" style={{ color: '#c7b8ff' }}>Các từ “Đã đối soát”, “Cần giải trình”, “Đính chính” nghĩa là gì?</a></p>
    {!data.enabled ? <aside className={styles.notice}><strong>Chờ cấu hình người phê duyệt.</strong><br />Chưa có danh sách 5 người phê duyệt. Chức năng tạo đề nghị chi, phê duyệt và ghi nhận chứng từ chưa được mở. Chưa có khoản chi VND nào được xác nhận trên trang này.</aside>
    : <>
      <aside className={styles.notice}><strong>Mô phỏng bằng dữ liệu giả.</strong> Các đề nghị dưới đây không phải khoản chi thật và không được trừ vào quỹ thật. Chưa có khoản chi VND nào được xác nhận.</aside>
      {data.funds.map(f => <section className={styles.card} key={f.fundName}><h2>Tiền chi của {f.fundName}</h2>
        <p style={{ margin: 0 }}>Đã chi (theo báo nợ ngân hàng và sao kê chủ quỹ nộp): <strong>{money(f.spentVnd)}</strong>{f.unexplainedVnd !== '0' ? <> · trong đó <strong>cần giải trình {money(f.unexplainedVnd)}</strong></> : null} · đang chờ hoặc đã duyệt nhưng chưa đối chiếu: {money(f.committedVnd)}</p>
        {f.unexplained.length > 0 && <ul>{f.unexplained.map((x, i) => <li key={i}>Cần giải trình: {money(x.amountVnd)} {when(x.at, x.dateOnly)} · {x.reason} <small>(nguồn: {x.source === 'statement' ? 'sao kê chủ quỹ nộp' : 'báo nợ ngân hàng'})</small></li>)}</ul>}
        <p><small>{f.notFundCount ? `${f.notFundCount} khoản tiền ra được chủ quỹ đánh dấu không thuộc quỹ (nhóm duyệt xem được chi tiết). ` : ''}{f.unclassifiedCount ? `${f.unclassifiedCount} khoản tiền ra chưa được phân loại. ` : ''}Chỉ gồm các khoản có trong báo nợ ngân hàng hoặc sao kê chủ quỹ nộp, nên không công bố số dư.</small></p>
        {f.corrections.length > 0 && <div><p style={{ margin: '8px 0 0' }}><strong>Đính chính phân loại ({f.corrections.length})</strong></p>
          <ul style={{ margin: '4px 0' }}>{f.corrections.map((c, i) => <li key={i}>Khoản tiền ra {c.amountVnd ? money(c.amountVnd) : 'không rõ số tiền'} {when(c.eventAt, c.dateOnly)}: chủ quỹ đổi từ “{c.from}” sang “{c.to}” lúc {time(c.at)}. Lý do: {c.reason}</li>)}</ul></div>}
        {f.statements.length > 0 && <p style={{ margin: 0 }}><small>Sao kê chủ quỹ đã nộp: {f.statements.map(x => `${x.periodFrom ? `${day(x.periodFrom)} – ${day(x.periodTo!)}` : 'không rõ khoảng ngày'} (nhập ${time(x.importedAt)}${x.accountMatch === false ? ', không thấy số tài khoản quỹ trong file' : ''})`).join('; ')}. Sao kê do chủ quỹ tải lên, không phải ngân hàng gửi trực tiếp; nhóm duyệt có thể đối chiếu với file gốc.</small></p>}
      </section>)}
      <section className={styles.card}><h2>Các đề nghị chi ({data.proposals.length})</h2>
        {data.proposals.length === 0 && <p>Chưa có đề nghị chi nào.</p>}
        {data.proposals.map(p => <article className={styles.fund} key={p.id}>
          <span className={styles.badge}>{p.statusText}</span>{p.status === 'pending' && <span className={styles.badge} style={{ marginLeft: 8 }}>Đã duyệt {p.approvals}/{data.quorum}</span>}
          <h3 style={{ fontSize: 24, margin: '10px 0 4px' }}>{money(p.amountVnd)}</h3>
          <p style={{ margin: 0 }}><strong>{p.fundName}</strong> chi cho <strong>{p.recipientName}</strong> · tài khoản đuôi {p.accountLastFour}</p>
          <p style={{ margin: '6px 0' }}>{p.purpose}</p>
          <small>Mã đề nghị {p.id} · phiên bản {p.version} · thời hạn {day(p.deadline)}{p.transferDate ? ` · người chuyển báo đã chi ngày ${day(p.transferDate)}, chưa có xác nhận độc lập của ngân hàng` : ''}</small>
          {p.outflow.amountVnd && <p style={{ margin: '8px 0 0' }}>{p.outflow.reason ? <><strong>Cần giải trình:</strong> {p.outflow.reason}.</> : <><strong>Đã đối soát:</strong> tiền ra {money(p.outflow.amountVnd)} {when(p.outflow.at, p.outflow.dateOnly)}.</>} <small>Nguồn: {p.outflow.source === 'statement' ? 'sao kê chủ quỹ nộp' : 'báo nợ ngân hàng qua SePay'}, kiểm tra lúc {time(p.outflow.checkedAt)}.</small></p>}
          {p.vouchers.length > 0 && <div style={{ marginTop: 12 }}><strong>Chứng từ chi ({p.vouchers.filter(v => !v.withdrawnAt).length})</strong>
            {p.vouchers.map(v => <div key={v.id} style={{ borderLeft: '3px solid #70608f', padding: '8px 12px', margin: '8px 0' }}>
              {v.withdrawnAt ? <p style={{ margin: 0 }}>{v.label} · <em>đã được chủ quỹ gỡ khỏi trang công khai lúc {time(v.withdrawnAt)}</em></p> : <>
                <p style={{ margin: 0 }}><a href={`/api/disbursements/vouchers/${v.id}`} style={{ color: '#c7b8ff' }} target="_blank" rel="noopener">{v.label}</a> · {kind(v.type)} · {size(v.size)} · đăng lúc {time(v.uploadedAt)}</p>
                <p style={{ margin: '4px 0' }}><small>SHA-256: <code style={{ overflowWrap: 'anywhere' }}>{v.sha256}</code></small></p>
                <HashCheck expected={v.sha256} label={v.label} />
              </>}
            </div>)}
          </div>}
        </article>)}
        <p><small>Chứng từ do chủ quỹ tự đăng sau khi đã che thông tin riêng tư. Mã SHA-256 chỉ cho biết file có bị sửa sau khi đăng hay không, không chứng minh chứng từ là thật.</small></p>
      </section>
    </>}
    <Process />
  </main>;
}
