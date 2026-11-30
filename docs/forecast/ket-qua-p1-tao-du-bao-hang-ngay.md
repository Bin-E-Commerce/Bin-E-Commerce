# P1 · Tự động tạo dự báo mỗi ngày

CronJob của Seller chạy lúc **00:15 giờ Việt Nam**. Mỗi lượt chốt một ngày cắt, duyệt shop đang hoạt động và chưa khóa tài chính theo lô 25, với tối đa hai shop xử lý song song. Job dùng chung dữ liệu Order, pipeline AI và snapshot Redis với luồng tạo thủ công. [Manifest CronJob](../../infra/k8s/apps/seller-service/forecast-cronjob.yaml) · [Entrypoint của job](../../services/seller-service/src/scripts/run-seller-daily-forecast.ts)

## Chạy lại và xử lý từng shop lỗi

- Job tra snapshot hiện tại trước khi gọi Order. Chạy lại cùng shop và ngày cắt trả về snapshot đã có với cùng `generatedAt`. AI dùng lease theo shop và ngày để phân xử khi hai writer đến cùng lúc.
- Với `502`, `503` hoặc `504`, job thử lại tối đa hai lần sau 2 và 4 giây. `409` có một lượt retry riêng sau 15 giây để chờ trọn TTL của lease Redis. Sau mỗi khoảng chờ, job kiểm tra lại điều kiện của đúng shop đó. Mỗi shop có tối đa bốn lần gọi pipeline khi gặp cả hai nhóm lỗi. Snapshot `insufficient_history` được lưu và tính là hoàn tất.
- Shop còn lỗi được ghi trong sự kiện `forecast.job.shop.failed` với `shopId`, `cutoffDate`, `attempt` và `requestId`. Job báo thất bại sau khi xử lý các shop còn lại. `backoffLimit: 0` giữ Kubernetes khỏi khởi động lại cả batch. Dùng `--shop-id=<uuid> --cutoff=<ngày-ghi-trong-log>` để chỉ chạy lại shop đó.
- CLI chấp nhận ngày Việt Nam hiện tại. Retry cùng ngày tránh tạo dự báo kỳ cũ từ dữ liệu đã được Order cập nhật sau cutoff. Báo cáo shop chứa ID, trạng thái và thông tin từng lần chạy.

## Kiểm chứng trên Docker demo

Chạy một project demo mới từ thư mục gốc repo. Fixture chỉ chặn ba lượt đầu của shop B trên API lịch sử. Shop A đi qua Order thật ngay từ lượt đầu. Sau ba lỗi, shop B đi qua Order thật khi được chạy riêng. [Kịch bản kiểm chứng](../../scripts/forecast-demo/p1/verify.cjs)

```powershell
$run = 'p1-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
try {
    ./scripts/forecast-demo/start.ps1 -RunId $run
    node ./scripts/forecast-demo/p1/verify.cjs $run
    if ($LASTEXITCODE -ne 0) { throw 'Kiểm chứng P1 chưa đạt.' }
} finally {
    if (Test-Path "node_modules/.cache/forecast-demo/$run/local.env") {
        ./scripts/forecast-demo/start.ps1 -RunId $run -Stop
    }
}
```

Lượt kiểm chứng lại ngày **30/11/2026** đạt **8/8 kiểm tra tích hợp** với 1.085 đơn giả lập của shop A, gồm ca lease Redis bị bỏ lại. [Bằng chứng lượt mới](evidence/plan06/p1-recheck.json) · [Bằng chứng trước bản sửa](evidence/plan06/p1-local.json)

