# Luồng quyên góp không cần ví — bản mô phỏng local

## Phạm vi và trạng thái

Đây là phần mở rộng độc lập với luồng token của Phase 1–5, không thay thế các yêu cầu bảo mật của smart contract. Mục tiêu là thử trải nghiệm người dùng phổ thông trước khi nối ngân hàng thật.

- Người quyên góp không cần MetaMask: chọn số tiền, tạo yêu cầu, nhận QR và đường dẫn tra cứu.
- Quản trị viên đối soát thủ công một giao dịch **mô phỏng**, xác nhận hoặc từ chối.
- SQLite lưu yêu cầu và nhật ký qua các lần tắt/mở ứng dụng.
- QR hiện tại mang payload `relief-demo:...`, **không phải VietQR**, không dùng để thanh toán bằng ngân hàng/MoMo.
- Không có chuyển tiền, webhook ngân hàng, MoMo API, hay giao dịch blockchain tự động.
- Tổng VND mô phỏng là sổ đối soát riêng, **không cộng vào rVND của Treasury**.
- Dữ liệu mới chỉ có một chiến dịch demo cố định `relief-demo`, chưa ánh xạ tự động đến campaign on-chain.

## Các trang

| Đường dẫn | Vai trò |
| --- | --- |
| `/` | Dashboard blockchain hiện có; cần node và deployment như trước |
| `/donate` | Tạo yêu cầu và tra cứu trạng thái, không cần ví |
| `/admin/payments` | Danh sách yêu cầu và đối soát; cần khóa quản trị riêng |

Hai trang mới không cần Hardhat hoạt động để thử quy trình. Không coi số tiền vừa nhập hoặc việc mở QR là bằng chứng đã nhận tiền.

## Chạy thử trên Windows

1. Dùng Node `24.11.1` trở lên theo cấu hình repository và pnpm `10.26.1`.
2. Mở PowerShell tại `D:\Blockchain\relief-transparency`, chạy `pnpm install --frozen-lockfile`.
3. Tạo khóa quản trị ngẫu nhiên trong terminal của bạn:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. Thêm vào `apps/web/.env.local` bằng trình soạn thảo, giữ nguyên các biến blockchain đang có:

   ```dotenv
   FIAT_ADMIN_KEY=<gia-tri-ngau-nhien-vua-tao>
   ```

   Không dùng private key MetaMask/Hardhat làm khóa này. Không đặt tên biến có tiền tố `NEXT_PUBLIC_`. Không gửi khóa vào chat hoặc commit Git. Khóa ngắn hơn 32 ký tự hoặc chưa cấu hình sẽ không mở được chức năng quản trị.

5. Chạy local, chỉ bind loopback:

   ```powershell
   pnpm --filter @relief/web exec next dev --hostname 127.0.0.1
   ```

6. Mở `http://127.0.0.1:3000/donate`. Nếu cổng 3000 đang có server khác, dùng cổng server thông báo hoặc dừng đúng server cũ trước; không mở hai bản dùng chung build directory.

### Kịch bản demo

1. Nhập `100000`, tạo yêu cầu. Trạng thái phải là **chờ đối soát**, tổng xác nhận chưa tăng.
2. Xem QR và nội dung giao dịch. QR chỉ minh họa, không quét bằng app ngân hàng để gửi tiền.
3. Lưu đường dẫn tra cứu. Đây là liên kết riêng tư kiểu bearer: ai có link có thể xem thông tin của yêu cầu; không chia sẻ công khai.
4. Mở `/admin/payments` trong tab khác. Nhập khóa quản trị đã tạo; khóa chỉ nằm trong bộ nhớ trang, không được lưu localStorage.
5. Chọn đúng yêu cầu, giả lập việc đã kiểm tra sao kê. Điền mã giao dịch demo duy nhất, ví dụ `DEMO-SEMINAR-001`, rồi xác nhận.
6. Quay lại tab người quyên góp, làm mới trạng thái: yêu cầu thành **đã xác nhận**, tổng mô phỏng tăng đúng `100000`.
7. Tạo yêu cầu khác, dùng lại mã `DEMO-SEMINAR-001`: hệ thống phải từ chối ghi nhận trùng. Đổi sang mã demo mới để xác nhận một giao dịch khác.
8. Tạo một yêu cầu nữa và từ chối: tổng xác nhận không tăng. Không thể sửa trạng thái cuối thành trạng thái khác bằng API đối soát.
9. Dừng server bằng Ctrl+C rồi chạy lại. Mở link tra cứu đã lưu; dữ liệu vẫn còn nếu file SQLite còn nguyên.

## Dữ liệu và khởi động lại

Mặc định database ở `apps/web/data/fiat.sqlite` khi chạy các lệnh trên. Có thể cấu hình `FIAT_DB_PATH` thành đường dẫn tuyệt đối ổn định để tránh thay đổi database khi đổi thư mục chạy. Không đặt database trong thư mục `public` hoặc commit Git.

