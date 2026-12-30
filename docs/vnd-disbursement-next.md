# Giải ngân VND — quyết định ngày 04/12/2026

## Phạm vi được Duy chọn

Duy tự chuyển qua app ngân hàng sau khi đủ phê duyệt; web lưu và công khai chứng từ đã che thông tin riêng tư. Không tự động chuyển tiền ra ngân hàng, không có MoMo payout API. Duy chưa có 5 người phê duyệt và yêu cầu tạm để chức năng chờ cấu hình.

Trên Azure, trang `/disbursements` vẫn chỉ giải thích trạng thái chờ và quy trình. Không được coi trang này là luồng giải ngân hoàn chỉnh hoặc bật chức năng chỉ bằng đổi một biến môi trường.

**Cập nhật 30/12/2026, bước A, chỉ mô phỏng.** Đã có backend và giao diện đề nghị chi với quy tắc duyệt 3/5 (`apps/web/src/lib/disbursement-store.ts`, `apps/web/src/app/owners/disbursements.tsx`, test `disbursement.test.ts`).
- Chỉ bật khi đồng thời có `OWNER_PORTAL_MODE=local-preview`, `DISBURSEMENT_MODE=simulation` và `DISBURSEMENT_DB_PATH`. Ở `public-draft` (Azure) mã luôn tắt, nên mở thật cần sửa mã và rà soát. Nginx chưa mở `/api/owners/disbursement(s)`.
- Sổ riêng `disbursements.sqlite`. Sổ chủ quỹ và sổ tiền thật chỉ được đọc, test kiểm tra sổ tiền thật không đổi.
- Nhóm duyệt: chủ quỹ mời theo tên đăng nhập, từng người tự nhận lời. Chủ quỹ không thể ở trong nhóm của quỹ mình. Đủ 5 người đã nhận lời mới lập được đề nghị. Bản này chưa gỡ được thành viên đã nhận lời.
- Đề nghị gồm người nhận (công khai), ngân hàng, số tài khoản (chỉ nhóm duyệt thấy, công khai 4 số cuối), mục đích, số tiền nguyên VND và thời hạn.
- Mỗi phiếu gắn với phiên bản và hash nội dung (có nonce, không công khai). Sửa nội dung tạo phiên bản mới, phiếu cũ hết hiệu lực. Mỗi người một phiếu, từ chối phải ghi lý do. 3 phiếu duyệt thì chuyển sang “Đã duyệt, chờ chuyển”, 3 phiếu từ chối thì sang “Bị từ chối”. Quá thời hạn thì sang “Hết hạn”.
- Trần số tiền = tiền quỹ đã nhận (tự động + chủ quỹ đối soát) trừ các đề nghị đang chờ, đã duyệt và đã báo chi. Kiểm tra lại lúc đủ phiếu.
- Chủ quỹ báo đã chuyển bằng mã giao dịch (chỉ lưu hash, chống dùng hai lần) và ngày chuyển. Nhãn là “Người chuyển đã báo chi”, không phải ngân hàng xác nhận.
- Nhật ký chỉ ghi thêm, phiếu và phiên bản không sửa được (trigger SQLite).
- Trang công khai không có số tài khoản đầy đủ, tên người duyệt, ghi chú, hash hay mã giao dịch. Trang quỹ vẫn ghi “Chưa đủ dữ liệu đối soát chi” và không trừ khoản mô phỏng.

