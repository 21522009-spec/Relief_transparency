# BIDV cá nhân / SePay — tiến độ tích hợp

Người dùng đã xác nhận liên kết BIDV và tạo VA thành công ngày 2026-10-12. Chưa có hosting/tên miền. Việc liên kết ngân hàng không đồng nghĩa website đã nhận webhook hoặc nhận tiền thật thành công.

## Milestone hiện tại

Cập nhật 2026-10-13: callback SePay Test mode đã được xác minh end-to-end (event37814, confirmed1000, audit sepay-local-test). Bước1 UI/polling/review hoàn tất. Có VietQR dùng VA giả lập, cấu hình Test/Live tách biệt với Live vẫn khóa trong code. Xem `fiat-live-preparation.md` và `codex-checkpoint.md`; các đoạn milestone ban đầu bên dưới được giữ làm lịch sử.

Adapter webhook kiểm thử local dùng cùng giao thức HMAC theo tài liệu SePay. Mặc định tắt; chỉ `SEPAY_MODE=local-test` được phép. `live` bị từ chối. Đây không phải kết nối SePay Live hoàn chỉnh.

- POST `/api/webhooks/sepay`: kiểm tra HMAC trên bytes gốc, timestamp, giới hạn kích thước, dữ liệu giao dịch; tự xác nhận yêu cầu demo khớp hoàn toàn.
- GET `/api/fiat/admin/webhook-events`: danh sách kết quả xử lý tối thiểu, cần khóa quản trị; không đưa dữ liệu sao kê ra public.
- Luồng `/donate` vẫn là mô phỏng; chọn QR demo cục bộ hoặc VietQR VA giả lập bằng FIAT_TEST_QR. Không chuyển tiền thật.
- Không thay đổi Treasury/rVND, không tự ghi lên chain, không tự chuyển tiền.

## Cấu hình kiểm thử

Biến server-only trong `apps/web/.env.local` (không ghi đè biến đang có):

```dotenv
SEPAY_MODE=local-test
SEPAY_TEST_WEBHOOK_SECRET=<random-test-secret-at-least-32-characters>
SEPAY_TEST_ACCOUNT_NUMBER=TEST-BIDV-ACCOUNT
SEPAY_TEST_VA=TEST-BIDV-VA
```

Giữ riêng secret thử nghiệm và secret Live. Không nhập số tài khoản/VA thật cho vòng test synthetic này. Không gửi key vào chat. Thiếu cấu hình thì endpoint từ chối; không dùng chế độ không xác thực.

Chạy `pnpm --filter @relief/web test` để kiểm tra pipeline bằng SQLite tạm, secret và giao dịch giả. Test không gọi SePay/ngân hàng và không cần tài khoản thật.

## Nguyên tắc nhận sự kiện

Chỉ tự xác nhận khi chữ ký hợp lệ, ngân hàng BIDV, chiều tiền vào, accountNumber và subAccount khớp cấu hình, mã yêu cầu khớp chính xác và số tiền khớp. Giao dịch thiếu/thừa, sai VA, không tìm thấy yêu cầu hoặc yêu cầu đã đóng không được tự gán vào khoản quyên góp khác. Webhook gửi lại không được cộng tiền lần nữa.

HTTP thành công xác nhận **đã tiếp nhận/xử lý sự kiện**, không nhất thiết khoản quyên góp đã được xác nhận. Cần xem kết quả xử lý trong danh sách sự kiện. Không lưu tên người gửi, description, content hoặc toàn bộ payload sao kê chỉ để tiện debug.

## Phương án HTTPS khi chưa có hosting

Chưa mở tunnel trong milestone này. Đã thêm `apps/web/scripts/webhook-relay.mjs`: relay riêng bind `127.0.0.1:3101`, chỉ nhận POST đúng `/api/webhooks/sepay` và chuyển nguyên body/chữ ký sang adapter local ở cổng3000. Tunnel phải trỏ vào relay, **không trỏ trực tiếp vào Next.js hoặc cổng8545 Hardhat**. Relay không tự xác thực HMAC thay adapter, không lưu hoặc log body, không forward cookie/authorization của admin, không theo redirect.

