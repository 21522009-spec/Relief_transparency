# Bằng chứng demo chuyển khoản thật 10.000 ₫

- **Ngày:** 03/12/2026, múi giờ Việt Nam.
- **Luồng thử riêng:** Người dùng tự xác nhận chuyển 10.000 ₫ từ MoMo sang VA BIDV; nguồn MoMo do người dùng xác nhận. Đây không phải tích hợp API MoMo và không phải mở quyên góp thật cho công chúng.
- **Trước khi chuyển:** Trang riêng hiển thị “Đang chờ xác nhận từ SePay”. SePay gửi thông báo thử tới Azure và nhận HTTP 200; thông báo thử không đổi trạng thái.
- **Sau khi chuyển:** Sổ đối soát của phiên ghi thời điểm xác nhận **14:45:40.408** và mã sự kiện SePay dương (khác sự kiện thử). Đã đọc lại trang demo: số tiền hiển thị **10.000 ₫**, trạng thái **“Đã nhận · SePay đã báo có”**, không còn trạng thái chờ. Không có thao tác xác nhận thủ công.
- **Điều kiện xác nhận:** callback HMAC-SHA256 hợp lệ, đúng BIDV, tài khoản chính và VA, chiều tiền vào, số tiền 10.000 ₫ và mã nội dung của phiên. Không ghi trùng lần gửi lại.
- **Phạm vi:** Đây là kiểm thử báo có VND thật, tách biệt khỏi rVND và giải ngân smart contract. Trang công khai Azure vẫn là Test. Không lưu số tài khoản, mã chuyển khoản, mã sự kiện đầy đủ hoặc khóa trong tài liệu này.
