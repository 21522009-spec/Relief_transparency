import evidence from '../../../public/blockchain-evidence.json';
import styles from '../owners/portal.module.css';

const money = (amount: string) => new Intl.NumberFormat('vi-VN').format(BigInt(amount)) + ' rVND';
export default function TransparencyPage() {
  return <main className={styles.page}>
    <p className={styles.eyebrow}>BLOCKCHAIN · CHỈ XEM</p><h1>Nhật ký chuyển rVND</h1>
    <aside className={styles.notice}><strong>Bản ghi kiểm chứng của blockchain thử nghiệm, không phải VND thật.</strong><br />
      Dữ liệu dưới đây được xuất sau khi kiểm tra biên nhận, sự kiện Transfer và số dư trên một phiên Hardhat riêng. Đây là bản chụp đã lưu, không cập nhật trực tiếp và không tra cứu được trên Etherscan. Không đại diện cho tiền trong tài khoản BIDV.</aside>
    <section className={styles.card}><h2>Giải ngân đã được kiểm chứng</h2>
      <p>Campaign #{evidence.campaignId} · Proposal #{evidence.proposalId} · {money(evidence.amount)}</p>
      <p>Trạng thái biên nhận: thành công · Đủ {evidence.approvals}/{evidence.signerCount} chữ ký · Ngưỡng {evidence.threshold} · Groth16 hợp lệ</p>
      <p><strong>Mã giao dịch</strong><br /><code>{evidence.transactionHash}</code></p>
      <p><strong>Số khối:</strong> {evidence.blockNumber} · Chain ID: {evidence.chainId}</p>
      <p>Thời điểm xuất bản ghi: {new Date(evidence.capturedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (giờ Việt Nam)</p>
      <p>Hợp đồng quỹ: <code>{evidence.treasury}</code><br />Token: <code>{evidence.token}</code></p>
      <a href="/blockchain-evidence.json" download style={{color:'#c7b8ff'}}>Tải bằng chứng JSON và biên nhận gốc</a>
    </section>
    <div className={styles.grid}><section className={styles.card}><h2>Đối chiếu số dư</h2>
      <p>Quỹ: {money(evidence.balances.treasuryBefore)} → {money(evidence.balances.treasuryAfter)}</p>
      <p>Người nhận: {money(evidence.balances.recipientBefore)} → {money(evidence.balances.recipientAfter)}</p>
    </section><section className={styles.card}><h2>Các điều kiện đã kiểm tra</h2><ul>
      <li>Chỉ 2 chữ ký: hợp đồng từ chối.</li><li>Đủ 3 chữ ký nhưng sửa số tiền: hợp đồng từ chối.</li>
      <li>Đủ 3/5 chữ ký và proof hợp lệ: giải ngân thành công.</li><li>Sự kiện Transfer khớp thay đổi số dư hai bên.</li>
    </ul></section></div>
    <section className={styles.card}><h2>Nhật ký sự kiện Transfer ({evidence.transfers.length})</h2>
      {evidence.transfers.map(log => <article className={styles.fund} key={`${log.transactionHash}-${log.logIndex}`}>
        <h3>{money(log.amount)}</h3><p>Khối {log.blockNumber} · Vị trí log {log.logIndex}</p>
        <p>Từ: <code>{log.from}</code><br />Đến: <code>{log.to}</code></p>
        <p>Mã giao dịch: <code>{log.transactionHash}</code></p>
        {log.from === '0x0000000000000000000000000000000000000000' && <small>Phát hành token thử nghiệm, không phải quyên góp VND.</small>}
      </article>)}
    </section>
    <p>Bản ghi có thể kiểm tra lại bằng mã nguồn và script xuất bằng chứng của đồ án. Nó không chứng minh ngân hàng đã chuyển tiền, tính xác thực hóa đơn hoặc danh tính người thụ hưởng.</p>
  </main>;
}
