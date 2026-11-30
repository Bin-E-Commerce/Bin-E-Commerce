# Kết quả P0 · Vận hành demo Forecast

**Ngày kiểm chứng lại 29/11/2026 theo giờ Việt Nam.** Shop A có **1.085 đơn giả lập** trong 180 ngày. Request đăng nhập ở Auth/Keycloak local, rồi đi qua Gateway và Seller. AI chọn Ridge và tạo 7 điểm với tổng **47.811.338,51 ₫**. [Cấu hình demo](../../scripts/forecast-demo/compose.yml) · [Số đo và request ID của lượt kiểm chứng lại](evidence/plan06/p0-recheck.json)

## Chạy lại P0

Từ thư mục gốc repo, dùng PowerShell 7, Node.js và Docker Desktop. Các cổng local của bộ demo cần trống để tạo một project mới.

```powershell
pwsh -File scripts/forecast-demo/p0/run.ps1
```

Lệnh mặc định build image từ mã hiện tại, seed dữ liệu demo, chạy 60 mẫu HTTP rồi lần lượt dừng và khởi động Redis riêng của Forecast, Order và AI. Chỉ dùng `-SkipBuild` khi các image demo đã được build từ mã cần đo. Runner ghi JSON vào `node_modules/.cache/forecast-demo/<RunId>/p0-local.json`, trả mã lỗi nếu có điều kiện nghiệm thu trượt và dừng stack sau phép đo. Log ghép theo request ID, giữ thời lượng từng bước. [Runner](../../scripts/forecast-demo/p0/run.ps1) · [Phép đo](../../scripts/forecast-demo/p0/measure.cjs)

## Độ trễ trên cấu hình có Redis AI riêng

| Thao tác                    |       Thành công |       p50 |       p95 |     Chậm nhất |   Ngưỡng |
| --------------------------- | ---------------: | --------: | --------: | ------------: | -------: |
| GET snapshot đã tạo         | 30/30 · HTTP 200 |  38,38 ms |  64,67 ms |  **68,32 ms** | 1.000 ms |
| POST tạo snapshot mới       | 20/20 · HTTP 201 | 198,74 ms | 368,42 ms | **465,94 ms** | 5.000 ms |
| POST lặp khi đã có snapshot | 10/10 · HTTP 200 |  26,24 ms |  37,58 ms |  **37,58 ms** | 5.000 ms |

Cả **60 mẫu** nằm trong ngưỡng. Dùng một client và gửi tuần tự trên Docker local. Đo từ lúc gửi HTTP đến khi đọc hết response. p50 và p95 lấy theo hạng gần nhất. Mỗi POST tạo mới đi qua truy vấn Order, fit/backtest ở AI và ghi Redis. Giữa các mẫu POST tạo mới, chuyển snapshot cũ sang khóa dự phòng có cùng TTL trong Redis của project thử nghiệm. Đăng nhập, thao tác chuyển khóa và lệnh Docker đứng ngoài đồng hồ HTTP.

## Thời gian từng bước tạo mới

| Bước                                    | Mẫu ghép theo request ID |      p50 |       p95 |
| --------------------------------------- | -----------------------: | -------: | --------: |
| Order phục vụ API đọc lịch sử doanh thu |                    20/20 |   153 ms |    285 ms |
| AI chờ slot CPU rồi fit và backtest     |                    20/20 | 4,288 ms | 11,437 ms |
| AI gọi Redis để publish snapshot        |                    20/20 | 0,667 ms |   1,74 ms |

Ba phép đo bao phủ từng phần của request. Tổng thời gian POST còn gồm xác thực, truyền qua các service, tra cache, chuẩn hóa lịch sử và kiểm tra snapshot.

## Diễn tập phục hồi

Dừng từng container bằng Docker Compose. Tính thời gian từ trước lệnh `start`, sau đó đo song song health nội bộ và thao tác Forecast qua Gateway. Runner đợi 400 ms giữa các lần thử trong cửa sổ đo 45 giây. Redis và AI đạt khi GET trả đúng snapshot cũ, gồm cả `generatedAt`. Order đạt khi POST thiếu cache trả `201` rồi GET trả đúng bản vừa tạo.

| Dịch vụ bị dừng    | Trong lúc lỗi                                                                                                            |  Health | Forecast phục hồi |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------: | ----------------: |
| Redis riêng của AI | Health AI vẫn thành công. Forecast GET/POST trả `503`, AI trả `FORECAST_UNAVAILABLE`, overview `200`.                    | 1,243 s |       **1,116 s** |
| Order              | GET và POST lặp có snapshot trả `200`. Khi thiếu snapshot, POST trả `503` và Redis chưa có khóa mới. Overview trả `502`. | 3,676 s |       **3,885 s** |
| AI                 | Forecast GET/POST trả `503`, overview `200`.                                                                             | 5,872 s |       **5,209 s** |

**16/16 điều kiện đạt**, gồm 14 kiểm tra trong các kịch bản lỗi và phục hồi, một kiểm tra đối chiếu log và một kiểm tra ngân sách độ trễ. Các mốc trên là lần probe thành công đầu tiên quan sát được, tính trên Docker local với một shop. Test Web xác nhận khi tải mới trang và overview trả `502`, snapshot Forecast sẵn có vẫn hiện ở chế độ chỉ đọc. Trang ẩn snapshot nếu overview trả `401`, `403` hoặc `404`.

## Phát hiện và thay đổi cấu hình

Lượt đầu dùng chung Redis cho AI, Gateway và Auth. Dừng Redis làm AI trả `503` đúng hợp đồng. Qua Gateway, POST trả `500`, GET Forecast và overview chạm timeout 12 giây của client. Log Gateway ghi `MaxRetriesPerRequestError` ở lớp giới hạn lưu lượng. Khi Redis trở lại, GET đọc được đúng snapshot và overview trả `200`. [Lượt Redis dùng chung](evidence/plan06/p0-shared-redis.json)

Bộ Compose demo giờ dùng `forecast-redis` riêng cho AI và giữ `redis` cho Gateway/Auth. Runner chờ cả hai Redis trả `PONG` trước khi khởi động app. Phạm vi nghiệm thu P0 là bộ demo local với cấu hình này. [Compose demo](../../scripts/forecast-demo/compose.yml) · [Script khởi động](../../scripts/forecast-demo/start.ps1)

Lượt P0 trước bản sửa đo thời điểm health probe thành công rồi mới gọi Forecast. [Số liệu lượt cũ](evidence/plan06/p0-local.json)
