# Bước 1: hoàn thiện Test mode — 2026-10-13

Chỉ mô phỏng, không chuyển tiền thật. Không bật Live hoặc đưa trang quản trị ra Internet.

## Chạy lại website

Trong PowerShell tại `D:\Blockchain\relief-transparency\apps\web`:

```powershell
node scripts/prepare-local-admin.mjs
node --env-file=data/sepay-tunnel.env --env-file=data/fiat-admin.env node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100
```

Cần build trước nếu có thay đổi code: từ root chạy `pnpm --filter @relief/web build` khi server dừng. File cấu hình private đã Git ignore. Script chỉ tạo khóa nếu chưa có, không thay khóa hiện hữu. Không gửi khóa vào chat.

Website: http://127.0.0.1:3100/donate. Quản trị: http://127.0.0.1:3100/admin/payments. Nhập phần giá trị sau `FIAT_ADMIN_KEY=` từ `apps/web/data/fiat-admin.env`, rồi tải danh sách. Khóa chỉ ở bộ nhớ tab; bấm Khóa lại để xóa khỏi tab.

Muốn mô phỏng từ SePay cần chạy thêm relay3101 và ngrok riêng như tài liệu tích hợp. Tunnel chỉ trỏ relay, không trỏ Next hoặc Hardhat. Kiểm tra URL ngrok hiện hành trước khi gửi. Có thể xem lịch sử local mà không cần tunnel.

## Kịch bản kiểm thử

- [ ] Đúng mã/số tiền: tạo yêu cầu mới1000, mô phỏng vào đúng STK/VA với mã mới. Giữ tab quyên góp đang hiển thị: sau khoảng5giây tự xác nhận và cập nhật tổng. Nguồn phải là SePay Test mode.
- [ ] Sai số tiền: yêu cầu mới1000, mô phỏng999. Giữ pending; nhật ký admin hiển thị Số tiền không khớp. Không tự sửa số tiền hoặc duyệt để làm test pass.
- [ ] Sai mã: gửi nội dung không có mã hợp lệ. Nhật ký ghi Không khớp mã yêu cầu, tổng không tăng.
- [ ] Webhook lặp: gửi lại chính sự kiện mới đã thành công, giữ nguyên id/nội dung. Tổng và audit không tăng. Tạo giao dịch mới không phải kiểm thử retry.
- [ ] Mất kết nối: trạng thái gần nhất được giữ, hiển thị lỗi và tự thử lại có giãn cách đến30giây; không xác nhận vì timeout.
- [ ] Trang quản trị: lọc Cần rà soát/Đã tự động xác nhận/Đã bỏ qua/Tất cả, làm mới; khóa lại thì dữ liệu bị xóa khỏi giao diện.

Nhật ký chỉ đọc, tối đa200sự kiện gần nhất. Chưa có quy trình xử lý lại webhook review; duyệt thủ công donation không đổi lịch sử sự kiện. Nguồn xác nhận đọc từ audit, không suy đoán từ tên mã tham chiếu. Yêu cầu đã hoàn tất dừng polling; tab ẩn tạm ngừng gửi polling.

## Kết quả kiểm tra của agent

19 web tests +10 relay tests pass; lint/typecheck/build pass. Browser smoke dùng DB riêng và webhook synthetic HMAC: tự xác nhận không bấm làm mới, gửi lặp không cộng thêm, UI review hiển thị sai mã/số tiền. Không tạo giao dịch mới trên SePay trong lần kiểm tra này. Lịch sử demo của người dùng không thay đổi.
