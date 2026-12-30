import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from '../owners/portal.module.css';
import h from '../funds/history.module.css';
import g from './guide.module.css';

export const metadata: Metadata = { title: 'Hướng dẫn sử dụng · Relief Transparency' };

// Plain-language guide for the three roles. Button names here must match the screens exactly:
// when a label changes in the app, change it here too.
function Steps({ children }: { children: ReactNode }) { return <ol className={g.steps}>{children}</ol>; }
function Note({ children, warn = false }: { children: ReactNode; warn?: boolean }) { return <aside className={warn ? g.warn : g.note}>{children}</aside>; }
const B = ({ children }: { children: ReactNode }) => <strong className={g.button}>{children}</strong>;

export default function GuidePage() {
  return <main className={styles.page}>
    <p className={styles.eyebrow}>HƯỚNG DẪN SỬ DỤNG</p>
    <h1>Dùng website thế nào?</h1>
    <p>Chọn phần phù hợp với bạn. Mỗi phần là các bước theo đúng tên nút trên màn hình. Chữ <B>in đậm có khung</B> là nút hoặc mục bạn bấm.</p>
    <nav aria-label="Chọn phần hướng dẫn" className={g.toc}>
      <a className={h.action} href="#nguoi-ung-ho">Tôi muốn ủng hộ</a>
      <a className={`${h.action} ${h.ghost}`} href="#chu-quy">Tôi là chủ quỹ</a>
      <a className={`${h.action} ${h.ghost}`} href="#nguoi-duyet">Tôi được mời duyệt chi</a>
    </nav>

    <section className={styles.card} id="nguoi-ung-ho">
      <h2>1. Người ủng hộ</h2>
      <p>Bạn không cần tạo tài khoản hay cài ví. Tiền chuyển thẳng từ ứng dụng ngân hàng của bạn vào tài khoản ngân hàng của quỹ; website không giữ tiền.</p>

      <h3>Chuyển tiền ủng hộ</h3>
      <Steps>
        <li>Vào <Link className={h.link} href="/funds">Khám phá quỹ</Link>, đọc tên quỹ và <em>Người tổ chức</em>, rồi bấm <B>Ủng hộ</B>. Muốn xem kỹ trước thì bấm <B>Xem chi tiết</B>.</li>
        <li>Đọc dòng “Đây là chuyển khoản tiền thật”, đánh dấu ô <B>Tôi hiểu đây là chuyển tiền thật, không phải mô phỏng</B>, rồi bấm <B>Hiện mã QR để chuyển khoản</B>.</li>
        <li>Mở ứng dụng ngân hàng, chọn <B>Quét mã QR</B> và quét mã trên màn hình. Nếu bạn đang dùng chính điện thoại này: bấm <B>Tải ảnh QR về máy</B>, rồi trong ứng dụng ngân hàng chọn ảnh QR từ thư viện.</li>
        <li>Tự nhập số tiền bạn muốn ủng hộ. Kiểm tra tên người nhận đúng như trên trang, và <strong>giữ nguyên nội dung chuyển khoản</strong> (một mã bắt đầu bằng RF).</li>
        <li>Xác nhận chuyển trong ứng dụng. Để nguyên trang web: khi quỹ nhận được tiền, trang báo <em>Cảm ơn bạn! Quỹ đã nhận được tiền</em>.</li>
        <li>Bấm <B>Xem phiếu ghi nhận</B>. Ghi lại mã phiếu (bắt đầu bằng PG) hoặc bấm <B>In hoặc lưu PDF</B>.</li>
      </Steps>
      <Note warn><strong>Đừng chuyển lại</strong> nếu ứng dụng ngân hàng đã báo thành công mà trang vẫn đang chờ, hoặc mã QR đã hết hạn. Khoản tiền vẫn được ghi lại để chủ quỹ kiểm tra; bạn không mất tiền và không cần chuyển thêm.</Note>
      <Note>Không quét được QR? Dùng mục <B>Chuyển khoản bằng cách nhập tay</B>: chép số tài khoản và nội dung chuyển khoản (bắt buộc, giữ nguyên) vào ứng dụng ngân hàng.</Note>
      <Note>Không chia sẻ địa chỉ trang đang chờ tiền: nó chứa mã tra cứu riêng của bạn. Mã phiếu PG thì chia sẻ được.</Note>

      <h3>Kiểm tra lại sau này</h3>
      <Steps>
        <li>Vào <Link className={h.link} href="/funds">Khám phá quỹ</Link>, ở mục <B>Đã ủng hộ? Tra cứu phiếu ghi nhận</B> nhập mã phiếu PG rồi bấm <B>Tra cứu</B>.</li>
        <li>Phiếu cho biết số tiền, tài khoản nhận và thời điểm. Phiếu do website tạo khi ngân hàng báo có, <strong>không phải biên lai của ngân hàng</strong>, và không có tên hay số tài khoản của bạn.</li>
        <li>Trang của quỹ (<B>Xem chi tiết</B>) liệt kê mọi khoản quỹ đã nhận. Khoản của bạn có trong danh sách với cùng mã phiếu.</li>
      </Steps>

      <h3>Xem quỹ đã chi tiền thế nào</h3>
      <p>Mục <Link className={h.link} href="/disbursements">Giải ngân VND</Link> cho biết từng khoản chi: ai nhận (chỉ hiện 4 số cuối tài khoản), bao nhiêu, mấy người đã duyệt, đã đối chiếu với ngân hàng chưa. Một vài từ bạn sẽ gặp:</p>
      <ul>
        <li><strong>Đã đối soát:</strong> tiền ra khỏi tài khoản quỹ đúng số đã được duyệt, sau khi đủ người duyệt.</li>
        <li><strong>Cần giải trình:</strong> có điểm chưa khớp, ví dụ chi khác số được duyệt, chi trước khi đủ người duyệt, hoặc tiền ra mà chưa có đề nghị chi. Lý do được ghi ngay bên cạnh.</li>
        <li><strong>Đính chính:</strong> chủ quỹ sửa một lần phân loại sai. Lần sửa nào cũng hiện công khai kèm lý do; bản cũ không bị xóa.</li>
        <li><strong>Sao kê chủ quỹ nộp:</strong> khoản chi lấy từ file sao kê chủ quỹ tải lên, không phải ngân hàng gửi trực tiếp.</li>
      </ul>
      <p>Muốn chắc một chứng từ chi không bị sửa sau khi đăng: tải file chứng từ về, rồi chọn file đó ở ô <B>Kiểm tra file bạn đã tải về</B> ngay dưới chứng từ. Việc kiểm tra diễn ra trên máy của bạn, file không được gửi đi đâu.</p>
      <Note>Website <strong>không công bố số dư</strong> của quỹ, vì chưa chắc mọi khoản tiền ra đều được ngân hàng báo. Tổng đã nhận không phải là số tiền còn lại.</Note>
    </section>

    <section className={styles.card} id="chu-quy">
      <h2>2. Chủ quỹ</h2>
      <p>Bạn là người mở quỹ và đứng tên tài khoản ngân hàng nhận tiền. Mọi thao tác nằm ở <Link className={h.link} href="/owners">Quản lý quỹ</Link>.</p>

      <h3>Tạo tài khoản và quỹ</h3>
      <Steps>
        <li>Vào <Link className={h.link} href="/owners">Quản lý quỹ</Link>, bấm <B>Chưa có tài khoản? Đăng ký</B>. Điền <em>Tên hiển thị</em> (hiện công khai ở mục Người tổ chức), <em>Tên đăng nhập</em> và mật khẩu ít nhất 12 ký tự.</li>
        <li>Đăng nhập, vào <B>Tạo quỹ mới</B>, điền tên quỹ và mục đích quyên góp, bấm <B>Lưu quỹ nháp</B>.</li>
        <li>Quỹ mới chỉ là bản nháp, <strong>chưa nhận được tiền</strong>. Liên hệ người vận hành website để xác minh tài khoản ngân hàng nhận tiền của chính bạn. Khi xác minh xong, quỹ mới hiện ở trang Khám phá quỹ.</li>
      </Steps>
      <Note warn>Bản thử nghiệm <strong>chưa có chức năng lấy lại mật khẩu</strong>. Hãy lưu mật khẩu cẩn thận. Không bao giờ gửi mật khẩu, khóa hay mã bí mật cho ai, kể cả người vận hành, và không ghi chúng vào mô tả quỹ.</Note>

      <h3>Kiểm tra tiền đến</h3>
      <p>Phần lớn khoản ủng hộ được ghi nhận tự động. Chỉ những khoản không khớp mới cần bạn xử lý, ở mục <B>Khoản chờ đối soát</B>:</p>
      <Steps>
        <li>Mở ứng dụng ngân hàng, tìm giao dịch có cùng số tiền và thời gian.</li>
        <li>Nếu đúng là tiền ủng hộ: bấm <B>Ghi nhận cho quỹ</B> và ghi căn cứ (ví dụ “khớp sao kê lúc 9:05”). Khoản này được cộng vào tổng công khai.</li>
        <li>Nếu không phải (ví dụ tiền cá nhân): bấm <B>Không thuộc quỹ</B>. Việc này không hoàn tác được.</li>
      </Steps>
      <Note>Ghi chú ở đây chỉ bạn thấy. Đừng ghi số tài khoản hay thông tin riêng của người gửi.</Note>

      <h3>Chi tiền: cần nhóm 5 người duyệt</h3>
      <Note warn>Chức năng chi tiền trên website <strong>đang chờ</strong>: chỉ mở khi quỹ có đủ 5 người duyệt. Hiện chức năng này mới chạy ở chế độ mô phỏng của bản thử nghiệm, chưa mở trên trang thật.</Note>
      <Steps>
        <li><strong>Lập nhóm duyệt.</strong> Mời 5 người bạn tin tưởng tự đăng ký tài khoản trên website. Trong mục <em>Nhóm duyệt</em>, nhập <em>Tên đăng nhập</em> của từng người rồi bấm <B>Gửi lời mời</B>. Bạn không nằm trong nhóm và không tự duyệt được.</li>
        <li><strong>Lập đề nghị chi.</strong> Khi đủ 5 người nhận lời, mở <B>Lập đề nghị chi mới</B>, điền người hoặc đơn vị nhận, ngân hàng, số tài khoản, mục đích, số tiền và thời hạn. Số tiền không được vượt số quỹ còn có thể đề nghị.</li>
        <li><strong>Chờ duyệt.</strong> Cần 3 trong 5 người bấm duyệt <em>cùng một nội dung</em>. Nếu bạn bấm <B>Sửa nội dung</B>, các lượt duyệt cũ hết hiệu lực và mọi người phải duyệt lại.</li>
        <li><strong>Chuyển tiền.</strong> Chỉ khi đề nghị ghi <em>Đã duyệt, chờ chuyển</em>, bạn mới chuyển tiền trong ứng dụng ngân hàng, đúng người nhận và đúng số tiền. Website không tự chuyển tiền.</li>
        <li><strong>Báo đã chuyển.</strong> Bấm <B>Tôi đã chuyển tiền</B>, nhập mã giao dịch trong biên lai ngân hàng (chỉ để chống ghi trùng, không hiện công khai) và ngày chuyển.</li>
        <li><strong>Đăng chứng từ</strong> (khuyến khích). Chụp màn hình biên lai, <strong>che</strong> số tài khoản đầy đủ, số CCCD, số điện thoại, địa chỉ và chữ ký, rồi đăng ở mục <B>Đăng chứng từ chi</B>. Ảnh được bỏ thông tin ẩn như vị trí GPS trước khi đăng.</li>
      </Steps>
      <p>Đề nghị quá thời hạn mà chưa báo chi thì tự hết hiệu lực. Muốn bỏ một đề nghị, bấm <B>Hủy đề nghị</B>.</p>

      <h3>Đối chiếu tiền ra</h3>
      <p>Mục <B>Tiền ra của tài khoản quỹ</B> liệt kê tiền đã ra khỏi tài khoản. Nguồn là báo của ngân hàng, hoặc sao kê bạn tự nhập nếu ngân hàng không báo tiền ra.</p>
      <Steps>
        <li><strong>Nếu danh sách trống:</strong> trong ứng dụng hoặc trang web ngân hàng, tải sao kê tài khoản nhận quỹ dạng <strong>Excel (.xlsx)</strong> hoặc <strong>CSV</strong>, không sửa file. Mở <B>Nhập sao kê ngân hàng</B> và chọn file.</li>
        <li>Đọc phần xem trước: đúng tài khoản chưa, khoảng ngày, số khoản và tổng tiền ra, các dòng không đọc được. Đúng thì bấm <B>Nhập … khoản tiền ra</B>. File gốc không được lưu.</li>
        <li>Với từng khoản, bấm <B>Phân loại</B> và chọn một trong ba:
          <ul>
            <li><em>Khớp với một đề nghị chi</em>: khoản chuyển cho một đề nghị bạn đã báo chi.</li>
            <li><em>Tiền của quỹ nhưng chưa có đề nghị chi</em>: sẽ hiện công khai là “Cần giải trình”.</li>
            <li><em>Không thuộc quỹ</em>: ví dụ chi tiêu cá nhân trên cùng tài khoản. Trang công khai chỉ hiện số khoản, nhưng nhóm duyệt vẫn thấy đủ số tiền.</li>
          </ul>
          Ghi căn cứ (bắt buộc), rồi bấm <B>Lưu phân loại</B>.</li>
        <li><strong>Phân loại nhầm?</strong> Mở <B>Đã phân loại</B>, bấm <B>Đính chính</B> ở khoản đó, chọn phân loại đúng và ghi lý do. Lý do đính chính <strong>hiện công khai</strong>; mỗi khoản đính chính được tối đa 3 lần.</li>
      </Steps>
      <Note>Nếu số tiền ra khác số được duyệt, hoặc tiền ra trước khi đủ người duyệt, website ghi “Cần giải trình”. Đó không phải lỗi của website: hãy giải thích với nhóm duyệt và, nếu cần, đăng chứng từ.</Note>
    </section>

    <section className={styles.card} id="nguoi-duyet">
      <h2>3. Người duyệt chi</h2>
      <p>Bạn là một trong 5 người giúp chủ quỹ kiểm soát việc chi tiền. Mỗi khoản chi cần 3 người duyệt. Việc duyệt trên website là <strong>hồ sơ đồng thuận</strong>: nó không khóa tài khoản ngân hàng, nên việc bạn đọc kỹ trước khi bấm là quan trọng nhất.</p>

      <h3>Nhận lời mời</h3>
      <Steps>
        <li>Đăng ký tài khoản ở <Link className={h.link} href="/owners">Quản lý quỹ</Link> và gửi <em>Tên đăng nhập</em> cho chủ quỹ.</li>
        <li>Khi chủ quỹ mời, lần đăng nhập sau bạn thấy mục <em>Lời mời tham gia nhóm duyệt</em>. Bấm <B>Nhận lời</B> nếu đồng ý, hoặc <B>Từ chối</B>.</li>
      </Steps>

      <h3>Duyệt một đề nghị chi</h3>
      <Steps>
        <li>Khi có đề nghị mới, trang báo <em>Có … đề nghị đang chờ bạn duyệt</em>.</li>
        <li>Đọc kỹ: người hoặc đơn vị nhận, ngân hàng, <strong>số tài khoản đầy đủ</strong>, số tiền, mục đích và thời hạn. Nếu được, gọi điện hỏi lại chủ quỹ hoặc người nhận.</li>
        <li>Đồng ý thì bấm <B>Duyệt</B>. Không đồng ý thì bấm <B>Từ chối</B> và ghi lý do. Phiếu đã bấm <strong>không đổi được</strong>.</li>
        <li>Nếu chủ quỹ sửa nội dung, phiếu cũ hết hiệu lực. Bạn sẽ được nhờ duyệt lại bản mới: hãy đọc lại từ đầu.</li>
      </Steps>
      <Note warn>Không duyệt chỉ vì được nhờ. Thấy lạ (người nhận lạ, số tiền tròn bất thường, gấp gáp không rõ lý do) thì từ chối và ghi lý do.</Note>

      <h3>Theo dõi sau khi chi</h3>
      <ul>
        <li>Bạn thấy mọi khoản tiền ra của tài khoản quỹ, kể cả khoản chủ quỹ đánh dấu <em>Không thuộc quỹ</em>, cùng số tiền và căn cứ. Thấy khoản nào đáng ngờ, hãy hỏi chủ quỹ.</li>
        <li>Với sao kê chủ quỹ nhập, mở <B>Sao kê đã nhập</B>. Xin chủ quỹ gửi file sao kê gốc, rồi chọn file đó ở ô <B>Kiểm tra file sao kê gốc chủ quỹ gửi bạn</B>. Nếu báo <em>Khớp</em>, đó đúng là file đã nhập. Nếu <em>Không khớp</em>, file đã bị sửa hoặc là file khác.</li>
        <li>Xem lịch sử của từng đề nghị (<B>Lịch sử</B>) để biết ai làm gì, lúc nào.</li>
      </ul>
    </section>

    <section className={styles.card}>
      <h2>Câu hỏi thường gặp</h2>
      <h3>Website có giữ tiền của tôi không?</h3>
      <p>Không. Tiền đi thẳng giữa các tài khoản ngân hàng. Website chỉ ghi nhận khi ngân hàng báo.</p>
      <h3>Tôi đã chuyển nhưng không thấy phiếu?</h3>
      <p>Đừng chuyển lại. Khoản tiền vẫn được ghi lại; nếu không khớp tự động, chủ quỹ sẽ kiểm tra và ghi nhận. Bạn có thể liên hệ chủ quỹ, kèm thời gian và số tiền đã chuyển.</p>
      <h3>Website có công khai tên hay số tài khoản của người ủng hộ không?</h3>
      <p>Không. Trang công khai không có tên, số tài khoản hay nội dung chuyển khoản của người gửi.</p>
      <h3>Phần blockchain và “Thử mô phỏng” là gì?</h3>
      <p>Đó là phần thử nghiệm kỹ thuật của đồ án, dùng token thử rVND, không phải tiền thật và không cộng vào quỹ thật. Bạn có thể bỏ qua nếu chỉ muốn ủng hộ.</p>
    </section>
  </main>;
}
