# Bàn giao đồ án Blockchain NT547 cho AI tiếp nhận

**Chủ dự án** Duy · **Mốc demo đã xác nhận** 04/12/2026 · **Môi trường trình bày** Azure HTTPS

Đề tài “Minh bạch quyên góp cứu trợ thiên tai với Multi-sig + Privacy tùy chọn”. Mục tiêu của lần cải tiến tiếp theo là để người không biết blockchain có thể ủng hộ bằng ứng dụng ngân hàng và tự kiểm tra tiền của từng quỹ đã đi đâu.

## 1. Bắt đầu ở đây

> Hãy đọc file này và kiểm tra mã nguồn thực tế. Tóm tắt ngắn phần đã có, phần còn thiếu và rủi ro khi thay đổi sổ tiền thật. Khi Duy yêu cầu triển khai các góp ý, bắt đầu từ lịch sử thu công khai theo quỹ và phiếu ghi nhận. Bảo toàn dữ liệu hiện có, kiểm thử với dữ liệu giả lập và báo rõ kết quả nào đã kiểm tra trên Azure. Giữ giải ngân VND thật ở trạng thái chờ theo quyết định của Duy.

- Thư mục gốc trên máy Duy là `D:\Blockchain\relief-transparency`. Mọi đường dẫn mã nguồn bên dưới tính từ thư mục chứa `pnpm-workspace.yaml`.
- Bản làm việc có file chưa được Git theo dõi. Kiểm tra `git status --short` trước khi sửa. Nếu chỉ nhận bản clone, đối chiếu danh sách file ở mục 6. Không reset hoặc xóa thay đổi của người khác.
- Bản nguồn dùng để viết tài liệu này không có các file checkpoint cũ mà một số cuộc trò chuyện nhắc tới. Có thể bắt đầu trực tiếp từ đây. Kết quả Azure dưới đây là ghi nhận của lần demo trước. Hãy kiểm tra lại website khi cần xác nhận tình trạng hiện tại.
- Duy muốn dùng Azure để trình bày. Có thể chạy kiểm thử cục bộ với dữ liệu giả. Nếu thiếu quyền truy cập, nói rõ bước bị chặn và tiếp tục các việc độc lập. Không yêu cầu Duy dán khóa vào chat.

## 2. Phạm vi đã kiểm chứng

| Phần | Kết quả đã có | Giới hạn cần nói rõ |
|---|---|---|
| VND thật | Ngày 04/12, Duy chuyển 10.000 ₫ theo QR Azure của quỹ Test. SePay báo có, sổ ghi một yêu cầu và một sự kiện confirmed. Web tự hiện “Đã nhận · SePay đã báo có”. Ngày 30/12, trang công khai của quỹ Test hiện 20.000 ₫ · 2 lượt, khớp sổ. | Chỉ quỹ Test của Duy đã được xác minh. Giao dịch riêng ngày 03/12 thuộc luồng thử khác. Không cộng nó vào quỹ hiện tại nếu thiếu căn cứ đối soát. |
| Lịch sử công khai | `/funds`, trang chi tiết quỹ và phiếu `/receipts/PG…` chạy trên Azure, đọc được khi chưa đăng nhập. Phiếu chỉ có trường công khai. | Phiếu do website tạo, không phải chứng từ ngân hàng. Chưa đủ dữ liệu tiền chi nên không hiện số dư. |
| Chủ quỹ | Đăng ký, đăng nhập, đăng xuất, tạo quỹ nháp và đối soát khoản chờ (ghi nhận hoặc không thuộc quỹ, bắt buộc ghi chú, không sửa được). | Việc mở nhận tiền cần xác minh đúng chủ quỹ và kết nối ngân hàng. Không dùng tài khoản Duy làm đích nhận cho quỹ khác. Website chưa có chức năng lấy lại mật khẩu. |
| Ghi dấu thời gian | Từ 30/12/2026 tác vụ chạy ngầm mỗi 10 phút, ghi gốc Merkle của phiếu và quyết định đối soát lên hợp đồng `ReliefAnchor` trên Sepolia. Lô 1 đã kiểm chứng: gốc trên chuỗi khớp API, tính lại lá và bằng chứng Merkle đều đúng. | Chỉ chứng minh dữ liệu đã tồn tại và không bị sửa sau thời điểm ghi, không chứng minh tiền thật đã chuyển. Sepolia là mạng thử; ETH trả phí không có giá trị. |
| Hợp đồng đa chữ ký (Hardhat) | Hardhat 31337, campaign 7, proposal 1, ngưỡng 3/5 và Groth16. Giải ngân thành công 100.000.000 rVND thử nghiệm. | Không còn hiển thị trên web từ 30/12/2026; bản ghi nằm ở `packages/contracts/evidence/`. Không có liên kết tự động giữa tiền VND và giao dịch rVND này. |
| Chi VND | Azure: trang quy trình và trạng thái chờ. Cục bộ, chỉ với dữ liệu giả: đề nghị chi, duyệt 3/5, chứng từ đã che kèm SHA-256, khớp tiền ra, nhập sao kê, đính chính (mục 5). | Tắt cứng trên Azure (`public-draft`, không có biến `DISBURSEMENT_*`). Chưa có 5 người duyệt. Phê duyệt trên web không khóa được tài khoản ngân hàng. |