**Cập nhật 30/12/2026, bước B, chỉ mô phỏng: chứng từ chi kèm SHA-256** (`apps/web/src/lib/voucher-file.ts`, phần voucher trong `disbursement-store.ts`, route `/api/disbursements/vouchers/<CT…>`, test `voucher.test.ts`).
- Chỉ chủ quỹ đăng được, và chỉ sau khi đề nghị đủ 3/5 và đã báo chi. Phải đánh dấu ô xác nhận đã che thông tin riêng tư. Mỗi đề nghị tối đa 5 file, mỗi file tối đa 2 MB.
- Loại file xác định theo nội dung, chỉ nhận PNG, JPEG và PDF; SVG, HTML và file khai sai loại bị từ chối.
- Ảnh được ghi lại không kèm thông tin ẩn (EXIF/GPS, XMP, chú thích, chunk văn bản PNG). Mã SHA-256 là của đúng file sau khi làm sạch và đúng file được phục vụ.
- PDF có mã chạy, file đính kèm hoặc tên bị mã hóa `#xx` bị từ chối, kể cả khi nằm trong stream nén (giải nén có giới hạn 16 MB). PDF luôn được tải về chứ không mở trong trang. Mọi file đều phục vụ với CSP `sandbox` và `nosniff`.
- File lưu ở `VOUCHER_DIR` (mặc định thư mục `vouchers` cạnh sổ đề nghị chi), ngoài mã nguồn. Mỗi lần đọc đều băm lại; file bị sửa trên đĩa thì trả 410 thay vì phục vụ dưới mã đã công bố. Khi triển khai thật cần sao lưu thư mục này cùng sổ.
- Gỡ chứng từ (ví dụ quên che số điện thoại): file bị xóa, bản ghi, mã SHA-256 và thời điểm gỡ vẫn giữ. Lý do gỡ không công khai. Bản ghi chứng từ không xóa hay sửa được (trigger).
- Trang công khai hiện tên, loại, dung lượng, thời điểm và SHA-256 đầy đủ, kèm ô “Kiểm tra file” tính hash ngay trong trình duyệt. Trang ghi rõ hash chỉ cho biết file có bị sửa sau khi đăng, không chứng minh chứng từ là thật.

**Cập nhật 30/12/2026, bước C, chỉ mô phỏng: khớp tiền ra với đề nghị chi** (`classifyOutflow` trong `disbursement-store.ts`, `fundOutflows` chỉ đọc trong `live-donations.ts`, test `outflow.test.ts`).
- Nguồn là báo nợ ngân hàng qua SePay (`live_events` có `outcome='outgoing'`). Sổ tiền thật chỉ được đọc. Khoản ngân hàng không báo sẽ không có, nên trang ghi rõ danh sách chưa chắc đầy đủ và không công bố số dư. Chưa kiểm tra được kết nối BIDV hiện tại có báo tiền ra hay không.
- Chủ quỹ phân loại từng khoản một lần, không sửa được, bắt buộc ghi căn cứ. Có ba lựa chọn:
  - **Khớp với đề nghị đã báo chi:** “Đã đối soát” nếu đúng số được duyệt và tiền ra sau khi đủ duyệt; ngược lại là “Cần giải trình” kèm lý do (lệch số tiền, hoặc chi trước khi đủ 3 người duyệt). Mỗi đề nghị gắn một khoản tiền ra. Không có khớp tự động.
  - **Tiền của quỹ nhưng chưa có đề nghị:** “Cần giải trình”, công khai số tiền, thời điểm và lý do.
  - **Không thuộc quỹ** (ví dụ chi cá nhân trên cùng tài khoản): công khai chỉ số khoản; nhóm duyệt thấy đủ số tiền và căn cứ.
- Số liệu: đề nghị đã báo chi giữ chỗ bằng số được duyệt cho đến khi khớp; sau đó dùng số tiền ra thật thay vào, nên không bị trừ hai lần. Tiền ra cần giải trình cũng trừ đúng một lần. Còn có thể đề nghị = đã nhận − đang chờ/đã duyệt − đã báo chi chưa khớp − đã chi theo báo nợ.
- Trang công khai `/disbursements` hiện cho mỗi quỹ: đã chi theo báo nợ, phần cần giải trình, số khoản không thuộc quỹ và chưa phân loại; với mỗi đề nghị: kết quả đối chiếu, nguồn và thời điểm kiểm tra. Không hiện căn cứ, mã SePay hay số tiền của khoản không thuộc quỹ. Trang quỹ `/funds/<mã>` vẫn ghi “Chưa đủ dữ liệu đối soát chi”.
- Phân loại không xóa được. Sửa sai bằng đính chính, xem mục dưới.
- Chưa làm: một khoản chi chia nhiều lần chuyển, đổi thành viên nhóm, xác minh danh tính 5 người duyệt.

