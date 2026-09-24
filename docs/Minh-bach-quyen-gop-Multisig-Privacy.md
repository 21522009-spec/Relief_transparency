# Minh bạch quyên góp cứu trợ thiên tai với Multi-sig và Privacy tùy chọn

> Tài liệu ý tưởng, phạm vi và checklist tiến độ cho đề tài môn Blockchain.

## 1. Tổng quan đề tài

### Tên đề tài

**Hệ thống minh bạch quyên góp và giải ngân cứu trợ thiên tai dựa trên ví đa chữ ký, chứng từ băm và bằng chứng không tiết lộ**

### Bài toán

Các quỹ cứu trợ cần công khai dòng tiền để nhà tài trợ và cộng đồng có thể kiểm tra, nhưng không nên công khai CCCD, số điện thoại, địa chỉ hoặc hồ sơ nhạy cảm của người nhận. Hệ thống đề xuất sử dụng:

- Blockchain để ghi nhận tiền vào, proposal chi, phê duyệt và giải ngân.
- Ví quỹ multi-signature để không một cá nhân nào có thể tự ý rút tiền.
- Hash/commitment để chứng minh chứng từ không bị sửa đổi.
- Merkle tree và ZKP để chứng minh người nhận thuộc danh sách được duyệt mà không công khai danh tính.

### Mục tiêu chính

- Minh bạch mọi dòng tiền quyên góp và giải ngân.
- Yêu cầu tối thiểu 3 trong 5 thành viên phê duyệt một khoản chi.
- Công khai proposal, số phiếu duyệt, trạng thái và transaction hash.
- Không đưa dữ liệu cá nhân dạng rõ lên blockchain.
- Chứng minh khoản chi thuộc danh sách hợp lệ bằng ZKP/selective disclosure.
- Phân tích bắt buộc hai mối đe dọa: insider collusion và key compromise.

## 2. Phạm vi MVP

### Chức năng trong phạm vi

- [ ] Tạo chiến dịch cứu trợ.
- [ ] Nhận ETH hoặc ERC-20 mô phỏng rVND.
- [ ] Hiển thị tổng số tiền đã nhận, đã chi và còn lại.
- [ ] Tạo proposal giải ngân.
- [ ] Phê duyệt proposal theo quorum 3/5.
- [ ] Hủy proposal hoặc đánh dấu proposal hết hạn.
- [ ] Chỉ thực hiện giải ngân đúng một lần.
- [ ] Lưu receipt hash/commitment trên blockchain.
- [ ] Xây public dashboard đọc dữ liệu từ blockchain.
- [ ] Lưu Merkle root của danh sách người nhận hợp lệ.
- [ ] Xác minh ZK proof trước khi giải ngân.
- [ ] Ngăn sử dụng lại quyền nhận tiền bằng nullifier.

### Ngoài phạm vi

- Chuyển tiền pháp định qua ngân hàng.
- KYC tự động hoặc xác minh CCCD với cơ quan nhà nước.
- Chứng minh một hóa đơn ngoài đời chắc chắn là thật.
- Che giấu hoàn toàn số tiền trên blockchain công khai.
- Triển khai mainnet hoặc dùng tiền thật.

## 3. Kiến trúc tổng thể

```text
Nhà tài trợ
    | chuyển token
    v
ReliefTreasury Contract
    |
    +-- Campaign và số dư
    +-- Proposal giải ngân
    +-- Approval 3/5
    +-- Receipt commitment
    +-- Merkle root danh sách thụ hưởng
    +-- Kiểm tra ZK proof
             |
             v
       Địa chỉ nhận tiền dùng một lần

Dữ liệu riêng tư off-chain
    +-- CCCD / thông tin liên hệ
    +-- Hóa đơn gốc
    +-- Salt và Merkle path
    +-- Khóa giải mã dành cho kiểm toán viên

Public Dashboard
    +-- Tiền vào/ra
    +-- Proposal và trạng thái
    +-- Approval 3/5
    +-- Transaction hash
    +-- Receipt commitment
    +-- Trạng thái ZKP verified/failed
```

## 4. Thiết kế thành phần

### Smart contract

1. `MockVND.sol`
   - ERC-20 dùng cho demo.
   - Có thể quy ước 1 token = 1 VND mô phỏng.

2. `ReliefTreasury.sol`
   - Giữ tài sản của quỹ.
   - Quản lý chiến dịch và proposal.
   - Ghi nhận approval.
   - Kiểm tra quorum.
   - Xác minh proof và chuyển tiền.

3. `ReliefVerifier.sol`
   - Được sinh từ `snarkjs`.
   - Xác minh Groth16 proof.

4. `BeneficiaryRegistry`
   - Lưu Merkle root theo campaign và phiên bản.
   - Có thể gộp vào `ReliefTreasury` trong MVP.