**Các nguồn dữ liệu phải tách riêng:** sổ VND thật (`live-donations.sqlite`), sổ ghi dấu (`anchors.sqlite` và hợp đồng trên Sepolia, chỉ chép dữ liệu công khai từ sổ thật), sổ giải ngân mô phỏng (chỉ chạy cục bộ) và bằng chứng rVND trên Hardhat. Tiền thật đi trực tiếp vào tài khoản ngân hàng chủ quỹ; website không giữ tiền. Chữ ký trên hợp đồng ReliefTreasury chỉ kiểm soát token thử nghiệm. SePay đang dùng để nhận báo có. Chưa tích hợp API MoMo hay dịch vụ tự chuyển tiền ra.

## 3. Kịch bản demo Azure khoảng 5 phút

Website chỉ còn phần sản phẩm, có bốn mục: Khám phá quỹ, Quản lý quỹ, Giải ngân, Hướng dẫn. Blockchain chạy ngầm, người dùng chỉ thấy một dòng thời gian dưới mỗi phiếu. Mở bằng trình duyệt chưa đăng nhập, khổ điện thoại nếu được. Số liệu ghi ở đây là lúc viết (30/12/2026), kiểm tra lại trước buổi trình bày.

1. **0:00–0:40 Khám phá quỹ.** Mở [trang chủ](https://relief-transparency-demo.eastasia.cloudapp.azure.com/), trang này tự chuyển tới [Khám phá quỹ](https://relief-transparency-demo.eastasia.cloudapp.azure.com/funds). Giới thiệu: ủng hộ bằng app ngân hàng, không cần ví hay tài khoản; chỉ quỹ đã xác minh tài khoản nhận tiền mới hiện ở đây. Chỉ vào quỹ Test: người tổ chức Duy, đã nhận 20.000 ₫ · 2 lượt.
2. **0:40–1:50 Ủng hộ.** Bấm **Ủng hộ** ở quỹ Test, trang chi tiết quỹ mở ngay phần ủng hộ. Kiểm tra BIDV, tài khoản đuôi 2003 và tên người nhận, đánh dấu ô **Tôi đã kiểm tra tên quỹ và người nhận tiền**, bấm **Hiện mã QR để chuyển khoản**. Bấm nút này là tạo một yêu cầu ủng hộ thật (chưa trừ tiền), nên chỉ bấm khi định chiếu QR. Nhấn mạnh: người ủng hộ tự nhập số tiền trong app, website không giữ tiền và không tự trừ tiền. Có thể dừng ở màn hình QR. Nếu Duy muốn chuyển thật, Duy tự xác nhận một lần trong app; trang tự báo khi quỹ nhận được tiền. Nếu app báo thành công mà trang còn chờ, không chuyển lại. Không chiếu đường dẫn tra cứu riêng (có mã riêng trong địa chỉ).
3. **1:50–2:50 Lịch sử công khai và phiếu ghi nhận.** Mở [chi tiết quỹ Test](https://relief-transparency-demo.eastasia.cloudapp.azure.com/funds/99e860fe-50a0-4439-95bd-beefb6217842): tổng đã nhận, số lượt, danh sách **Các khoản đã nhận** kèm mã phiếu. Mục **Tiền chi ra** nói rõ website chưa đủ dữ liệu chi nên không hiện số dư. Mở [phiếu PG62E275B7B09616ED](https://relief-transparency-demo.eastasia.cloudapp.azure.com/receipts/PG62E275B7B09616ED): phiếu không có tên, số tài khoản hay nội dung chuyển khoản của người gửi, và ghi rõ không phải chứng từ ngân hàng. Chỉ vào dòng **Đã ghi dấu thời gian lên blockchain lúc …**, bấm **Xem trên Etherscan** để mở [giao dịch trên Sepolia](https://sepolia.etherscan.io/tx/0x7da0438d77d87a7225679c5d8d406f34b222df13dda21ad4faac68aa72bfe67e) của [hợp đồng ReliefAnchor](https://sepolia.etherscan.io/address/0xa222ab62470c57cae0095def02691bb57612e0b2). Giải thích: cứ 10 phút, máy chủ gom các phiếu mới thành một gốc Merkle và ghi lên chuỗi; sau đó không ai sửa được phiếu mà không bị phát hiện. Phiếu vừa chuyển trong buổi demo sẽ hiện “Đang chờ ghi dấu…” tới khoảng 20 phút, nên dùng phiếu cũ để minh họa.
4. **2:50–3:50 Quản lý quỹ.** Mở [Quản lý quỹ](https://relief-transparency-demo.eastasia.cloudapp.azure.com/owners). Duy tự đăng nhập, không chiếu mật khẩu. Minh họa **Quỹ của tôi** (quỹ nháp chưa nhận tiền, quỹ đã xác minh mới mở nhận ủng hộ), **Khoản chờ đối soát** (chủ quỹ chọn **Ghi nhận cho quỹ** hoặc **Không thuộc quỹ**, bắt buộc ghi chú, không sửa được về sau; khoản ghi nhận có phiếu riêng, cũng được ghi dấu) và **Tiền ra**. Trước khi chiếu, xem lại màn hình không có tên người gửi hay nội dung chuyển khoản gốc.
5. **3:50–4:30 Giải ngân.** Mở [Giải ngân](https://relief-transparency-demo.eastasia.cloudapp.azure.com/disbursements). Trình bày quy trình đã thống nhất: chủ quỹ lập đề nghị, 3 trong 5 người duyệt cùng một nội dung, chủ tài khoản tự chuyển bằng app, đăng chứng từ đã che kèm SHA-256. Trang hiện **Chờ cấu hình người phê duyệt** vì chưa có đủ 5 người duyệt; chức năng chi tiền chưa mở. Nói rõ giới hạn: phê duyệt trên web không khóa được tài khoản ngân hàng cá nhân.
6. **4:30–5:00 Kết.** Mở [Hướng dẫn](https://relief-transparency-demo.eastasia.cloudapp.azure.com/huong-dan) để cho thấy người không rành công nghệ tự làm theo được. Nêu giới hạn: ghi dấu chứng minh dữ liệu đã tồn tại và không bị sửa sau thời điểm đó, không chứng minh tiền thật đã chuyển; Sepolia là mạng thử, ETH dùng trả phí không có giá trị và không phải VND. Kết thúc bằng các hướng tiếp theo trong mục 4.

Nếu được hỏi về đa chữ ký và ZKP (phần hợp đồng ReliefTreasury, không còn trên web): mở `packages/contracts/evidence/blockchain-evidence.json` hoặc chạy `pnpm --filter @relief/contracts test:unit` trên máy. Bản ghi Hardhat 31337: quỹ 100 triệu rVND thử nghiệm, hai chữ ký bị từ chối, đủ ba chữ ký nhưng sửa số tiền bị từ chối, đủ ba chữ ký và proof hợp lệ mới giải ngân; mã giao dịch giải ngân `0x64417632c40623787429b2023c2cc4e4c6a5cde930fdf7294984496502a9e48c`. Phiên Hardhat riêng không tra cứu được trên Etherscan, và rVND không liên quan tới tiền VND thật. Không chạy lại script xuất chỉ để xem vì nó ghi đè bằng chứng.

## 4. Góp ý sau buổi trình bày và thứ tự đề xuất

Các ô dưới đây là danh sách góp ý gốc, giữ nguyên để đối chiếu; trạng thái thực tế nằm trong các đoạn **Tiến độ** bên dưới mỗi ưu tiên. “Ba trang” được hiểu là ba khu vực chức năng chính. Theo góp ý của thầy, sản phẩm phải dùng được với người không rành công nghệ: từ 30/12/2026 website bỏ hẳn các trang kỹ thuật và phần mô phỏng, blockchain chạy ngầm, người dùng chỉ thấy một dòng ghi dấu thời gian dưới mỗi phiếu. Đường dẫn cũ `/donate` vẫn mở để các liên kết tra cứu riêng đã gửi trước đó còn dùng được.

### Ưu tiên 1 — Lịch sử quyên góp và phiếu ghi nhận công khai

- [ ] Tạo liên kết công khai ổn định cho từng quỹ bằng mã quỹ. Hai quỹ cùng tên hoặc trùng đuôi tài khoản vẫn phải tách biệt. Không cần đăng nhập để đọc.
- [ ] Hiện tổng đã nhận, số lượt, thời gian xác nhận, số tiền, mã phiếu công khai và trạng thái. Chỉ tính báo có hợp lệ một lần. Giữ khoản 10.000 ₫ đã xác nhận nếu còn trong sổ. Không chèn giao dịch mẫu vào sổ thật.
- [ ] Tạo phiếu ghi nhận của website cho từng khoản đã đối soát, có thể xem và in. Dùng mã công khai riêng, không dùng token tra cứu, mã chuyển khoản hay mã giao dịch ngân hàng làm khóa truy cập công khai.
- [ ] Chỉ trả về trường công khai từ máy chủ. Không đưa tên người gửi, số tài khoản đầy đủ, thông tin liên hệ, nội dung chuyển khoản gốc, dữ liệu webhook hay bí mật lên trang hoặc API.
- [ ] Phân biệt phiếu do web tạo với chứng từ ngân hàng. Nếu đăng file, công bố bản đã che thông tin cùng SHA-256 của chính file đó. Hash chỉ kiểm tra tính toàn vẹn.
- [ ] Khi chưa có dữ liệu tiền ra đầy đủ, hiện “Chưa đủ dữ liệu đối soát chi”. Không suy ra đã chi 0 ₫ hoặc số dư khả dụng bằng toàn bộ tiền thu.

**Kiểm thử đạt** khi người ẩn danh tra được phiếu đúng quỹ, tổng khớp sổ confirmed, yêu cầu đang chờ không được cộng và webhook gửi lại không tạo phiếu thứ hai.

> **Tiến độ 30/12/2026: đã gộp vào `main` và chạy trên Azure** (từ bản `2026-12-30-public-history`, nay là `2026-12-30-anchor`). Đã có `/funds/<mã quỹ>`, `/receipts/PG…`, API `/api/live/public/...`, cột `receipt_id` và `received_amount` (schema v1, bản cũ vẫn chạy được trên sổ đã cập nhật), liên kết từ màn hình QR. Test `live-public.test.ts` phủ bốn điều kiện trên, trường công khai và cập nhật sổ cũ. Chứng từ đã che kèm SHA-256 mới có ở phần giải ngân mô phỏng cục bộ (mục 5), chưa có trên Azure. Từ 30/12/2026 mỗi phiếu còn có dòng ghi dấu thời gian trên Sepolia kèm liên kết Etherscan. Triển khai bằng `deploy/install-public-history.py`, sau đó `deploy/install-anchor-release.py`.

### Ưu tiên 2 — Người ủng hộ nhập số tiền trong app ngân hàng

Luồng mong muốn là chọn quỹ → bấm Ủng hộ → thấy QR → nhập tiền trong app → chuyển → xem số tiền thực nhận.

- [ ] Kiểm tra tài liệu SePay/VietQR hiện hành và thử QR không ấn định tiền với app dùng để demo. Mỗi lượt có mã tham chiếu riêng. Giữ đúng tài khoản, VA và nội dung nhận diện. Hỗ trợ tải QR khi dùng cùng điện thoại.
- [ ] Sửa cả giao diện, API, sổ và xử lý báo có. Bản cũ yêu cầu amount trước khi tạo QR, lưu amount bắt buộc và so khớp số tiền. Không chỉ bỏ ô nhập hoặc dùng 0 làm số tiền giả.
- [ ] Đề xuất tách yêu cầu QR và khoản tiền thực nhận. Giữ khả năng xử lý QR cũ còn hạn theo quy tắc cũ. Sao lưu trước khi đổi cấu trúc dữ liệu và thử phục hồi trên bản sao.
- [ ] Lấy số nguyên VND dương từ thông báo hợp lệ. Giữ kiểm tra chữ ký HMAC, thời gian, ngân hàng, tài khoản, VA, chiều tiền vào, mã tham chiếu và chống ghi trùng.
- [ ] Phân biệt gửi lại cùng sự kiện với hai giao dịch thật khác nhau dùng cùng mã. Lưu khoản thứ hai để đối soát nếu chưa thể phân bổ. Không bỏ qua tiền đến muộn, sai mã hoặc không rõ quỹ. Không tự cộng khi chưa xác định được nguồn.
- [ ] Kiểm thử mất mạng, tải lại, trùng sự kiện, hai khoản khác nhau, sai VA, quá hạn và trường hợp app sửa nội dung. Chỉ nói đã kiểm chứng tiền thật sau khi đối chiếu cả báo có, sổ và giao diện.

> **Tiến độ 30/12/2026: đã gộp vào `main` và chạy trên Azure.** Phần xử lý đã kiểm tra bằng dữ liệu giả; tài liệu này chưa ghi nhận kết quả quét QR không có số tiền bằng app ngân hàng thật. QR mới không có `amount` (theo tài liệu SePay, người chuyển tự nhập), hạn 24 giờ, có nút tải ảnh QR và chép thông tin để nhập tay. Sổ schema v2: `amount_mode` fixed/open, `live_events` lưu số tiền và chiều tiền của mọi báo có; QR cũ giữ quy tắc khớp đúng số tiền. Mã nội dung nhận cả chữ thường, hai mã trong một giao dịch thì không đoán. Khoản thứ hai cùng mã, sai VA, đến muộn được lưu kèm số tiền nhưng không cộng. Tiền ra ghi `outgoing`. Test: `live-open-amount.test.ts`. Màn hình đối soát khoản chưa khớp đã có (Ưu tiên 3). Còn lại: Duy quét thử một QR không có số tiền bằng app ngân hàng thật và đối chiếu báo có, sổ và giao diện trước khi nói là đã kiểm chứng.

### Ưu tiên 3 — Ba trang dễ dùng trên điện thoại

| Trang đề xuất | Nội dung chính |
|---|---|
| Khám phá quỹ | Tên, mục đích, người tổ chức, trạng thái xác minh và nút Ủng hộ. |
| Chi tiết quỹ và minh bạch | QR lớn, người nhận, lịch sử thu–chi, tra cứu phiếu, chứng từ và thời điểm đối soát gần nhất. |
| Quản lý quỹ | Đăng nhập, quản lý quỹ, khoản chờ đối soát, đề nghị chi và phê duyệt theo quyền. |

- [x] ~~Đưa thuật ngữ hash, block, proof vào “Xem bằng chứng kỹ thuật”.~~ Thay bằng quyết định 30/12/2026: bỏ hẳn trang kỹ thuật, chỉ giữ một dòng ghi dấu thời gian dưới phiếu.
- [x] ~~Phân biệt mô phỏng và tiền thật ngay trước khi hiện QR.~~ Website không còn phần mô phỏng; trước khi hiện QR, người ủng hộ đánh dấu đã kiểm tra tên quỹ và người nhận.
- [ ] Dùng tiếng Việt dễ hiểu, chữ đủ lớn, nút dễ bấm. Kiểm tra màn hình nhỏ, trạng thái trống, lỗi mạng và đường dẫn chia sẻ.
- [ ] Cập nhật danh sách đường dẫn Nginx cho trang và API mới. Kiểm tra lại từ Azure bằng phiên chưa đăng nhập. Giữ trang quản trị nội bộ và RPC Hardhat ngoài phạm vi công khai.

> **Tiến độ 30/12/2026: đã gộp vào `main` và chạy trên Azure.** Khám phá quỹ `/funds` (chỉ quỹ đã xác minh, có mục đích, người tổ chức, tổng đã nhận, nút Ủng hộ). Chi tiết quỹ `/funds/<mã>` có QR ủng hộ ngay trong trang, lịch sử thu, tra cứu phiếu, tiền chi “chưa đủ dữ liệu” (phần bằng chứng kỹ thuật thu gọn đã gỡ ngày 30/12/2026). Quản lý quỹ `/owners` có mục Chờ đối soát: chủ quỹ ghi nhận hoặc đánh dấu không thuộc quỹ, bắt buộc ghi chú (chỉ chủ quỹ thấy), quyết định không sửa được; khoản ghi nhận có phiếu riêng, hiện công khai với nhãn “Chủ quỹ đối soát”. Sổ schema v3 (chỉ thêm cột). Trên Azure tiền ra chỉ hiển thị; đối chiếu với đề nghị chi mới chạy cục bộ (mục 5). Đề nghị chi và phê duyệt vẫn ở trạng thái chờ theo quyết định của Duy. Điều hướng từ 30/12/2026: Khám phá quỹ, Quản lý quỹ, Giải ngân, Hướng dẫn; `/` chuyển tới `/funds`; `/transparency`, `/admin/payments` và các API `/api/fiat/*` đã gỡ và bị Nginx chặn. Nginx: `deploy/install-public-history.py` mở thêm `/funds`, API danh sách quỹ và `reconciliation`/`reconcile` của chủ quỹ. Test: `live-reconcile.test.ts`.

## 5. Bài toán tiền chi từ tài khoản cá nhân

**Duy đã chọn tự chuyển qua app sau khi đủ duyệt và đăng chứng từ đã che thông tin.** Duy yêu cầu giữ chức năng chi thật ở trạng thái chờ vì chưa có nhóm 5 người. Có thể phát triển và kiểm thử bằng dữ liệu giả. Không tự cấp quyền hoặc duyệt thay.

Đề xuất dùng tài khoản chuyên biệt cho một quỹ. VA nhận tiền chưa đủ để kết luận hệ thống nhìn thấy mọi khoản chi từ tài khoản chính. Nếu có giao dịch sinh hoạt cá nhân, không tự quy chúng vào quỹ hoặc công khai sao kê cá nhân.

| Trạng thái đề xuất | Căn cứ |
|---|---|
| Chờ duyệt | Đề nghị có quỹ, người nhận, mục đích, số tiền và thời hạn. |
| Đã duyệt, chờ chuyển | Ít nhất 3 người khác nhau trong nhóm 5 người có quyền duyệt cùng nội dung. Sửa nội dung phải duyệt lại. |
| Người chuyển đã báo chi | Chủ tài khoản khai đã chuyển và cung cấp chứng từ. Chưa có xác minh độc lập. |
| Đã đối soát | Có giao dịch tiền ra khớp đề nghị. Hiển thị nguồn và thời điểm kiểm tra. |
| Cần giải trình | Có tiền ra chưa khớp đề nghị, sai số tiền hoặc thiếu căn cứ. Không tự hợp thức hóa. |

> **Tiến độ 30/12/2026, bước A (mô phỏng, chưa lên Azure):** đề nghị chi và duyệt 3/5 chạy cục bộ bằng dữ liệu giả, tắt cứng ở `public-draft`. Bước B (chứng từ đã che kèm SHA-256, cũng chỉ mô phỏng) đã có. Bước C (khớp tiền ra theo báo nợ với đề nghị, “Đã đối soát” hoặc “Cần giải trình”, chỉ mô phỏng) đã có. Nhập sao kê BIDV dạng .xlsx hoặc CSV, dùng khi SePay không báo tiền ra (chỉ mô phỏng), đã có. Đính chính phân loại tiền ra (giữ bản cũ, lý do công khai, tối đa 3 lần) đã có. Trang hướng dẫn sử dụng cho người ủng hộ, chủ quỹ và người duyệt ở `/huong-dan` (`apps/web/src/app/huong-dan/page.tsx`); khi đổi tên nút trong ứng dụng phải sửa cả trang này. **Đã lên Azure ngày 30/12/2026, bản `2026-12-30-guide`** (cài bằng `deploy/install-guide-release.py`, bản trước là `2026-12-30-public-history`). Nginx chỉ mở thêm `GET /huong-dan`. Trên Azure, giải ngân vẫn tắt (`public-draft`, không có biến `DISBURSEMENT_*`): `/disbursements` hiện “Chờ cấu hình người phê duyệt”, `/api/owners/disbursements` trả 404. Sổ tiền thật vẫn ở schema v3, có bản sao lưu `live-donations.2026-12-30-guide.backup.sqlite`; kiểm tra bằng phiên chưa đăng nhập: quỹ Test vẫn 20.000 ₫ · 2 lượt. Phần đề nghị chi, chứng từ, sao kê và đính chính chỉ chạy cục bộ ở chế độ mô phỏng. Chi tiết và phần còn thiếu ở [vnd-disbursement-next.md](vnd-disbursement-next.md).

- [ ] Kiểm tra quyền đọc tiền ra của chính kết nối BIDV đang dùng. Nếu chưa hỗ trợ, thiết kế nhập sao kê có kiểm tra trùng, người rà soát, khoảng thời gian bao phủ và nhãn thủ công. Không tuyên bố phát hiện mọi khoản chi khi dữ liệu chưa đầy đủ.
- [ ] Phân biệt việc tiền đã rời tài khoản với việc chi được phê duyệt. Khi đã xác minh tiền ra thuộc quỹ, phản ánh nó vào sổ đúng một lần kể cả khi cần giải trình. Công khai riêng khoản chưa giải trình, tránh trừ hai lần sau khi khớp đề nghị.
- [ ] Tách số đã cam kết cho đề nghị khỏi số thực chi. Chỉ công bố số dư theo sổ khi đủ dữ liệu đầu kỳ và thu–chi. Nêu phạm vi và thời điểm đối soát.
- [ ] Kiểm tra phân quyền phía máy chủ, duyệt trùng, ghi đồng thời, sửa sau duyệt, chi vượt nguồn và tải file trước quorum. Bổ sung tình huống thông đồng nội bộ, lộ khóa, giả chứng từ và chi ngoài hệ thống vào threat model.

Xem thêm [kế hoạch giải ngân VND](vnd-disbursement-next.md). Phê duyệt trên website không thể ngăn người có quyền ngân hàng chuyển tiền trực tiếp ngoài hệ thống.

## 6. Bản đồ mã nguồn

| Nơi đọc | Nội dung |
|---|---|
| [Yêu cầu](requirements.md), [kiến trúc](architecture.md), [mô hình đe dọa](threat-model.md) | Phạm vi học thuật và bảo mật. Đối chiếu tài liệu cũ với mã hiện tại. |
| [Luồng nhận thật](../apps/web/src/lib/live-donations.ts), [API](../apps/web/src/lib/live-api.ts), [kiểm thử](../apps/web/src/lib/live-donations.test.ts) | Sổ SQLite, tạo QR, xác thực và đối soát webhook. Bắt đầu đọc từ đây. |
| [Khám phá quỹ](../apps/web/src/app/funds/page.tsx), [chi tiết quỹ](../apps/web/src/app/funds/[fundId]/page.tsx), [màn hình QR](../apps/web/src/app/donate/live-funds.tsx), [điều hướng](../apps/web/src/app/app-navigation.tsx), [hướng dẫn](../apps/web/src/app/huong-dan/page.tsx) | Các trang người ủng hộ thấy, trạng thái tra cứu và bố cục. Đổi tên nút thì sửa cả trang hướng dẫn. |
| [Chủ quỹ](../apps/web/src/lib/owner-store.ts), [xác thực](../apps/web/src/lib/owner-api.ts), [giao diện](../apps/web/src/app/owners/portal.tsx) | Phiên đăng nhập và quyền sở hữu quỹ. |
| [Phiếu ghi nhận](../apps/web/src/app/receipts/[receiptId]/page.tsx), [chi VND](../apps/web/src/app/disbursements/page.tsx), [giải ngân mô phỏng](../apps/web/src/lib/disbursement-store.ts) | Phiếu công khai, trang giải ngân đang chờ cấu hình và phần đề nghị chi chỉ chạy cục bộ. |
| [Ghi dấu](../apps/web/src/lib/anchor-core.ts), [tác vụ chạy ngầm](../apps/web/scripts/anchor-job.mjs), [hợp đồng ReliefAnchor](../packages/contracts/contracts/ReliefAnchor.sol), [kiểm thử](../apps/web/src/lib/anchor.test.ts) | Chuỗi hash, gốc Merkle và ghi lên Sepolia; dòng thời gian dưới phiếu. |
| [Hợp đồng ReliefTreasury](../packages/contracts/contracts/ReliefTreasury.sol), [circuits](../packages/circuits/), [xuất bằng chứng](../scripts/export-blockchain-evidence.cjs), [bằng chứng đã xuất](../packages/contracts/evidence/) | Multi-sig, ZKP, dữ liệu thử nghiệm và biên nhận trên Hardhat; không còn hiển thị trên web. |
| [Triển khai](../deploy/), [kết nối nhiều chủ quỹ](multi-owner-rollout.md) | Cấu hình triển khai và giới hạn hiện tại. Các script cài đặt cũ có đường dẫn cố định, cần đọc trước khi chạy. |

## 7. Kiểm tra và bàn giao thay đổi

Dùng Node.js từ 24.11.1 và pnpm 10.26.1 theo package.json. Chạy tại thư mục gốc. Khi làm circuits, kiểm tra thêm Circom 2 và hướng dẫn trong README.

```powershell
git status --short
pnpm install --frozen-lockfile
pnpm --filter @relief/web test
pnpm --filter @relief/web typecheck
pnpm --filter @relief/web lint
pnpm --filter @relief/web build
```

Nếu sửa hợp đồng hoặc ZKP, chạy thêm `pnpm test:contracts`, `pnpm compile:circuits`, `pnpm test:snarkjs` và bộ kiểm thử liên quan. Lần chạy gần nhất (30/12/2026, sau khi gỡ luồng mô phỏng) ghi nhận 31 test web và 3 test Nginx (`node --test deploy/render-nginx.test.mjs`) đạt; test relay webhook đã gỡ cùng relay. Đây là mốc lịch sử, hãy báo kết quả mới khi tự chạy.

- Azure dùng Ubuntu, Nginx HTTPS, Next.js và dịch vụ `relief-test.service`. Quản trị qua Tailscale/SSH. Kiểm tra đích thật của `/srv/relief/current` trước khi cập nhật. Thứ tự các bản đã cài: `2026-12-04-public-evidence-nav` → `2026-12-30-public-history` → `2026-12-30-guide` → `2026-12-30-anchor` → `2026-12-30-product` (đang chạy, xem dòng dưới); các bản cũ vẫn giữ trên máy. Khi cài `2026-12-30-public-history`, sổ thật lên schema v3, có `.pre-v1/2/3.bak` và bản sao `live-donations.2026-12-30-public-history.backup.sqlite`. Nginx chặn mọi `%` trong đường dẫn, nên file JS của trang động `[fundId]`/`[receiptId]` phải được mở riêng bằng `deploy/allow-route-chunks.py` (đã chạy). Kiểm tra từ phiên chưa đăng nhập sau bản đó: `/funds` và trang quỹ hiện 20.000 ₫ / 2 lượt khớp sổ, phiếu PG mở được, tra cứu bằng mã RF trả 404, API đối soát trả 401, đường dẫn cũ vẫn mở, khổ 375 px không tràn ngang. Khi dựng giao diện công khai, đặt `OWNER_PORTAL_MODE=public-draft` ngay lúc build.
- **Bản đang chạy từ 30/12/2026 là `2026-12-30-product`** (commit `9345aa3`, cài bằng `deploy/install-anchor-release.py`, bản trước `2026-12-30-anchor` từ commit `be9291d`). Sao lưu sổ khi cài: `live-donations.2026-12-30-product.backup.sqlite` (orders/events 3/2, schema 3). Kiểm tra từ phiên chưa đăng nhập: các trang trả 200, các đường dẫn đã gỡ trả 404, quỹ Test 20.000 ₫ · 2 lượt, phiếu `PG62E275B7B09616ED` còn dòng ghi dấu; tác vụ ghi dấu chạy từ bản mới. `/` chuyển tới `/funds` (dòng `location = / { return 302 /funds; }` trong `/etc/nginx/conf.d/relief-donor-https.conf`, trước đó là `/donate`; quy tắc này chỉ có trên máy ảo, không có trong repo).
- **Swap:** máy ảo chỉ có 887 MiB RAM; build Next.js không có swap làm máy treo (đã xảy ra hai lần ngày 30/12/2026). File `/swap-relief` (2 GB) nay có dòng `/swap-relief none swap sw 0 0` trong `/etc/fstab` nên tự bật sau khi khởi động. Trước khi build trên máy ảo, kiểm tra `free -h` có Swap 2.0Gi; build bằng `pnpm --filter @relief/web exec next build --no-lint` với `NODE_OPTIONS=--max-old-space-size=1536 OWNER_PORTAL_MODE=public-draft`.
- Từ bản `2026-12-30-anchor`, website chỉ còn phần sản phẩm (ứng dụng chuyển `/` tới `/funds`, nhưng tới khi sửa Nginx như trên, người dùng vẫn bị chuyển tới `/donate`); `/transparency`, `/admin/payments`, `/blockchain-evidence.json` trả 404 và đã gỡ khỏi Nginx. Sao lưu sổ: `live-donations.2026-12-30-anchor.backup.sqlite` (orders/events 3/2, schema 3). Giải ngân vẫn tắt. Lần cài tới dùng lại `deploy/install-anchor-release.py` với tên bản mới; script kiểm tra cấu hình đã có chứ không ghi đè.
- **Ghi dấu thời gian chạy ngầm trên Sepolia** (chain 11155111). Hợp đồng `ReliefAnchor` `0xa222ab62470c57cae0095def02691bb57612e0b2`, khối triển khai 12441193; lô 1 (2 mục) ở khối 12441195. `relief-anchor.timer` chạy `relief-anchor.service` mỗi 10 phút dưới user `relief`; tác vụ chỉ đọc sổ thật và chỉ ghi `/var/lib/relief/anchors.sqlite`. Dưới mỗi phiếu có một dòng thời gian kèm liên kết Etherscan; API phiếu trả thêm bằng chứng Merkle. **Không xóa hay tạo lại `anchors.sqlite`, không triển khai hợp đồng mới**: hợp đồng chỉ nhận lô liền kề tiếp theo. `/etc/relief` giữ 750 root:root; khóa, URL RPC và file kết nối được systemd đưa vào bằng `LoadCredential` (drop-in `relief-anchor.service.d/20-credentials.conf`), user `relief` không cần quyền đọc `/etc/relief`. Ghi dấu chỉ chứng minh dữ liệu đã tồn tại và không bị sửa sau thời điểm đó, không chứng minh tiền thật đã chuyển; ETH thử trên Sepolia không có giá trị và không phải VND.
- **Đã gỡ luồng ủng hộ mô phỏng khỏi mã** (`/api/fiat/*`, `/api/webhooks/sepay`, `fiat-store`, `fiat-payment`, `sepay`, `vietqr`, `fiat-ui`, relay webhook và test đi kèm). Giữ `fiat-security`, `fiat-config`, `fiat-error` vì luồng thật dùng chung. Trên Azure, đóng các đường dẫn này ở Nginx bằng `deploy/close-simulation-routes.py` (chạy thử trước, rồi `--apply`). `docs/archive/sepay-integration.md` và `docs/archive/sepay-test-checklist.md` mô tả luồng mô phỏng cũ, không còn đúng với mã; các tài liệu lịch sử khác cũng nằm trong `docs/archive/`.
- Các sổ SQLite trong `/var/lib/relief/` gồm `owners.sqlite`, `live-donations.sqlite`, `anchors.sqlite` (sổ ghi dấu, không xóa) và `test.sqlite` (sổ của luồng mô phỏng cũ, mã không còn dùng; giữ nguyên, chỉ xóa khi Duy quyết định). Không đưa dữ liệu thật vào bộ test, kho Git hay ZIP bàn giao. Bảo toàn khóa và cấu hình riêng trên máy chủ. Không chạy lại script tạo khóa khi chỉ sửa giao diện.
- Sau triển khai, kiểm tra trang công khai, quyền truy cập chéo quỹ, đường dẫn cũ, khả năng tra cứu và số liệu trước/sau. Không tạo báo có giả trên hệ thống thật. Nếu có lỗi, giữ bằng chứng, phục hồi phiên bản tương thích và tránh ghi đè các giao dịch mới.
- Khi bàn giao, nêu file đã sửa, test đã chạy, bản nào đã lên Azure, phần nào mới kiểm tra cục bộ và việc còn thiếu. Nếu gần hết hạn mức, lưu tiến độ và bước tiếp theo. Không đưa mật khẩu, khóa, cookie, mã tra cứu riêng hay ảnh chưa che dữ liệu vào tài liệu.