**Cập nhật 30/12/2026, kiểm tra trên Azure:** sổ thật chỉ có 2 khoản tiền vào. Duy chuyển thử một khoản ra, nhưng sau 8 phút SePay vẫn không hiện khoản đó. Nhiều khả năng kết nối BIDV qua tài khoản ảo (VA) chỉ thấy tiền vào; điều này chưa được SePay xác nhận.

**Cập nhật 30/12/2026, nhập sao kê ngân hàng, chỉ mô phỏng** (`statement-file.ts`, `importStatement` trong `disbursement-store.ts`, test `statement.test.ts`).
- Chủ quỹ tải sao kê dạng Excel (.xlsx) hoặc CSV, tối đa 2 MB. Không cần thư viện ngoài: file .xlsx được giải nén trong giới hạn 24 MB. Từ chối .xls cũ, PDF và CSV không phải UTF-8, kèm hướng dẫn lưu lại.
- Cột được nhận theo tên (ngày giao dịch, số tiền ghi nợ hoặc số tiền có dấu âm, số tham chiếu, mô tả), không theo vị trí. Bắt buộc có cột số tham chiếu để chống nhập trùng.
- Các dòng bị bỏ qua và liệt kê lý do: thiếu số tham chiếu, số tiền có phần lẻ, trùng trong file, ngày sau hôm nay, dòng bị lệch cột (ví dụ `120,000` không có ngoặc kép). Hệ thống không đoán.
- Luôn xem trước rồi mới lưu: hiện đúng tài khoản hay không, khoảng ngày, số khoản và tổng tiền ra, số khoản mới, số khoản đã nhập trước, số khoản đã có từ báo nợ, và tên các cột đã đọc.
- Nếu không thấy số tài khoản nhận quỹ ở phần đầu file, phải xác nhận thêm; cảnh báo được ghi lại và hiện cho nhóm duyệt và trên trang công khai.
- Chỉ lưu dòng tiền ra: ngày (có giờ nếu file có), số tiền, SHA-256 của số tham chiếu, và nội dung (chỉ chủ quỹ thấy). File gốc không lưu, chỉ lưu SHA-256 của file. Người duyệt dùng ô kiểm tra ngay trên máy để so file gốc chủ quỹ gửi.
- Chống trùng: cùng số tham chiếu và số tiền chỉ được nhập một lần cho mỗi quỹ. Nếu đã có báo nợ SePay với cùng số tham chiếu và số tiền thì bỏ qua dòng sao kê. Một file đã nhập thì không nhập lại được. Chưa chắc SePay `referenceCode` có trùng với số tham chiếu trên sao kê BIDV hay không; nếu khác, một khoản có thể hiện hai lần.
- Dòng sao kê đi vào cùng bước phân loại của bước C. Nếu dòng chỉ có ngày thì chỉ tính là “chi trước khi đủ duyệt” khi ngày đó trước ngày đủ duyệt. Trang công khai ghi nguồn “sao kê chủ quỹ nộp” và các khoảng ngày đã nộp.
- Sao kê và các dòng không sửa, không xóa được (trigger).
- Giới hạn: sao kê do chủ quỹ tự tải lên nên có thể bị bỏ bớt dòng. Mã SHA-256 chỉ chứng minh đó đúng là file đã nhập, không chứng minh file là bản gốc từ ngân hàng. Chưa thử với file sao kê BIDV thật; khi thử, chỉ dùng trên máy cục bộ, không đưa file vào Git hay tài liệu.

## Điều kiện trước khi mở