### Vai trò

- `PROPOSER_ROLE`: tạo đề xuất giải ngân.
- `APPROVER_ROLE`: phê duyệt hoặc thu hồi phê duyệt.
- `GUARDIAN_ROLE`: tạm dừng hệ thống khi phát hiện sự cố; không có quyền tự chuyển tiền.
- Public user: xem dashboard và kiểm tra dữ liệu.
- Auditor: được cung cấp dữ liệu/chìa khóa off-chain để kiểm toán sâu.

### Cấu trúc proposal gợi ý

```solidity
struct Proposal {
    uint256 campaignId;
    address token;
    address payoutAddress;
    uint256 amount;
    bytes32 receiptCommitment;
    bytes32 beneficiaryRoot;
    bytes32 nullifier;
    uint64 createdAt;
    uint64 expiresAt;
    uint8 approvalCount;
    ProposalStatus status;
}
```

### Hàm nghiệp vụ gợi ý

```solidity
createCampaign(...)
deposit(...)
createProposal(...)
approveProposal(proposalId)
revokeApproval(proposalId)
cancelProposal(proposalId)
executeProposal(proposalId, zkProof, publicSignals)
pause()
unpause()
```

### Invariant bắt buộc

- [ ] Một approver chỉ được tính một phiếu cho mỗi proposal.
- [ ] Proposal không thể sửa sau khi có approval.
- [ ] Thay đổi token, người nhận, số tiền hoặc chứng từ phải tạo proposal mới.
- [ ] Proposal chỉ được execute một lần.
- [ ] Chỉ execute khi `approvalCount >= quorum`.
- [ ] Proposal chưa hết hạn, chưa bị hủy và hệ thống không bị pause.
- [ ] ZK proof phải gắn với đúng proposal, campaign, amount và payout address.
- [ ] Nullifier chưa từng được sử dụng.
- [ ] Accounting được cập nhật trước khi gọi contract/token bên ngoài.

## 5. Thiết kế privacy và ZKP

### Commitment danh tính

Không lưu trực tiếp `hash(CCCD)` vì dữ liệu có cấu trúc có thể bị dò bằng dictionary/brute-force. Dùng secret và salt ngẫu nhiên:

```text
leaf = Poseidon(
    identitySecret,
    campaignId,
    payoutAddress,
    maxAmount,
    randomSalt
)
```

Các leaf được ghép thành Merkle tree; blockchain chỉ lưu Merkle root.

### Phát biểu ZKP

Người tạo proof chứng minh rằng:

> Tôi biết một bản ghi bí mật thuộc Merkle root đã được phê duyệt; bản ghi thuộc đúng campaign và payout address; khoản chi không vượt quá hạn mức; nullifier được tạo đúng.

### Public inputs

- `merkleRoot`
- `campaignId`
- `proposalId`
- `payoutAddress`
- `amount`
- `nullifier`

### Private inputs

- `identitySecret`
- `randomSalt`
- `maxAmount`
- `merklePathElements`
- `merklePathIndices`

### Constraint chính

```text
leaf = Poseidon(identitySecret, campaignId, payoutAddress,
                maxAmount, randomSalt)

MerkleVerify(leaf, path) == merkleRoot
amount <= maxAmount
nullifier == Poseidon(identitySecret, campaignId)
```

### Quy trình proof

1. Ứng dụng off-chain tạo witness từ dữ liệu bí mật.
2. `snarkjs` tạo Groth16 proof.
3. Frontend gửi proof và public signals vào `executeProposal`.
4. Solidity verifier xác minh proof.
5. Treasury kiểm tra nullifier chưa dùng.
6. Contract chuyển token và phát event.

### Receipt commitment

- Chế độ public: đăng hóa đơn đã che dữ liệu nhạy cảm, lưu CID/hash on-chain.
- Chế độ private: mã hóa hóa đơn, lưu ciphertext off-chain, đưa hash ciphertext lên chain.

Ví dụ:

```text
receiptCommitment = SHA-256(exactEncryptedFileBytes)
```

## 6. Kịch bản demo 100 triệu mô phỏng

- [ ] Tạo 5 tài khoản approver độc lập.
- [ ] Khởi tạo quorum bằng 3.
- [ ] Nhà tài trợ nạp `500.000.000 rVND`.
- [ ] Tạo proposal chi `100.000.000 rVND`.
- [ ] Hai người phê duyệt; execute phải thất bại.
- [ ] Người thứ ba phê duyệt; proposal đạt quorum.
- [ ] Proof hợp lệ; giải ngân thành công.
- [ ] Proof sai Merkle root; giao dịch phải revert.
- [ ] Amount vượt hạn mức; giao dịch phải revert.
- [ ] Tái sử dụng nullifier; giao dịch phải revert.
- [ ] Dashboard hiển thị còn lại `400.000.000 rVND`.
- [ ] Dashboard không hiển thị CCCD hoặc thông tin định danh dạng rõ.