Tắt laptop không tự xóa database. Khi mở lại, chạy web server và dùng lại `.env.local`. Khởi động lại Hardhat là chuyện riêng: dữ liệu token/on-chain local có thể mất, nhưng SQLite không tự mất theo Hardhat.

Nếu sao lưu, dừng ứng dụng trước rồi sao chép cả thư mục data; không chỉ sao chép file `.sqlite` đang ghi vì SQLite có thể còn WAL. Không tự xóa database để reset demo nếu còn dữ liệu cần giữ.

## Kiến trúc và giới hạn tin cậy

Browser → Next.js API → SQLite (yêu cầu + đối soát + audit).

- API chạy Node runtime, dùng `node:sqlite` (Node 24 có thể hiện cảnh báo experimental).
- Mọi số tiền là số nguyên VND, truyền JSON bằng chuỗi; giới hạn demo 1–1.000.000.000 VND/yêu cầu.
- Tra cứu dùng token ngẫu nhiên, không dùng số thứ tự dễ đoán.
- API quản trị dùng bearer key server-only; bản local chỉ có một danh tính `local-admin`, **chưa có phân quyền nhiều nhân viên hoặc multi-sig cho VND**.
- Ghi trạng thái, chống trùng mã giao dịch và audit trong cùng transaction. Retry không cộng tiền hai lần.
- Ghi chú/mã sao kê không được đưa vào API tra cứu công khai.
- Bản này chỉ chấp nhận host loopback và kiểm tra Origin cho mutation. Đây không phải nền tảng đủ an toàn để publish bằng tunnel/reverse proxy.

## Threat model bổ sung

| Rủi ro | Biện pháp hiện có / giới hạn |
| --- | --- |
| Người dùng bấm “đã chuyển” hoặc gửi ảnh giả | Không có cơ chế tự xác nhận; admin đối soát riêng |
| Admin xác nhận khống | Audit local giúp truy vết thao tác, nhưng không chứng minh sao kê thật; cần nguồn dữ liệu ngân hàng và phân quyền ở bản thật |
| Admin/DB owner thông đồng sửa sổ | SQLite không chống sửa bởi chủ máy; audit không phải blockchain bất biến |
| Khóa quản trị bị lộ | Không đưa vào frontend bundle/localStorage; fail closed khi thiếu khóa; thay khóa và restart để thu hồi. Chưa có account/session/MFA |
| Ghi nhận cùng giao dịch nhiều lần | Mã giao dịch duy nhất, transaction nguyên tử, trạng thái cuối bất biến |
| Lộ thông tin qua link tra cứu | Token ngẫu nhiên, dữ liệu tối thiểu, không cache; link vẫn là bí mật và có thể xuất hiện trong lịch sử trình duyệt |
| Mất laptop/file DB | Sao lưu riêng; blockchain không sao lưu sổ fiat này |
| Spam/DoS hoặc truy cập qua reverse proxy | Chỉ local; chưa có rate limit, hạn ngạch, production authentication. Không triển khai công khai |
| Nhầm số dư ngân hàng với token | Hai sổ tách biệt, không mint rVND và không tăng Treasury từ thao tác xác nhận fiat |

## Các cổng cần người dùng tham gia trước khi nhận tiền thật

- [ ] Chốt người/đơn vị nhận, quyền sử dụng tài khoản và phạm vi thử nghiệm; rà soát nghĩa vụ phù hợp trước khi công khai kêu gọi.
- [ ] Chủ tài khoản cung cấp thông tin nhận tiền qua cấu hình riêng, kiểm tra đúng tên thụ hưởng trên app ngân hàng.
- [ ] Chọn tạo VietQR thực hay nhà cung cấp đối soát có API; đăng ký dịch vụ, lấy khóa nếu cần. Không dùng scraping đăng nhập/OTP ngân hàng.
- [ ] Thiết kế backend production: tài khoản admin, phân quyền, MFA/session, rate limit, backup, HTTPS, lưu giữ/xóa dữ liệu nhạy cảm.
- [ ] Nếu có webhook: kiểm tra chữ ký, replay/idempotency, nguồn nhận, tiền tệ, số tiền thực nhận; xử lý chuyển thiếu/thừa, không có nội dung, hoàn tiền.
- [ ] Outbox ghi bản ghi tổng hợp/commitment lên chain với retry; không đưa nội dung sao kê hoặc danh tính thô lên chain.
- [ ] Giải ngân VND: quy trình ngân hàng riêng. Multi-sig trên EVM **không tự khóa hoặc kiểm soát tài khoản ngân hàng**.
- [ ] Kiểm thử end-to-end nhỏ có kiểm soát với người dùng trước khi publish. MoMo tích hợp riêng sau khi đủ điều kiện nhà cung cấp.

Chưa hoàn thành các mục này thì chỉ trình diễn mô phỏng; không quảng bá là đang nhận tiền thật hay đối soát ngân hàng tự động.
