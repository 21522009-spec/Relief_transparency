# Minh bạch quyên góp cứu trợ thiên tai với Multi-sig + Privacy tùy chọn

Đồ án cuối kỳ môn **NT547**. Website cho phép người dân ủng hộ quỹ cứu trợ bằng ứng dụng ngân hàng, không cần ví điện tử hay hiểu biết về blockchain, rồi xem công khai từng khoản quỹ đã nhận. Mỗi phiếu ghi nhận được ghi dấu thời gian lên blockchain để không ai sửa được về sau. Phần giải ngân được thiết kế theo ví đa chữ ký 3/5 và bằng chứng không tiết lộ (ZKP) cho danh sách người nhận.

- **Website đang chạy:** https://relief-transparency-demo.eastasia.cloudapp.azure.com
- **Hợp đồng ghi dấu trên Sepolia:** [`0xa222ab62470c57cae0095def02691bb57612e0b2`](https://sepolia.etherscan.io/address/0xa222ab62470c57cae0095def02691bb57612e0b2)
- **Ví dụ phiếu đã ghi dấu:** [PG62E275B7B09616ED](https://relief-transparency-demo.eastasia.cloudapp.azure.com/receipts/PG62E275B7B09616ED) · [giao dịch trên Etherscan](https://sepolia.etherscan.io/tx/0x7da0438d77d87a7225679c5d8d406f34b222df13dda21ad4faac68aa72bfe67e)

## Mục lục

1. [Thành viên](#1-thành-viên)
2. [Bài toán](#2-bài-toán)
3. [Giải pháp](#3-giải-pháp)
4. [Kiến trúc](#4-kiến-trúc)
5. [Cài đặt và chạy](#5-cài-đặt-và-chạy)
6. [Kết quả đạt được](#6-kết-quả-đạt-được)
7. [Giới hạn](#7-giới-hạn)
8. [Tài liệu thêm](#8-tài-liệu-thêm)

## 1. Thành viên

| Họ tên | MSSV | Công việc |
|---|---|---|
| Thái Đặng Duy | 21522009 | Toàn bộ: phân tích, hợp đồng, mạch ZKP, website, triển khai Azure |

## 2. Bài toán

Sau mỗi đợt thiên tai, nhiều quỹ cứu trợ (kể cả quỹ do cá nhân đứng ra kêu gọi) nhận tiền vào tài khoản ngân hàng riêng. Người ủng hộ khó biết tiền của mình đã tới chưa, quỹ đã nhận tổng cộng bao nhiêu và đã chi vào đâu. Sao kê thì lộ tên, số tài khoản và nội dung chuyển khoản của người gửi; còn danh sách người nhận hỗ trợ không nên công khai CCCD, số điện thoại hay địa chỉ.

Đề tài cần giải quyết đồng thời:

- **Minh bạch:** ai cũng xem được quỹ đã nhận bao nhiêu, từng khoản lúc nào, mà không cần tài khoản hay ví.
- **Không sửa được về sau:** dữ liệu đã công bố không thể bị âm thầm thay đổi.
- **Kiểm soát chi:** một khoản chi cần nhiều người duyệt, không một cá nhân nào tự ý rút tiền.
- **Riêng tư:** không công khai thông tin người gửi và người nhận; chứng minh người nhận thuộc danh sách hợp lệ mà không lộ danh tính.
- **Dễ dùng:** người không rành công nghệ vẫn tự ủng hộ và tự kiểm tra được.

## 3. Giải pháp

| Thành phần | Cách làm |
|---|---|
| **Ủng hộ bằng app ngân hàng** | Người ủng hộ chọn quỹ, đánh dấu đã kiểm tra tên người nhận, quét mã VietQR và **tự nhập số tiền** trong app. Tiền đi thẳng vào tài khoản BIDV của quỹ; website không giữ tiền và không tự trừ tiền. |
| **Ghi nhận tự động** | SePay gửi webhook báo có. Máy chủ kiểm tra chữ ký HMAC, thời gian, ngân hàng, tài khoản, VA, chiều tiền và mã ủng hộ trong nội dung, chống ghi trùng, rồi tạo **phiếu ghi nhận** với mã công khai riêng (`PG…`). |
| **Lịch sử công khai** | Trang của mỗi quỹ hiện tổng đã nhận, số lượt và danh sách phiếu. Phiếu không chứa tên, số tài khoản hay nội dung chuyển khoản của người gửi. Khi chưa đủ dữ liệu chi, trang ghi rõ "chưa đủ dữ liệu", không suy ra số dư. |
| **Đối soát của chủ quỹ** | Khoản tiền đến mà không khớp mã (sai mã, thiếu mã, đến muộn) không được tự cộng. Chủ quỹ chọn *Ghi nhận cho quỹ* hoặc *Không thuộc quỹ*, bắt buộc ghi chú, và không sửa được quyết định. |
| **Ghi dấu thời gian lên blockchain** | Một tác vụ chạy ngầm mỗi 10 phút gom các phiếu và quyết định đối soát mới vào một **cây Merkle** (mỗi lá có salt ngẫu nhiên, nối thành chuỗi hash) rồi ghi gốc Merkle lên hợp đồng `ReliefAnchor` trên Sepolia. Người dùng chỉ thấy một dòng *"Đã ghi dấu thời gian lên blockchain lúc …"* kèm liên kết Etherscan; API phiếu trả thêm bằng chứng Merkle để ai cũng tự kiểm tra. |
| **Ví đa chữ ký 3/5 (Multi-sig)** | Hợp đồng `ReliefTreasury`: năm người duyệt cố định, một khoản chi cần ít nhất ba người duyệt cùng nội dung; đề nghị chi không sửa được, có hạn, chỉ thực thi một lần; có quyền tạm dừng khi nghi lộ khóa. |
| **Privacy tùy chọn (ZKP)** | Mạch Circom `relief_allocation` + Groth16: chứng minh người nhận thuộc cây Merkle danh sách được duyệt (Poseidon, độ sâu 8), số tiền không vượt hạn mức và chưa nhận lần nào (nullifier), mà không lộ danh tính. Bật/tắt bằng cờ `privacyRequired` bất biến của hợp đồng. |
| **Giải ngân VND** | Quy trình trên web: chủ quỹ lập đề nghị, 3/5 người duyệt, chủ tài khoản tự chuyển bằng app, đăng chứng từ đã che kèm SHA-256, khớp với báo nợ hoặc sao kê. Đã làm và kiểm thử cục bộ bằng dữ liệu giả; trên bản công khai đang chờ đủ 5 người duyệt. |

Theo góp ý khi trình bày, giao diện **không hiển thị thuật ngữ kỹ thuật**: blockchain chạy ngầm, người dùng chỉ thấy phiếu và một dòng thời gian. Trang [Hướng dẫn](https://relief-transparency-demo.eastasia.cloudapp.azure.com/huong-dan) giải thích từng bước cho người ủng hộ, chủ quỹ và người duyệt.

## 4. Kiến trúc

```mermaid
flowchart LR
  D[Người ủng hộ<br/>app ngân hàng] -- quét VietQR, tự nhập tiền --> B[(Tài khoản BIDV<br/>của quỹ)]
  B -- báo có --> S[SePay]
  S -- webhook ký HMAC --> W[Website Next.js<br/>apps/web]
  W --> L[(Sổ nhận tiền<br/>SQLite)]
  O[Chủ quỹ] -- đối soát khoản chờ --> W
  P[Người xem<br/>không cần đăng nhập] -- lịch sử quỹ, phiếu PG --> W
  J[Tác vụ ghi dấu<br/>systemd timer 10 phút] -- chỉ đọc --> L
  J --> A[(Sổ ghi dấu<br/>chuỗi hash + Merkle)]
  J -- anchor gốc Merkle --> C[[ReliefAnchor<br/>Sepolia]]
  W -- đọc trạng thái ghi dấu --> A
  P -. kiểm tra trên Etherscan .-> C
```

Phần hợp đồng giải ngân và ZKP chạy trên mạng Hardhat cục bộ với token thử nghiệm rVND:

```mermaid
flowchart LR
  N[Nhà tài trợ] -- donate rVND --> T[[ReliefTreasury<br/>multi-sig 3/5]]
  R[Người đề xuất] -- createProposal --> T
  AP[5 người duyệt] -- approve / revoke --> T
  Z[Mạch Circom<br/>relief_allocation] -- proof Groth16 --> V[[Verifier + Adapter]]
  T -- executeProposal: đủ 3 chữ ký + proof hợp lệ + nullifier mới --> V
  T -- chuyển rVND --> NR[Địa chỉ nhận một lần]
```

**Cấu trúc thư mục**

| Thư mục | Nội dung |
|---|---|
| `apps/web` | Website Next.js 15 (React 19), API, sổ SQLite (`node:sqlite`), tác vụ ghi dấu `scripts/anchor-job.mjs`, script dữ liệu mẫu `scripts/seed-demo.mts` |
| `packages/contracts` | Hardhat: `ReliefTreasury`, `ReliefVerifierAdapter`, `GeneratedReliefVerifier` (Groth16), `MockVND` (rVND), `ReliefAnchor`; bằng chứng đã xuất ở `evidence/` |
| `packages/circuits` | Mạch Circom `relief_allocation.circom`, sinh dữ liệu phân bổ giả, vector kiểm thử và khóa xác minh |
| `packages/shared` | Hằng số và kiểu dữ liệu dùng chung: trường BN254, độ sâu Merkle, ngưỡng 3/5, thứ tự public signal, chuẩn hóa dữ liệu phân bổ |
| `deploy` | Systemd, Nginx (danh sách đường dẫn cho phép), các script cài đặt lên Azure |
| `docs` | Yêu cầu, kiến trúc chi tiết, mô hình đe dọa, tài liệu bàn giao; `docs/archive` là tài liệu các giai đoạn trước |

**Triển khai:** Ubuntu trên Azure, Nginx HTTPS chỉ cho phép đúng các đường dẫn công khai (mọi đường dẫn khác trả 404), Next.js chạy dưới user riêng chỉ nghe ở `127.0.0.1`, quản trị qua Tailscale/SSH. Tác vụ ghi dấu nhận khóa ký và URL RPC qua `LoadCredential` của systemd, không đọc được thư mục cấu hình bí mật.

## 5. Cài đặt và chạy

### Yêu cầu

- Node.js **24.11.1** trở lên (dùng `node:sqlite` và chạy TypeScript trực tiếp)
- pnpm **10.26.1** (`corepack enable` rồi `corepack prepare pnpm@10.26.1 --activate`)
- Chỉ khi biên dịch lại mạch: Circom 2

### Cài đặt

```bash
git clone https://github.com/21522009-spec/Relief_transparency.git
cd Relief_transparency
pnpm install --frozen-lockfile
```

### Chạy website với dữ liệu giả

```bash
pnpm --filter @relief/web seed:demo
pnpm --filter @relief/web dev:demo
```

Lệnh đầu tạo `apps/web/data/demo/` (đã nằm trong `.gitignore`) gồm một chủ quỹ mẫu, một quỹ đã kết nối với tài khoản **giả**, ba khoản ủng hộ đã khớp và một khoản chờ đối soát. Các báo có giả được ký HMAC giống SePay nên đi qua đúng đường xử lý của tiền thật. Lệnh thứ hai chạy website tại http://localhost:3000.

- **Khám phá quỹ:** http://localhost:3000/funds hiện "Quỹ mẫu cứu trợ lũ miền Trung", 350.000 ₫ · 3 lượt.
- **Quản lý quỹ:** http://localhost:3000/owners, đăng nhập `chuquy-demo` / `chi-dung-de-chay-thu`, có 1 khoản 30.000 ₫ chờ đối soát.
- Xóa `apps/web/data/demo` nếu muốn tạo lại dữ liệu từ đầu.

Ở chế độ chạy thử, nút hiện mã QR tạo ảnh VietQR cho tài khoản giả; **đừng chuyển tiền thật** vào mã đó.

### Chạy kiểm thử

```bash
pnpm --filter @relief/web test            # website: nhận tiền, phiếu công khai, đối soát, giải ngân, ghi dấu
pnpm --filter @relief/web typecheck
pnpm --filter @relief/web lint
pnpm --filter @relief/contracts test      # hợp đồng: multi-sig, ReliefAnchor, verifier Groth16 thật
pnpm --filter @relief/circuits test:allocations   # sinh dữ liệu phân bổ, cây Merkle, nullifier
node --test deploy/render-nginx.test.mjs  # danh sách đường dẫn Nginx
```

### Hợp đồng và ZKP trên Hardhat

```bash
pnpm --filter @relief/contracts compile
pnpm --filter @relief/contracts test:real   # thực thi proposal 3/5 với proof Groth16 thật
```

Biên dịch lại mạch và tạo lại trusted setup (cần Circom 2, chạy trên PowerShell): `pnpm --filter @relief/circuits setup:demo` rồi `pnpm --filter @relief/circuits test`. Setup này chỉ dùng một máy nên **không an toàn cho môi trường thật**; chạy lại sẽ thay khóa xác minh, verifier và proof mẫu.

### Build bản công khai

```bash
OWNER_PORTAL_MODE=public-draft pnpm --filter @relief/web build
```

Chế độ `public-draft` khóa cứng phần giải ngân. Cách cài lên máy chủ (systemd, Nginx, tác vụ ghi dấu, triển khai `ReliefAnchor`) nằm trong [deploy/README.md](deploy/README.md).

## 6. Kết quả đạt được

**Trên Azure (bản công khai)**

- Website chạy HTTPS với bốn mục: Khám phá quỹ, Quản lý quỹ, Giải ngân, Hướng dẫn; dùng tốt trên điện thoại (kiểm tra ở khổ 375 px).
- **Thử bằng tiền thật:** ngày 04/12/2026 chuyển 10.000 ₫ theo QR của quỹ Test, SePay báo có, website tự hiện "Đã nhận" mà không cần thao tác tay. Quỹ Test hiện công khai 20.000 ₫ · 2 lượt, khớp với sổ.
- **Ghi dấu thật trên Sepolia:** hợp đồng `ReliefAnchor` triển khai ở khối 12441193; lô đầu tiên (2 bản ghi) ở khối 12441195. Đã kiểm chứng: gốc Merkle trên chuỗi khớp API, tính lại lá từ phiếu công khai và bằng chứng Merkle đều đúng. Mỗi lần ghi dấu tốn khoảng 41 nghìn gas, dù lô có tới 500 bản ghi.
- Nginx chỉ mở đúng các đường dẫn công khai; trang quản trị và API nội bộ đều trả 404 từ Internet.

**Trên Hardhat (hợp đồng giải ngân)**

- Kịch bản đầy đủ với 100.000.000 rVND thử nghiệm: hai chữ ký bị từ chối; đủ ba chữ ký nhưng sửa số tiền bị từ chối; đủ ba chữ ký và proof hợp lệ mới giải ngân, rồi không giải ngân lại được. Bản ghi giao dịch ở [`packages/contracts/evidence/blockchain-evidence.json`](packages/contracts/evidence/blockchain-evidence.json).
- Mạch ZKP khoảng 6.700 ràng buộc. Trên máy cục bộ: tạo proof khoảng 1,9 giây, xác minh khoảng 1,5 giây; kiểm tra proof trên chuỗi khoảng 263 nghìn gas, `executeProposal` khoảng 385 nghìn gas.

**Kiểm thử tự động (chạy ngày 30/12/2026, tất cả đạt)**

| Bộ kiểm thử | Số test |
|---|---|
| Website (`@relief/web`) | 31 |
| Hợp đồng, kiểm thử đơn vị | 26 |
| Hợp đồng, tích hợp (gồm verifier Groth16 thật) | 4 |
| Mạch và dữ liệu phân bổ (`@relief/circuits`) | 13 |
| Danh sách đường dẫn Nginx | 3 |

## 7. Giới hạn

- **Ghi dấu thời gian chỉ chứng minh dữ liệu đã tồn tại và không bị sửa sau thời điểm ghi**, không chứng minh tiền thật đã chuyển hay chứng từ là thật. Sepolia là mạng thử; ETH dùng trả phí không có giá trị.
- **Phiếu do website tạo**, không phải chứng từ của ngân hàng. Tiền thật chỉ được xác nhận qua báo có của SePay.
- **Phê duyệt trên web không khóa được tài khoản ngân hàng cá nhân**: chủ tài khoản vẫn có thể chuyển tiền ngoài website. Multi-sig chỉ thực sự ràng buộc với token trên hợp đồng (rVND trên Hardhat), không với VND trong ngân hàng.
- **Giải ngân VND chưa mở trên bản công khai** vì chưa có đủ 5 người duyệt; phần này mới kiểm thử cục bộ bằng dữ liệu giả.
- Trusted setup của ZKP chỉ chạy trên một máy (không an toàn cho thực tế); bộ 5 người duyệt cố định, không xoay khóa trên chuỗi.
- Chỉ hỗ trợ BIDV qua SePay; chưa có khôi phục mật khẩu cho chủ quỹ; việc xác minh chủ quỹ và kết nối tài khoản nhận do người vận hành làm thủ công.

## 8. Tài liệu thêm

| Tài liệu | Nội dung |
|---|---|
| [Đề xuất đề tài](docs/Minh-bach-quyen-gop-Multisig-Privacy.md) | Ý tưởng, phạm vi MVP và checklist ban đầu |
| [Yêu cầu](docs/requirements.md), [kiến trúc chi tiết](docs/architecture.md), [mô hình đe dọa](docs/threat-model.md) | Đặc tả hợp đồng, mạch, bảo mật; phân tích insider collusion và key compromise |
| [Giải ngân VND](docs/vnd-disbursement-next.md) | Quy trình 3/5, chứng từ, khớp tiền ra, đính chính |
| [Nhiều chủ quỹ](docs/multi-owner-rollout.md) | Cách xác minh và kết nối quỹ mới |
| [Triển khai Azure](docs/azure-test-deployment.md), [deploy/README.md](deploy/README.md) | Máy chủ, Nginx, systemd, tác vụ ghi dấu |
| [Tài liệu bàn giao](docs/BAN-GIAO-AI-NT547.md) | Trạng thái chi tiết, kịch bản demo 5 phút, lưu ý vận hành |