## 7. Threat model

| Mối đe dọa | Hậu quả | Biện pháp | Rủi ro còn lại |
|---|---|---|---|
| Một khóa approver bị lộ | Kẻ tấn công có một phiếu | Quorum 3/5, hardware wallet, thiết bị độc lập | Phishing vẫn có thể khiến người dùng ký |
| Ba khóa bị chiếm | Đủ quorum để rút tiền | Phân tán signer, timelock, spending cap, guardian pause | Multisig không bảo vệ khi số khóa bị chiếm đạt quorum |
| Ba insider thông đồng | Tạo proposal giả | Challenge window, công khai proposal, hạn mức, kiểm toán độc lập | Blockchain không xác minh sự kiện ngoài đời |
| Sửa proposal sau approval | Thực thi nội dung khác nội dung đã duyệt | Proposal bất biến; hash bao phủ toàn bộ tham số | Nhập sai phải hủy và tạo lại |
| Frontend độc hại | Hiển thị sai số tiền hoặc địa chỉ | Đối chiếu dữ liệu trực tiếp từ contract; ví hiển thị dữ liệu ký | Người dùng có thể bỏ qua cảnh báo |
| Replay approval/chữ ký | Dùng approval cho chain khác | Nonce, chain ID, contract address, proposal hash | Có thể sai nếu domain separator lỗi |
| Dò hash CCCD | Lộ danh tính | Secret, salt và commitment | Metadata vẫn có thể tạo liên kết |
| Dùng lại quyền nhận | Nhận tiền nhiều lần | Nullifier theo campaign | Đăng ký danh tính giả vẫn là vấn đề off-chain |
| Thay chứng từ | Dashboard hiển thị file khác | Hash exact file bytes | Hash không chứng minh nội dung file là thật |
| Circuit sai | Proof không hợp lệ được chấp nhận | Positive/negative tests, review constraint | Prototype chưa được audit |
| Trusted setup bị xâm phạm | Có thể tạo proof giả | Ceremony nhiều người; ghi rõ giả định tin cậy | Groth16 vẫn phụ thuộc setup |
| Approver mất khóa | Quỹ có thể bị đóng băng | 3/5 chịu được hai signer vắng; cơ chế rotation có timelock | Ba signer mất khóa làm mất liveness |
| Guardian lạm quyền | Pause gây từ chối dịch vụ | Guardian không được chuyển tiền; unpause qua quorum | Có thể gây gián đoạn tạm thời |
| Reentrancy/token độc hại | Sai accounting hoặc rút lặp | Checks-effects-interactions, ReentrancyGuard, SafeERC20 | Chỉ cho phép token đã kiểm tra |

### Kết luận threat model

Với cấu hình 3/5:

- An toàn trước tối đa hai khóa bị lộ, nếu các khóa còn lại không ký giao dịch xấu.
- Vẫn hoạt động khi tối đa hai signer không online.
- Không chống được ba signer thông đồng hoặc ba khóa cùng bị chiếm.
- ZKP bảo vệ dữ liệu đầu vào nhưng không chứng minh sự thật của sự kiện ngoài đời.

## 8. Công nghệ dự kiến

- Blockchain local: Hardhat Network hoặc Anvil.
- Testnet: một mạng EVM phù hợp tại thời điểm triển khai.
- Smart contract: Solidity và OpenZeppelin Contracts 5.x.
- Test: Hardhat hoặc Foundry.
- Frontend: Next.js/React.
- Blockchain client: viem hoặc ethers.
- Wallet: MetaMask hoặc ví tương thích EVM.
- ZKP: Circom 2, circomlib, snarkjs và Groth16.
- Off-chain database: PostgreSQL hoặc dữ liệu JSON mã hóa cho MVP.
- File storage: IPFS cho tài liệu công khai đã che dữ liệu; object storage mã hóa cho tài liệu riêng tư.

## 9. Kế hoạch và checklist tiến độ

### Giai đoạn 1 — Phân tích và đặc tả

- [ ] Viết problem statement.
- [ ] Viết mục tiêu và giới hạn đề tài.
- [ ] Xác định actor và quyền.
- [ ] Viết use case diagram.
- [ ] Viết activity/sequence diagram cho luồng giải ngân.
- [ ] Chốt invariant của smart contract.
- [ ] Hoàn thiện threat model.
- [ ] Thiết kế wireframe dashboard.

**Tiến độ giai đoạn 1:** `0/8`

### Giai đoạn 2 — Multi-sig Treasury