- Có 5 tài khoản của 5 người phê duyệt đã xác minh, chính sách 3/5 gắn với đúng quỹ; chưa tự tạo tài khoản, chưa duyệt thay người dùng.
- Khóa nội dung đề nghị sau lượt duyệt đầu: quỹ, số tiền nguyên VND, người nhận, mục đích, thời hạn. Đổi nội dung phải tạo phiên bản mới và xóa hiệu lực duyệt cũ.
- Mỗi tài khoản duyệt một lần, không tin ownerId/role từ trình duyệt; xác thực phiên, CSRF, giới hạn yêu cầu và chống ghi đồng thời. Phân biệt phê duyệt tài khoản web với chữ ký multi-sig on-chain.
- Ràng buộc số tiền đã nhận được đối soát và khoản đang dành cho đề nghị khác; không cộng tiền mô phỏng/rVND vào số dư VND. Không gọi sổ web là số dư ngân hàng đầy đủ.
- Sau quorum, chủ tài khoản tự chuyển qua app; lưu mã tham chiếu chống ghi trùng. Không đánh dấu ngân hàng xác nhận chỉ từ ảnh hoặc lời khai.
- Chứng từ công khai phải là bản đã che PII: giới hạn dung lượng/định dạng, tránh SVG/HTML thực thi, xác thực quyền tải lên, lưu ngoài source và có sao lưu. Hash SHA-256 của đúng byte công khai; không coi hash là bằng chứng hóa đơn thật.
- Nhãn “Người chuyển đã báo chi” tách khỏi “Ngân hàng đã đối soát”. Nhật ký bất biến theo nghiệp vụ, có sửa sai bằng bản ghi bổ sung, không xóa lịch sử duyệt.
- Kiểm thử thiếu quorum, trùng người duyệt, sửa số tiền/người nhận, giả quyền, gửi chứng từ trước quorum, ghi trùng, sai quỹ, phiên hết hạn và dữ liệu nhạy cảm trên public API.

## Giới hạn phải giữ rõ

Phê duyệt trên website không khóa tài khoản BIDV. Chủ tài khoản vẫn có thể chuyển ngoài hệ thống. Smart contract multi-sig chỉ kiểm soát rVND thử nghiệm; không thể tuyên bố nó giữ hoặc giải ngân VND. Kết nối SePay đang dùng là báo có; chưa có đối soát tiền ra độc lập.

**Cập nhật 30/12/2026, đính chính phân loại tiền ra, chỉ mô phỏng** (`correctOutflow` trong `disbursement-store.ts`, test `correction.test.ts`).
- Chủ quỹ bấm “Đính chính” ở khoản đã phân loại, chọn phân loại đúng và ghi lý do (10–300 ký tự). **Lý do hiện công khai**; căn cứ cũ chỉ chủ quỹ và nhóm duyệt thấy.
- Phân loại cũ không bị xóa: trước khi đổi, toàn bộ giá trị cũ được ghi vào `disb_outflow_corrections` (chỉ thêm, không sửa, không xóa). Trigger chỉ cho đổi `disb_outflows` khi khớp đúng một bản ghi đính chính có cả giá trị cũ lẫn mới; số tiền và thời điểm của khoản tiền ra không bao giờ đổi được.
- Đề nghị chi mất khoản tiền ra quay về “Người chuyển đã báo chi” (chờ đối chiếu); đề nghị mới được gắn thì áp dụng lại luật bước C (đúng số, sau khi đủ duyệt). Lịch sử của đề nghị ghi lại cả hai việc.
- Số liệu tính lại theo phân loại hiện tại. Nếu tách khoản tiền ra khỏi một đề nghị và ghi là “Cần giải trình”, đề nghị đó vẫn giữ chỗ số được duyệt cho đến khi khớp với khoản khác, nên số “còn có thể đề nghị” có thể về 0.
- Mỗi khoản tiền ra đính chính tối đa 3 lần. Không đính chính được nếu phân loại mới giống phân loại hiện tại.
- Trang công khai `/disbursements` liệt kê mọi lần đính chính: số tiền, thời điểm tiền ra, từ gì sang gì (kèm người nhận của đề nghị) và lý do. Khoản đổi sang hoặc từ “Không thuộc quỹ” cũng hiện số tiền, vì nó đã hoặc sẽ thuộc chi tiêu của quỹ.
- Chưa có: nhóm duyệt cùng xác nhận một lần đính chính.
