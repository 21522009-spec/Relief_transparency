# Triển khai Azure Test — chưa public

## Cập nhật 2026-11-28

- VM đã cài Node24.22.3 từ nodejs.org, kiểm SHA-256 của archive; binary `/usr/local/bin/node` trỏ `/opt/relief/node-v24.22.3-linux-x64/bin/node`.
- Nginx Ubuntu1.24.0-2ubuntu7.21 đã cài, service được mask để không tự mở listener trước khi cấu hình. Chưa thay NSG/DNS/HTTPS.
- `deploy/check-nginx-runtime.mjs` đã chạy PASS trên VM: nginx syntax, route/method/Host deny, strip headers, privacy headers, body/rate limit. Chỉ loopback18443/13100 với cert tự ký tạm thời; không phải TLS công khai và chưa thay thế acceptance với Next thật.
- Next/eslint-config-next15.5.29, React/DOM19.1.10; pin override `next>sharp`0.35.5 do lockfile cũ vẫn chọn0.34.5. Tham chiếu bản vá: https://nextjs.org/blog/nextjs-security-update-october-14-2026 . Không tuyên bố không còn mọi advisory.
- Build Linux tại `/home/azureuser/relief-build-20261128`, chỉ gửi source/manifests/public, không env/DB/keys/node_modules Windows. pnpm10.26.1 ở `/home/azureuser/.local/bin`. Dùng NODE_OPTIONS=--max-old-space-size=640. Có swap2GiB `/swap-relief` mode0600 trên disk hiện có, chưa thêm fstab (sau reboot không tự bật).
- Azure forecast tháng11$3.60; IP$3.25 ở Cost Management, Education$3.37 (view khác thời điểm). VM646.98/750h, P6disk0.9/2.2 và bandwidth0.01/15GB trong free allowance hiển thị. Spending limit chưa có trường xác nhận ở Overview/Billing properties; không bấm Upgrade.
- Còn: release user/systemd/envTest mới, real-app smoke, DB backup/restore, hostname/certificate, chứng minh spending protection và xác nhận public ingress. Website vẫn chưa public.

## Trạng thái 2026-10-14

- VM Ubuntu đã có; ngày15/10 đã chuyển quản trị sang Tailscale laptop→VM TCP22 và đổi rule SSH public sang Deny. Chưa cài runtime/deploy web.
- Next và eslint-config-next cập nhật 15.5.27, React/React DOM 19.1.9.
- Đây là phiên bản registry trả về ở thời điểm kiểm tra, không phải tuyên bố đã xử lý mọi advisory. Next đang thông báo bản vá ngày 14/10/2026: https://nextjs.org/blog/upcoming-nextjs-security-update-october-2026 . Phải kiểm tra lại trước khi mở Internet.
- `FIAT_PUBLIC_ORIGIN` là opt-in chỉ cho 4 route donor: config, summary, tạo yêu cầu, tra cứu token. Blank giữ local-only; sai cấu hình fail closed. Chỉ nhận HTTPS origin chính xác, không slash cuối/path/userinfo. POST yêu cầu Origin đúng; không tin X-Forwarded-Host để cấp quyền.
- Admin vẫn guardLocal + bearer. Live vẫn khóa. Chưa triển khai proxy, rate limiting, TLS hay server process; không mở cổng web chỉ vì có biến origin.

## Các cổng và ranh giới bắt buộc

1. Next bind 127.0.0.1:3100, không mở NSG port3100/3000/8545. Không upload ví Hardhat/private key SSH.
2. Reverse proxy TLS giữ nguyên Host đã xác minh; từ chối unknown Host. Không rewrite Host của request công khai thành localhost (có thể làm mất ranh giới admin).
3. Proxy public chỉ allowlist `/donate`, static assets cần thiết, 4 API donor và POST `/api/webhooks/sepay`. Chặn `/admin`, `/api/fiat/admin` và mọi route ngoài allowlist, cả biến thể encoded/normalized.
4. Quản trị qua SSH local forwarding; admin cần secret riêng dù qua tunnel. Tách địa chỉ donor public với localhost admin.
5. Rate limit tạo yêu cầu/tra cứu/webhook ở proxy; giới hạn body/timeouts/connections. Không tin X-Forwarded-For do client tự gửi. Không ghi access log chứa token tra cứu hoặc payload ngân hàng.
6. Thêm Referrer-Policy no-referrer, nosniff và cache no-store cho dữ liệu riêng; TLS hợp lệ. HMAC/timestamp/dedup webhook giữ nguyên.

## Triển khai và dữ liệu

- Kiểm tra spending limit, SKU disk/IP và budget trước vận hành dài ngày; budget alert không phải hard cap. Không nâng subscription trả tiền.
- Node24 phù hợp node:sqlite, chạy dưới user không đặc quyền/systemd; không dùng next dev. Build Linux với lockfile; không chép node_modules Windows. VM1GiB cần kiểm soát RAM hoặc build Linux bên ngoài.
- DB Test mới trên managed disk, không copy DB/env local nguyên bộ. Secret Test mới ở server-only file hạn chế quyền; không log/commit secrets.
- Backup SQLite bằng online backup API hoặc dừng app trước backup đồng bộ; không copy riêng file SQLite khi WAL đang hoạt động. Kiểm thử restore.
- Smoke qua SSH tunnel trước, rồi mới xin xác nhận mở public80/443 và cấu hình DNS/HTTPS. Không đổi SePay webhook đang dùng trước khi endpoint mới được kiểm chứng.

## Acceptance trước public

Bản nháp cấu hình tại `deploy/README.md`, `deploy/render-nginx.mjs` và
`deploy/relief-test.service`. Unit tests generator đã pass; chưa kiểm chứng
nginx/systemd runtime và chưa cài các file này lên VM.

- [ ] Kiểm tra lại advisory và phiên bản đã vá; install frozen lockfile, test/lint/typecheck/build pass.
- [ ] Proxy config syntax + negative tests: admin/encoded paths/unknown Host bị chặn; rate limit/body limit có hiệu lực.
- [ ] Donor tạo/tra cứu được qua HTTPS; Origin sai/mất bị403; cấu hình Live bị503.
- [ ] Webhook sai HMAC bị từ chối, event đúng synthetic được xác nhận, gửi lặp không cộng tiền.
- [ ] Không có lookup token, secrets, raw sao kê trong logs/public responses.
- [ ] Restart giữ DB; backup restore thành công; rollback release không xóa DB.
- [ ] Người dùng xác nhận public exposure; đây vẫn chỉ là Test, không tiền thật.