Chạy relay local (không tự tạo URL Internet): `pnpm --filter @relief/web relay:webhook`. Nếu web dùng cổng khác, đặt `RELIEF_WEBHOOK_TARGET` thành `http://127.0.0.1:<port>/api/webhooks/sepay` trước khi chạy. Chạy test relay riêng: `node --test apps/web/scripts/webhook-relay.test.mjs` từ root repository.

Người dùng cần tự đăng ký/đăng nhập dịch vụ tunnel (ví dụ ngrok), xem điều khoản và giới hạn gói; không đưa authtoken vào chat/Git. URL tạm có thể thay đổi; tắt laptop thì webhook không đến được. Không dùng tunnel tạm làm hệ thống nhận quyên góp công khai lâu dài.

## Các bước chưa hoàn tất trước Live

- [x] Triển khai relay local chỉ nhận webhook và test cô lập đường dẫn; từng chạy tunnel tạm được người dùng đồng ý.
- [x] Người dùng đăng ký dịch vụ tunnel và cấu hình authtoken riêng; đã duyệt mở tạm endpoint test.
- [x] Tạo webhook Test mode trên SePay, callback37814 xác nhận donation1000; không phải tiền thật.
- [ ] Tách sổ dữ liệu và cấu hình Live hoàn toàn khỏi mock; tạo mã thanh toán tương thích cấu hình SePay, QR BIDV trỏ đúng VA thật.
- [ ] Kiểm chứng ý nghĩa `accountNumber`/`subAccount` với giao dịch thực tế BIDV của tài khoản này; không đoán hoặc bỏ kiểm tra VA khi không khớp.
- [ ] Bổ sung đối soát bù khi webhook thất lạc, xử lý khoản sai nội dung/số tiền, giám sát, sao lưu và quyền quản trị phù hợp.
- [ ] Người dùng tự tạo secret Live và nhập vào cấu hình riêng; chỉ bật Live sau khi review và có đồng ý thử khoản nhỏ cụ thể.
- [ ] Ghi commitment lên blockchain bằng hàng đợi riêng; không đưa danh tính/sao kê thô lên chain.

## Nguồn chính thức đã kiểm tra

### Test mode: nhận diện mã từ nội dung (2026-10-12)

Webhook SePay thử nghiệm đã đến server nhưng sự kiện 37812 được giữ ở `review/unmatched_code` do chưa cấu hình tách mã thanh toán. Adapter nay dùng nội dung đã xác thực HMAC khi `code` là null hoặc chuỗi rỗng: chỉ chấp nhận đúng một mã `DEMO-` + 24 ký tự hex viết hoa, có ranh giới rõ ràng. Không thay thế `code` khác rỗng, không chọn giữa nhiều mã, không lưu nội dung thô. Các kiểm tra BIDV/STK/VA/số tiền và chống trùng vẫn giữ nguyên.

Không tự sửa hoặc xác nhận hồi tố sự kiện cũ. Retry cùng sự kiện sau khi thay cách chuẩn hóa có thể trả409 do fingerprint khác; không xóa event/reference để vượt chống trùng. Để kiểm tra bản sửa, tạo yêu cầu demo mới và giao dịch mô phỏng mới với mã của yêu cầu đó. Chưa coi đã hoàn tất end-to-end đến khi yêu cầu mới thực sự confirmed.

- [Liên kết BIDV cá nhân và VA](https://docs.sepay.vn/ket-noi-bidv.html)
- [Payload, phản hồi webhook và chống trùng](https://docs.sepay.vn/tich-hop-webhooks.html)
- [HMAC và timestamp](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc)
- [Yêu cầu bảo mật/HTTPS](https://developer.sepay.vn/vi/sepay-webhooks/bao-mat)

Theo hướng dẫn BIDV cá nhân, chỉ chuyển vào VA được liên kết để nhận thông báo báo có qua kết nối này. Không áp dụng API tạo VA theo đơn hàng dành cho BIDV doanh nghiệp vào tài khoản cá nhân khi chưa xác minh hỗ trợ.