- [ ] Khởi tạo project Solidity.
- [ ] Viết `MockVND.sol`.
- [ ] Viết chức năng nhận tiền.
- [ ] Viết chức năng tạo proposal.
- [ ] Viết approve/revoke approval.
- [ ] Kiểm tra quorum 3/5.
- [ ] Viết execute/cancel/expire.
- [ ] Phát event đầy đủ.
- [ ] Viết unit test cho toàn bộ state transition.

**Tiến độ giai đoạn 2:** `0/9`

### Giai đoạn 3 — Dashboard và chứng từ

- [ ] Kết nối ví.
- [ ] Hiển thị campaign và số dư.
- [ ] Hiển thị tiền vào/ra.
- [ ] Hiển thị danh sách proposal.
- [ ] Hiển thị timeline approvals.
- [ ] Tạo giao diện approve/execute.
- [ ] Upload chứng từ theo chế độ public/private.
- [ ] Kiểm tra receipt hash khi tải file.

**Tiến độ giai đoạn 3:** `0/8`

### Giai đoạn 4 — Merkle commitment

- [ ] Định nghĩa schema beneficiary bí mật.
- [ ] Sinh Poseidon commitment.
- [ ] Xây Merkle tree off-chain.
- [ ] Lưu root theo campaign/version.
- [ ] Kiểm thử leaf, root và Merkle path.

**Tiến độ giai đoạn 4:** `0/5`

### Giai đoạn 5 — ZKP

- [ ] Viết circuit membership.
- [ ] Thêm constraint `amount <= maxAmount`.
- [ ] Thêm nullifier constraint.
- [ ] Viết positive test cho circuit.
- [ ] Viết negative tests.
- [ ] Thực hiện trusted setup cho demo.
- [ ] Sinh Solidity verifier.
- [ ] Tích hợp verifier vào Treasury.
- [ ] Đo thời gian sinh proof và gas verify.

**Tiến độ giai đoạn 5:** `0/9`

### Giai đoạn 6 — Kiểm thử bảo mật và hoàn thiện

- [ ] Test double approval.
- [ ] Test double execution.
- [ ] Test proposal mutation.
- [ ] Test sai root/campaign/proposal.
- [ ] Test amount vượt hạn mức.
- [ ] Test nullifier dùng lại.
- [ ] Test reentrancy.
- [ ] Mô phỏng một khóa bị lộ.
- [ ] Mô phỏng ba insider thông đồng.
- [ ] Mô phỏng signer mất khóa và mất liveness.
- [ ] Hoàn thiện báo cáo.
- [ ] Quay video demo.

**Tiến độ giai đoạn 6:** `0/12`

## 10. Tiêu chí nghiệm thu

- [ ] Không thể giải ngân với 2/5 approvals.
- [ ] Giải ngân thành công với 3/5 approvals và proof hợp lệ.
- [ ] Proposal đã duyệt không thể bị sửa.
- [ ] Proposal không thể execute hai lần.
- [ ] Proof sai bị từ chối.
- [ ] Khoản chi vượt hạn mức bí mật bị từ chối.
- [ ] Nullifier không thể tái sử dụng.
- [ ] Dashboard đối chiếu đúng số dư và event.
- [ ] Thay đổi chứng từ làm hash không còn khớp.
- [ ] Không có PII dạng rõ trên blockchain.
- [ ] Báo cáo nêu rõ giới hạn của multi-sig, ZKP và dữ liệu off-chain.

## 11. Chỉ số đánh giá có thể đưa vào báo cáo

- Gas tạo proposal.
- Gas cho mỗi approval.
- Gas execute không ZKP và có ZKP.
- Thời gian sinh proof trên máy thử nghiệm.
- Thời gian verify proof.
- Số constraint của circuit.
- Tỷ lệ test smart contract đạt yêu cầu.
- Số trường dữ liệu nhạy cảm không xuất hiện trên blockchain.

## 12. Tài liệu tham khảo chính

- OpenZeppelin Contracts 5.x: <https://docs.openzeppelin.com/contracts/5.x>
- OpenZeppelin Access Control: <https://docs.openzeppelin.com/contracts/5.x/access-control>
- OpenZeppelin Governance: <https://docs.openzeppelin.com/contracts/5.x/governance>
- OpenZeppelin Cryptography: <https://docs.openzeppelin.com/contracts/5.x/api/utils/cryptography>
- Circom — Proving circuits: <https://docs.circom.io/getting-started/proving-circuits/>
- Safe Smart Account concepts: <https://docs.safe.global/advanced/smart-account-concepts>
- Safe Modules: <https://docs.safe.global/advanced/smart-account-modules>

## 13. Nhật ký cập nhật

| Ngày | Nội dung | Người thực hiện |
|---|---|---|
| 2026-09-19 | Khởi tạo tài liệu ý tưởng và checklist | Nhóm đề tài |

