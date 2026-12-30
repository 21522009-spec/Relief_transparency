# Chuẩn bị BIDV/VietQR — Test/Live (2026-10-13)

## Phạm vi đã làm

Đã thêm cấu hình tách môi trường và luồng ảnh VietQR **chỉ cho VA giả lập**. Đây chưa phải sản phẩm nhận tiền thật. Không tạo database Live, không bật webhook Live hoặc thay đổi Treasury/ZKP.

### Cấu hình server-only

| Mục | Test đang hỗ trợ | Live dự phòng, chưa dùng |
|---|---|---|
| Chế độ | `FIAT_MODE=test` | `FIAT_MODE=live` bị503 |
| SQLite | `FIAT_TEST_DB_PATH` | `FIAT_LIVE_DB_PATH` |
| Admin | `FIAT_TEST_ADMIN_KEY` | `FIAT_LIVE_ADMIN_KEY` |
| Webhook | `SEPAY_TEST_WEBHOOK_SECRET` | `SEPAY_LIVE_WEBHOOK_SECRET` |
| STK chính để khớp webhook | `SEPAY_TEST_ACCOUNT_NUMBER` | `SEPAY_LIVE_ACCOUNT_NUMBER` |
| VA thụ hưởng | `SEPAY_TEST_VA` | `SEPAY_LIVE_VA` |

`FIAT_DB_PATH` và `FIAT_ADMIN_KEY` cũ là alias chỉ cho Test. Nếu khai báo cả tên cũ/mới thì giá trị phải giống nhau; không ghi đè cấu hình đang hoạt động khi đổi tên. Nếu bỏ trống FIAT_MODE thì mặc định Test để tương thích dữ liệu demo cũ. Giá trị không hợp lệ bị từ chối.

Không có biến `ENABLE_LIVE=true` để mở khóa: bản code hiện tại chặn Live ngay tại luồng dữ liệu, tạo yêu cầu và webhook. Chỉ đổi env không đủ để nhận tiền thật.

Database test và đường dẫn Live không được trùng (có đối chiếu realpath/case Windows). Database có nhãn `live`/nhãn lạ không được mở bằng Test. Database demo cũ chưa nhãn được gắn `test`, giữ nguyên bảng/dữ liệu/audit. **Đây là chuyển đổi dành cho kho demo đã biết**, không được trỏ nó vào một kho tiền thật chưa gắn nhãn. Khi làm Live cần store riêng, migration/audit riêng và kiểm tra quyền file/sao lưu; không tái dùng kho legacy.

## Luồng VietQR test

`FIAT_TEST_QR=demo` mặc định giữ QR `relief-demo:` cũ. `FIAT_TEST_QR=vietqr` yêu cầu `SEPAY_MODE=local-test` và VA giả lập có tiền tố `SBSEPAY`; STK thật và VA Live96247 bị từ chối. Tiền tố sandbox là giới hạn ứng dụng chủ động chọn, không phải bộ kiểm tra mọi định dạng VA của SePay.

1. Server kiểm tra cấu hình; trình duyệt không tự chọn ngân hàng/VA nhận.
2. Tạo donation Test với số tiền nguyên1000–499000000 và mã DEMO-24hex.
3. Trả URL ảnh cố định `https://vietqr.app/img` với `bank=BIDV`, `acc=VA giả lập`, `amount`, `des=mã DEMO`, `template=compact`.
4. Trình duyệt tải ảnh, cảnh báo Test mode, hiển thị VA/số tiền/mã. Không dùng app ngân hàng thật để chuyển; mô phỏng trên SePay.
5. Webhook test + polling đối soát như trước. Ảnh QR không phải bằng chứng thanh toán.

Ảnh được cung cấp bởi bên thứ ba: khi tải, dịch vụ thấy VA giả lập, số tiền, mã DEMO và IP người xem. Không gửi secret, tên, STK chính, token tra cứu hay toàn bộ lịch sử. Header referrer bị tắt trên ảnh. Khi Live triển khai, phải chốt mô hình chia sẻ dữ liệu/QR local hoặc proxy, không coi QR bên thứ ba là hoàn toàn riêng tư.

Không gọi endpoint ảnh trong unit tests. Unit test chỉ xác minh URL/tham số. Nếu ảnh lỗi, giữ yêu cầu, hiển thị cảnh báo; không tạo donation hoặc tự xác nhận thêm. Tra cứu yêu cầu cũ ngoài giới hạn QR vẫn được, payment trả unavailable; không hồi tố sửa trạng thái.

Test này có thể tái tạo QR từ cấu hình test hiện hành. **Trước Live cần chốt bất biến thông tin người nhận theo từng yêu cầu**, hạn dùng và chiến dịch, không áp dụng cách đổi cấu hình nhận hiện tại lên đơn tiền thật đang chờ.

## Cách chạy trên máy hiện tại

File private `apps/web/data/sepay-tunnel.env` đã chuyển tên DB sang FIAT_TEST_DB_PATH, giữ đúng file SQLite cũ; bật FIAT_MODE=test và FIAT_TEST_QR=vietqr. Giữ nguyên webhook secret, STK/VA giả lập. File admin private không đổi.

```powershell
# Chạy tại apps/web sau khi build xong ở root
node --env-file=data/sepay-tunnel.env --env-file=data/fiat-admin.env node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100
```

Tải lại trang donate để nhận bundle mới. Nếu cần tắt tải ảnh bên thứ ba, đổi FIAT_TEST_QR=demo và restart. Không cần cài package hoặc đăng ký tài khoản mới cho phần Test này.

## Các cổng kiểm tra bắt buộc trước Live

- [ ] Hosting + domain HTTPS ổn định, quản lý secrets, không dùng tunnel tạm làm triển khai lâu dài.
- [ ] Đăng nhập/quyền quản trị production, CSRF/rate-limit, log đã lọc dữ liệu, sao lưu và thử khôi phục.
- [ ] Store Live riêng có môi trường bất biến, không auto-adopt database cũ; transaction/audit/idempotency được kiểm chứng.
- [ ] Người dùng tự nhập thông tin người nhận/VA Live chính xác và xác minh tên trên ngân hàng; không gửi secret vào chat.
- [ ] Mã Live khác DEMO, chiến dịch và người nhận snapshot bất biến; QR tiền thật chỉ phát hành khi đã duyệt.
- [ ] Luồng Live riêng cho HMAC, anti-replay, dedup, review và đối soát bù; không bỏ guardLocal của API mock để tiện publish.
- [ ] Chính sách khoản sai/thiếu/thừa tiền, không tự hoàn tiền hoặc giải ngân.
- [ ] Kiểm tra phí/điều khoản nhà cung cấp và nghĩa vụ của người nhận quỹ trước vận hành công khai.
- [ ] Người dùng duyệt rõ khoản thử nhỏ; người dùng tự chuyển và xác minh trên ngân hàng. Chưa có giao dịch thử thật nào.

## Nguồn đã đối chiếu

- https://developer.sepay.vn/vi/tien-ich-khac/tao-qr-code — tham số VietQR.
- https://developer.sepay.vn/vi/tien-ich-khac/test-mode/mo-phong-tao-ma-vietqr — VA giả lập, mô phỏng và giới hạn số tiền.
- https://docs.sepay.vn/ket-noi-bidv.html — BIDV cá nhân nhận báo có qua VA, không chuyển STK chính để thử webhook.
