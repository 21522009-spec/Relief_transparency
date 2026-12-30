import styles from '../owners/portal.module.css';
export default function DisbursementsPage() {
  return <main className={styles.page}>
    <p className={styles.eyebrow}>GIẢI NGÂN · VND THẬT</p><h1>Giải ngân qua ngân hàng</h1>
    <aside className={styles.notice}><strong>Chờ cấu hình người phê duyệt.</strong><br />Chưa có danh sách 5 người phê duyệt. Chức năng tạo đề nghị chi, phê duyệt và ghi nhận chứng từ chưa được mở. Chưa có khoản chi VND nào được xác nhận trên trang này.</aside>
    <section className={styles.card}><h2>Quy trình đã thống nhất</h2><ol>
      <li>Chủ quỹ lập đề nghị, ghi rõ mục đích, số tiền và người nhận.</li>
      <li>Ít nhất 3 trong 5 người được phân quyền duyệt cùng một nội dung.</li>
      <li>Sau khi đủ phê duyệt, Duy tự chuyển bằng app ngân hàng.</li>
      <li>Đăng chứng từ đã che dữ liệu riêng tư để mọi người xem và đối chiếu hash.</li>
    </ol></section>
    <section className={styles.card}><h2>Cách ghi nhận minh bạch</h2>
      <p>Chứng từ do người chuyển cung cấp sẽ được ghi là “Người chuyển đã báo chi”. Chỉ dùng nhãn xác nhận từ ngân hàng nếu có bằng chứng đối soát độc lập phù hợp.</p>
      <p>Phê duyệt trên web là quy trình quản lý. Nó không khóa tài khoản ngân hàng và không ngăn chủ tài khoản chuyển tiền ngoài website. Multi-sig rVND áp dụng cho token thử nghiệm, không tự giải ngân VND.</p>
      <p>Không công khai CCCD, địa chỉ, số tài khoản đầy đủ hoặc chứng từ chưa che thông tin riêng tư.</p>
    </section>
  </main>;
}
