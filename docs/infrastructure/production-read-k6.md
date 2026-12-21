# Kiểm thử tải Gateway production bằng k6

Script `scripts/load-testing/production-read.k6.js` đo 18 luồng đọc qua API Gateway, gồm danh mục, sản phẩm, tìm kiếm, cửa hàng, giỏ hàng, địa chỉ, gợi ý, hồ sơ, đơn hàng, màn hình Seller, thông báo, danh sách hội thoại, tổng quan tối ưu ảnh và ví Seller. Một lượt dùng một tài khoản Seller kiểm thử cho các API cần xác thực.

## Mở cửa sổ đo

Triển khai image Gateway đã có thay đổi theo [quy trình production](../ci-cd/runbook.md). Gateway giữ quota công khai hiện tại. Quota đo có bộ đếm Redis dùng chung cho toàn bộ các tuyến đọc, áp dụng khi IP nguồn, HTTPS, token và thời hạn đều khớp. Tạo token ngẫu nhiên 64 ký tự hex, dùng một IP egress cố định của máy k6 và lưu token qua kho bí mật của nhóm.

| Biến                    | Giá trị                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `BIN_LOAD_TEST_IP`      | IP egress thực tế của máy k6, như Gateway nhìn thấy qua ingress.                      |
| `BIN_LOAD_TEST_TOKEN`   | Token riêng của lượt đo, giống trên Gateway và máy k6.                                |
| `BIN_LOAD_TEST_UNTIL`   | Mốc UTC theo ISO 8601. Tại lúc pod khởi động, mốc này phải ở trong một giờ tiếp theo. |
| `BIN_LOAD_TEST_MAX_RPS` | Trần tổng số yêu cầu/giây cho lượt đo, từ 2 đến 40. Mức k6 phải thấp hơn trần này.    |

Từ máy quản trị Kubernetes, chuẩn bị tệp môi trường riêng chứa bốn trường trên theo dạng `KEY=value`. Tạo Secret trong namespace `bin-ecommerce-app`, nạp vào riêng container Gateway rồi xác nhận rollout.

```bash
kubectl -n bin-ecommerce-app create secret generic bin-ecommerce-load-test \
  --from-env-file=/duong-dan-rieng/bin-ecommerce-load-test.env
kubectl -n bin-ecommerce-app set env deployment/bin-ecommerce-api-gateway \
  --containers=api-gateway --from=secret/bin-ecommerce-load-test
kubectl -n bin-ecommerce-app rollout status deployment/bin-ecommerce-api-gateway --timeout=120s
```

## Chạy và lưu minh chứng

Theo dõi CPU node và tỷ lệ lỗi Gateway trong Grafana. Kiểm tra Notification và Gateway sẵn sàng trước khi chạy. Bắt đầu ở 5 yêu cầu/giây. Tăng từng bậc sau khi lượt trước hoàn thành, độ trễ ổn định và node còn tài nguyên. Dừng ngay nếu lưu lượng khách thật xuất hiện lỗi, độ trễ tăng hoặc CPU node vượt 75% qua hai mẫu liên tiếp.

Trên máy k6, nạp `BIN_LOAD_TEST_TOKEN`, `TEST_EMAIL` và `TEST_PASSWORD` vào môi trường PowerShell qua kênh bí mật. Chạy từ thư mục gốc repo.

```powershell
$env:TARGET_RPS = '5'
$env:TEST_SECONDS = '60'
$env:RUN_TAG = 'prod-05-' + (Get-Date -Format yyyyMMddHHmmss)
$out = New-Item -ItemType Directory -Path (Join-Path $env:TEMP $env:RUN_TAG)
Copy-Item -LiteralPath './scripts/load-testing/production-read.k6.js' -Destination $out.FullName
$mount = 'type=bind,source=' + $out.FullName + ',target=/work'
$image = 'grafana/k6:1.5.0@sha256:2072ea9eafa596532d9aee0cc0e0a50cfb0e7fb703981a46179af5f4f22c5ea4'
docker run --rm --mount $mount --workdir /work `
  -e BIN_LOAD_TEST_TOKEN -e TEST_EMAIL -e TEST_PASSWORD `
  -e TARGET_RPS -e TEST_SECONDS -e RUN_TAG $image run `
  --log-format raw --console-output "$env:RUN_TAG-requests.jsonl" `
  --out "json=$env:RUN_TAG-metrics.json.gz" production-read.k6.js
$LASTEXITCODE | Set-Content -LiteralPath (Join-Path $out.FullName 'exit.txt')
```

Script kiểm tra một yêu cầu công khai giữ quota 100, đăng nhập Seller một lần rồi thử tuần tự cả 18 luồng. Chỉ bắt đầu đo khi mọi tuyến có JSON hợp lệ và Gateway trả header quota riêng. Trong khi đo, script dừng khi phản hồi lỗi, quota hết hiệu lực, máy phát bỏ lượt hoặc p95 vượt một giây sau giai đoạn đầu. Giữ tệp tổng hợp, log, metrics nén, mã thoát và biểu đồ CPU, lỗi Gateway của cùng khung thời gian.

## Đóng cửa sổ đo

Quota riêng tự hết hiệu lực theo `BIN_LOAD_TEST_UNTIL`. Để đóng sớm hoặc xóa cấu hình sau khi đo, gỡ bốn biến khỏi Gateway rồi chờ rollout. Sau đó xóa Secret dành riêng cho lượt đo.

```bash
kubectl -n bin-ecommerce-app set env deployment/bin-ecommerce-api-gateway \
  --containers=api-gateway BIN_LOAD_TEST_IP- BIN_LOAD_TEST_TOKEN- \
  BIN_LOAD_TEST_UNTIL- BIN_LOAD_TEST_MAX_RPS-
kubectl -n bin-ecommerce-app rollout status deployment/bin-ecommerce-api-gateway --timeout=120s
kubectl -n bin-ecommerce-app delete secret bin-ecommerce-load-test
```
