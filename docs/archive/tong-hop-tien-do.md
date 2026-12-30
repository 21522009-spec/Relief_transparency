# Tổng hợp tiến độ Relief Transparency

**Cập nhật:** 04/10/2026  
**Phạm vi:** Phase 1–5 trong repository hiện tại. Đây là bản tổng hợp; kết quả kiểm thử bên dưới là lần nghiệm thu gần nhất, không phải một lần chạy test mới vào ngày cập nhật tài liệu.

## Mục tiêu và giới hạn

Dự án là nguyên mẫu minh bạch quyên góp bằng token thử nghiệm trên EVM. Công chúng có thể kiểm tra donation, proposal, phê duyệt và giải ngân trên blockchain; dữ liệu định danh người nhận được giữ ngoài chuỗi. Một khoản giải ngân cần ít nhất 3 trong 5 approver và, khi `privacyRequired=true`, cần Groth16 proof hợp lệ.

Dự án chỉ dùng dữ liệu synthetic và môi trường local. Không dùng private key vận hành, tiền thật hoặc dữ liệu cá nhân thật. Receipt commitment chứng minh tính toàn vẹn của bytes đã hash, không chứng minh tính xác thực của chứng từ.

## Những gì đã hoàn thành

| Phase | Kết quả chính | Vị trí tiêu biểu |
| --- | --- | --- |
| 1 — Nền tảng | pnpm workspace, TypeScript, root scripts, ứng dụng Next.js tối thiểu, Hardhat project, Circom smoke test, lockfile và cấu hình môi trường mẫu. | `pnpm-workspace.yaml`, `apps/web`, `packages/contracts`, `packages/circuits`, `packages/shared` |
| 2 — Treasury | `ReliefTreasury` quản lý campaign, donation accounting, proposal bất biến, approval/revoke theo chính sách 3/5, cancel, expiry, pause, root snapshot, kiểm tra public signals và chống dùng lại nullifier. `MockVND` là token thử nghiệm. | `packages/contracts/contracts/ReliefTreasury.sol`, `docs/phase2-acceptance.md` |
| 3 — Dashboard | Đọc dữ liệu và events từ chain, kết nối ví EVM, kiểm tra chain/contract, hiển thị campaign/proposal/approval/balance, cung cấp thao tác theo quyền và kiểm tra SHA-256 của file receipt tại máy người dùng. Không thu thập PII. | `apps/web` |
| 4 — Allocation | Schema 6 trường, Poseidon leaf/nullifier, cây Merkle depth 8 cho tối đa 256 allocations, generator synthetic và vector cố định dùng chung cho TypeScript/Circom. | `packages/shared/src/allocation.ts`, `packages/circuits/src/allocations.ts`, `packages/circuits/test-vectors/poseidon-depth8.synthetic.json` |
| 5 — ZKP local | Circuit membership và range constraints, Groth16 proof synthetic, verification key, Solidity verifier được sinh bằng snarkjs, adapter G2 và integration test với verifier thật. | `packages/circuits/circuits/relief_allocation.circom`, `packages/contracts/contracts/GeneratedReliefVerifier.sol`, `packages/contracts/contracts/ReliefVerifierAdapter.sol` |

Tag hiện có: `phase-3-dashboard` và `phase-4-merkle`. Phase 5 hiện là thay đổi trong working tree, chưa commit.

## Giao thức và kiểm soát quan trọng