| Kịch bản                                         | Kết quả                                                                                               |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Ba lỗi Order `503` của B trong lượt chạy toàn bộ | A có 7 điểm dự báo. B được thử lại thêm hai lần rồi có log lỗi riêng.                                 |
| Retry riêng B sau khi Order phục vụ trở lại      | Chỉ B được gọi và lưu một snapshot `insufficient_history`. A giữ nguyên nội dung và thời điểm tạo.    |
| Chạy lại cùng ngày                               | Tạo mới 0 bản, dùng lại 2 bản. Cả hai giữ nguyên SHA-256 và `generatedAt`. Order nhận 0 truy vấn mới. |
| Kiểm tra ranh giới vận hành                      | Lệnh từ chối ngày cũ. Job toàn bộ và lệnh theo shop đều bỏ qua shop khóa tài chính.                   |
| Đọc qua Gateway                                  | GET trả `200` và đúng bản do job tạo cho A.                                                           |
| Lease Redis của B còn hiệu lực khi AI đã dừng    | Lượt đầu nhận `409`. Job chờ 15 giây rồi tự tạo snapshot ở lượt thứ hai. A giữ nguyên snapshot.       |

## Bật lịch trên Kubernetes

Manifest bootstrap đặt `suspend: true` để chờ image Seller chứa entrypoint P1. Workflow release chuyển manifest lên K3s. Sau khi các Deployment và smoke test bắt buộc thành công, script kiểm tra entrypoint trong pod Seller, đồng bộ CronJob sang đúng image release rồi đọc lại cấu hình từ API server. Rollout đầu tiên bật lịch. Các rollout tiếp theo giữ trạng thái tạm dừng do vận hành đặt. Nếu cập nhật lỗi, rollback khôi phục toàn bộ spec trước đó hoặc dọn CronJob mới tạo. [Script rollout](../../scripts/deploy-production.sh)

`concurrencyPolicy: Forbid` tránh hai lượt lịch chạy chồng nhau. Scheduler có thể tạo bù lượt 00:15 đến **22:15 cùng ngày**. Job có tối đa một giờ để hoàn thành sau khi được tạo. `SellerForecastScheduleMissed` báo sau **00:30** nếu lịch đang bật và Kubernetes chưa tạo Job. `SellerForecastJobFailed` báo khi Job theo lịch của kỳ hiện tại được Kubernetes đánh dấu thất bại. Đọc log của Job để tìm shop cần retry. Bộ observability nạp rule và quyền đọc CronJob, Job qua quy trình triển khai riêng. [Rule Prometheus](../../infra/k8s/observability/manifests/metrics/prometheus.yaml) · [Triển khai observability](../../scripts/deploy-observability.sh)

CI truyền hai SHA của mỗi lần push lên `main` cho Build Images. Deploy Production dùng manifest của đúng lượt build để biết image nào đã build và scan thành công. Khi build lại thủ công, điền `base_sha` và `commit_sha` của phạm vi cần phát hành. Khi deploy thủ công, dùng `release_sha` và `build_run_id` của lượt Build Images thành công tương ứng.

Kiểm chứng local đã render hai overlay, thử sáu kịch bản rollout với Kubernetes API giả lập và dùng Promtool để đối chiếu các mốc trước hạn, hụt lịch, tạo bù, lần cài đầu và tạm dừng lịch. Việc đối chiếu lượt chạy do scheduler tạo dùng trạng thái Job trên cụm sau release.

Để chạy riêng một shop, tạo Job từ template đã triển khai với hai giá trị lấy từ log lỗi. Job lấy cùng image và cấu hình của CronJob.

```powershell
$namespace = 'bin-ecommerce-app'
$shopId = '<shopId>'
$cutoff = '<cutoffDate>'
$name = 'forecast-retry-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$job = kubectl -n $namespace create job $name --from=cronjob/bin-ecommerce-seller-forecast --dry-run=client -o json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Không đọc được template của CronJob.' }
$job.spec.template.spec.containers[0] | Add-Member -NotePropertyName args -NotePropertyValue @("--shop-id=$shopId", "--cutoff=$cutoff") -Force
$job | ConvertTo-Json -Depth 40 | kubectl -n $namespace create -f -
```
