# Nhiều chủ quỹ — checkpoint 03/12/2026

## Cập nhật mới nhất: user yêu cầu deploy Azure

- Đã thêm chế độ `public-draft` chỉ cho đăng ký/đăng nhập/quỹ nháp, độc lập Live. Exact `OWNER_PUBLIC_ORIGIN`, Host/Origin kiểm tra tại API; cookie `__Secure-relief_owner`, Secure/HttpOnly/SameSite=Strict, session chỉ lưu hash. API dùng cookie, không gửi token trong JSON.
- Nginx chỉ mở `/owners`, GET session và POST register/login/logout/funds. Chỉ route `/api/owners/` được chuyển cookie tới backend và trả Set-Cookie. Các route admin và webhook SePay tổng quát vẫn đóng; location BIDV pilot giữ nguyên.
- Có giới hạn auth theo tên đăng nhập (20/15 phút), tổng (100/15 phút), nginx theo IP và tối đa 2 tác vụ scrypt đồng thời; giới hạn 1000 tài khoản cho bản thử nghiệm. Có thể bị hết hạn mức chung khi nhiều người cùng thử, chưa phải dịch vụ quy mô lớn.
- Chưa xác minh danh tính/email, chưa khôi phục mật khẩu, chưa liên kết ngân hàng cho chủ quỹ mới. Không dùng dữ liệu nhạy cảm. Những thiếu sót này chặn mở Live nhưng không ngăn thử tạo quỹ nháp.
- Các mô tả “chưa deploy/local-only” bên dưới là trạng thái bước trước; chế độ local-preview vẫn giữ nguyên để phát triển. Xem checkpoint Azure owner draft mới nhất.

## Quyết định của Duy

Mỗi người có thể đăng ký làm chủ quỹ và nhận tiền về tài khoản riêng. Không gom tất cả quỹ về BIDV của Duy. Tên/đuôi STK chỉ để nhận diện; liên kết nội bộ dùng ID quỹ, ID kết nối và mã yêu cầu duy nhất.

## Đã triển khai ở Windows

- `/owners`: đăng ký bằng tên đăng nhập/mật khẩu, đăng nhập/đăng xuất, danh sách quỹ của chính người đang đăng nhập và tạo quỹ nháp.
- `/api/owners/[action]`: register, login, session, logout, funds; kiểm tra quyền tại server.
- Database riêng `data/owners.sqlite`; `OWNER_DB_PATH` cho phép đổi vị trí. Từ chối mở database chứa bảng không thuộc module để tránh ghi vào dữ liệu Test/Live cũ.
- Mật khẩu scrypt N=32768/r=8/p=1, salt ngẫu nhiên; session 256-bit chỉ lưu hash, hết hạn sau 8 giờ; cookie HttpOnly/SameSite=Strict. Không trả token trong JSON.
- Mỗi quỹ được gắn chủ sở hữu từ session; bỏ qua ownerId/status/bankVerified do client gửi. Mọi quỹ luôn draft, bankVerified=false, canReceive=false. Không lưu STK hoặc API key trong bước này.
- Mặc định tắt. Chỉ `OWNER_PORTAL_MODE=local-preview` bật preview; API từ chối host ngoài localhost và mutation thiếu/sai Origin. Cookie chưa có Secure vì preview HTTP cục bộ; KHÔNG dùng cấu hình này để public.
- Giới hạn tổng 20 lần gọi register/login trong 15 phút và 20 quỹ/tài khoản. Giới hạn auth chung chỉ phù hợp preview, không phù hợp nhiều người dùng thật.
- Chưa deploy Azure, không đổi webhook, khóa, QR hay pilot BIDV.

## Chạy thử cục bộ

Trong PowerShell tại `D:\Blockchain\relief-transparency`:

```powershell
$env:OWNER_PORTAL_MODE = 'local-preview'
pnpm --filter @relief/web dev --hostname 127.0.0.1 --port 3192
```

Mở `http://127.0.0.1:3192/owners`. Chỉ dùng tài khoản thử nghiệm, mật khẩu riêng không dùng lại từ dịch vụ khác. Hai tài khoản cùng tên quỹ phải có ID khác nhau và không thấy quỹ của nhau. Chưa có khôi phục mật khẩu.

## Các bước bắt buộc tiếp theo

1. Hoàn thiện xác thực cho public: chọn thư viện/provider được duy trì, xác minh email, khôi phục mật khẩu, session Secure HTTPS, giới hạn thử theo tài khoản/IP tin cậy, chống abuse đăng ký và audit. Không biến local-preview thành production bằng cách bỏ guard.
2. Kết nối ngân hàng thuộc từng chủ quỹ: xác minh quyền sở hữu và cơ chế SePay cho nhiều tài khoản/chủ sở hữu. Một tài khoản SePay của Duy không tự động cấp quyền đọc tài khoản của người khác. Không yêu cầu mật khẩu/OTP ngân hàng trên web này.
3. Mỗi kết nối có định danh webhook riêng, secret được mã hóa phía server và quy trình đổi/thu hồi khóa; không để secret trong public env, URL tra cứu, browser storage hoặc log. Không cho chủ quỹ xem/sửa kết nối của người khác.
4. Chỉ kích hoạt tài khoản nhận sau đối chiếu nguồn báo có đã xác thực với tài khoản/VA đã xác minh. Tự khai STK hoặc webhook tự ký không đủ chứng minh tiền thật.
5. Quỹ tham chiếu kết nối đã xác minh. Chốt thông tin nhận tiền cho từng yêu cầu để thay đổi STK sau này không làm chuyển hướng QR cũ.
6. Yêu cầu thanh toán: mã ngẫu nhiên duy nhất, số tiền nguyên VND, tài khoản/VA chính xác, TTL; public response chỉ chứa dữ liệu cần thanh toán. Tách database/state Test và Live.
7. Webhook: HMAC raw bytes + timestamp, bound body, idempotency đúng phạm vi provider/kết nối, exact account+VA+amount+code, transaction atomic. Thiếu/dư tiền, sai mã, đến muộn, trùng báo có đi vào luồng xử lý riêng, không tự nhận sai quỹ.
8. Catalog/QR/donor lookup: quỹ chưa đủ điều kiện không được tạo yêu cầu Live. Polling không đồng nghĩa xác nhận; chỉ nguồn báo có được kiểm chứng mới cập nhật Đã nhận.
9. Kiểm thử ít nhất hai chủ quỹ, hai kết nối, cùng tên/cùng đuôi, webhook gửi chéo, replay, thu hồi session/kết nối, chuyển sai số tiền; xác minh không lộ dữ liệu/secret.
10. Backup/restore, privacy, log redaction, đối soát và vận hành. Nginx Azure hiện chỉ allowlist Test: thiết kế route/auth mới rồi kiểm chứng trước mở public. Pilot riêng vẫn giữ giới hạn và hạn đóng riêng.

## Giới hạn blockchain

VND chuyển trực tiếp về ngân hàng chủ quỹ. Multi-sig trên contract không ngăn họ chuyển tiền ngoài ngân hàng. Webhook là thông tin từ hệ thống ngoài chain; không gọi đó là bằng chứng trustless. Không đổi VND thành rVND hoặc tuyên bố multi-sig kiểm soát ngân hàng.

## Nguồn kỹ thuật tham khảo

- https://nextjs.org/docs/app/guides/authentication (khuyến nghị thư viện auth; kiểm tra authorization tại server)
- https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback

Không commit/push/deploy trong bước này. Không coi module này là tính năng nhận tiền thật đã hoàn thành.