- Circom dùng BN254 **scalar field** `r = 21888242871839275222246405745257275088548364400416034343698204186575808495617`. Curve base field `q` không được dùng để kiểm tra Circom signals.
- EVM address được mã hóa thành số nguyên không dấu 160-bit. Giá trị blockchain trong TypeScript dùng `bigint` hoặc chuỗi thập phân, không dùng JavaScript `number`.
- `leaf = Poseidon(identitySecret, campaignId, payoutAddressAsField, maxAmount, allocationId, randomSalt)`.
- `nullifier = Poseidon(identitySecret, campaignId, allocationId)`.
- Proposal `amount` phải dương và nhỏ hơn `2^64`; private `maxAmount` cũng nhỏ hơn `2^64`; donation total không có giới hạn 64-bit này.
- Thứ tự **7 public signals** là `beneficiaryRoot`, `campaignId`, `proposalId`, `payoutAddressAsField`, `amount`, `allocationId`, `nullifier`. Circuit có 0 public outputs. Contract đối chiếu signals với proposal đã lưu trước khi chấp nhận proof.
- `proposalId` tham gia Poseidon context constraint với secret và salt. Proof gắn với public `proposalId`; treasury so khớp nó với proposal bất biến. Nullifier theo campaign ngăn dùng lại allocation sau giải ngân.
- Verifier được sinh bởi snarkjs giữ nguyên logic mật mã; adapter chuyển thứ tự hệ số G2 từ `proof.json` sang quy ước EVM.

## Kết quả nghiệm thu gần nhất

Lần nghiệm thu Phase 5 ngày 24/09/2026: `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test`, `pnpm typecheck`, contract tests, circuit compile/tests, Groth16 prove/verify, real-verifier integration và `git diff --check` đều **pass**. Tổng cộng 51 tests: 28 contract, 13 circuit, 9 web và 1 shared.

Negative tests gồm sửa riêng từng public signal; sai root, campaign, payout, allocation, nullifier, secret, salt, Merkle path/path index; path index không boolean; amount bằng 0, vượt max hoặc vượt 64-bit; max vượt 64-bit; signal từ `r` trở lên. Integration test với verifier thật xác nhận 2 approvals bị từ chối, 3 approvals thực thi được, proof của proposal khác bị từ chối, nullifier không dùng lại được và root snapshot cũ còn hợp lệ sau khi cập nhật campaign root.

| Chỉ số Phase 5 | Kết quả local |
| --- | ---: |
| Circuit constraints | 6.703 |
| Powers of Tau | Power 14, 16.384 slots |
| Compile circuit | Khoảng 4,9 giây |
| Witness / prove / verify trong lần đo lại | 0,73 / 1,49 / 1,02 giây |
| Kiểm tra proof qua adapter | 262.647 gas ước tính |
| `executeProposal` với proof thật | 384.800 gas |

Hash SHA-256 của circuit source, R1CS, final zkey và verification key nằm trong `packages/circuits/artifact-manifest.json`. `packages/circuits/test-vectors/public.synthetic.json` lưu đúng 7 public signals; proof fixture và verification key là artifact synthetic công khai. `.ptau`, `.zkey`, `.wtns` và private proof inputs trong `build/` được Git ignore.

## Cách chạy lại kiểm tra

Chạy từ thư mục gốc repository:

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm typecheck
pnpm --filter @relief/circuits test
pnpm --filter @relief/contracts test
pnpm --filter @relief/contracts test:real
git diff --check
```

`pnpm --filter @relief/circuits setup:demo` sẽ tạo lại trusted setup demo bằng entropy mới, nên zkey, verification key, Solidity verifier, proof fixture và hash manifest sẽ thay đổi. Chỉ chạy khi chủ đích tái sinh và review toàn bộ artifacts liên quan.

## Việc còn lại trước Phase 6

1. Kiểm toán circuit, verifier adapter và luồng vận hành một cách độc lập. Trusted setup hiện tại chỉ là demo trên một máy; production cần ceremony được review.
2. Bổ sung quy trình bảo vệ private proof inputs và triển khai `privacyRequired=true` ngoài integration test local. Script deploy local hiện vẫn dùng chế độ no-proof.
3. Dashboard vẫn ghi ZKP là pending; chưa có luồng tạo proof hoặc nút execute ZKP.
4. Tiếp tục review khả năng liên kết danh tính qua payout address, thời điểm và số tiền công khai; proof không xác nhận sự thật của dữ liệu cứu trợ ngoài chuỗi.

Nguồn chi tiết: `README.md`, `docs/requirements.md`, `docs/threat-model.md`, `docs/architecture.md` và `docs/phase2-acceptance.md`.
