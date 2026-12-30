# Demo nhiều đợt quyên góp (Test)

- Tại `/admin/payments` trên localhost, nhập khóa quản trị **Test** đã cấu hình. Tạo đợt bằng tên, ngân hàng, tên chủ tài khoản giả và số dạng `TEST-11003456`. Không nhập tên hoặc số tài khoản thật.
- Tạo thêm một đợt giống tên với `TEST-22003456`: cả hai có đuôi 3456, nhưng hệ thống xác định đợt bằng ID riêng. Cùng một tài khoản Test không đăng ký hai lần trong cùng ngân hàng.
- Mở đợt từ liên kết quản trị hoặc chọn trong `/donate`, nhập 10.000 đồng, bấm tạo và lưu mã tra cứu. QR mới chứa dữ liệu `relief-demo`, không phải QR thanh toán ngân hàng.
- Trong bảng quản trị, dùng “Mô phỏng ngân hàng báo có”. Dùng cùng số tiền và mã nội dung nhưng nhập tài khoản của đợt thứ hai: yêu cầu phải vẫn ở trạng thái chờ. Nhập đúng tài khoản và số tiền: yêu cầu trở thành “Đã xác nhận mô phỏng”. Tra cứu lại và đối chiếu tổng của hai đợt.
- Quyên góp VND mô phỏng không đụng đến blockchain rVND. Đợt mặc định vẫn giữ luồng cũ; các đợt tự tạo không đối soát qua SePay. Chưa có chủ tài khoản thật, kết nối ngân hàng, thanh toán hoặc nhận tiền thật. Nginx candidate chỉ cho phép thêm catalog và thống kê Test, không mở các chức năng quản trị; không tự áp dụng lên Azure.
