# Báo cáo đo tải API đọc sản phẩm trên production

## Kết quả chính

**Product Service duy trì 170 người dùng ảo đang duyệt đồng thời trong 80 giây** trên một pod. Với hai request mỗi 20 giây cho mỗi người, tải thực tế là **17 request/giây**. Tất cả 1.360 request hợp lệ và p95 toàn lượt duyệt là **417,5 ms**. Bậc 180 người dùng ảo dừng sớm khi chạm ngưỡng giới hạn CPU.

Trong phép đo gửi API theo nhịp cố định, bậc cao nhất chạy đủ thời lượng là **16 request/giây trong 60 giây**, với 960/960 phản hồi hợp lệ và p95 **425,9 ms**.

Qua API Gateway, tải từ một IP duy trì **3,304 request/giây** và gặp HTTP 429 ở bậc 3,581 request/giây thực tế.

## Kết quả qua API Gateway

Ngày 07/12/2026, API đọc sản phẩm của Bin E-Commerce duy trì **3,304 request/giây từ một IP trong 125 giây**, với **413/413 phản hồi HTTP 200 hợp lệ**. Ở bậc này, p95 chung là **157 ms**, p95 cao nhất trong ba luồng là **188 ms** ở tìm kiếm và phản hồi chậm nhất là **472 ms**. Khi tăng lên **3,581 request/giây thực tế**, Gateway trả **HTTP 429** sau **55,87 giây**.

### Cách đo qua Gateway

- Môi trường `production` được xác nhận qua `GET /api/v1/health`. Lượt chính chạy từ 16:28:25 đến 16:34:43 (UTC+7). Máy chạy Node.js 22.19.0 gửi request qua HTTPS tới `api.binecommerce.site`, với tối đa hai request đang chờ phản hồi. [Khai báo production Ingress](../../infra/k8s/ingress/api-gateway.yaml#L27)
- Tải lặp theo thứ tự danh sách, chi tiết, tìm kiếm, chi tiết. Danh sách dùng `GET /api/v1/products` với `pageSize=10` và tối đa hai trang. Tìm kiếm dùng cùng endpoint với tham số `search`. Chi tiết dùng `GET /api/v1/products/:id` và luân phiên qua tối đa tám sản phẩm công khai. [Controller sản phẩm của API Gateway](../../services/api-gateway/src/modules/product/product-proxy.controller.ts#L37)
- Độ trễ tính từ lúc client gửi request đến khi nhận xong body. p50 và p95 tính theo phương pháp nearest-rank trên phản hồi HTTP 200 có JSON đúng cấu trúc. Chi tiết phải trả đúng ID được yêu cầu.
- Bậc đạt yêu cầu khi p95 của mỗi luồng không vượt 500 ms, không có lỗi và máy gửi được ít nhất 98% số request dự kiến. Trình đo dừng gửi khi gặp phản hồi lỗi, hết thời gian chờ 4 giây hoặc có ba phản hồi liên tiếp chậm hơn 750 ms.

### Kết quả theo bậc tải qua Gateway

| Mục tiêu (req/s) | Thực tế (req/s) | Thời lượng (giây) | HTTP 200 hợp lệ | p50 chung (ms) | p95 chung (ms) | Chậm nhất (ms) | Kết quả         |
| ---------------: | --------------: | ----------------: | --------------: | -------------: | -------------: | -------------: | --------------- |
|             2,50 |           2,477 |             65,01 |         161/161 |            106 |            204 |            419 | Đạt             |
|             3,00 |           3,000 |             65,01 |         195/195 |             83 |            175 |            380 | Đạt             |
|             3,30 |           3,304 |            125,01 |         413/413 |             80 |            157 |            472 | Đạt             |
|             3,60 |           3,581 |             56,12 |         200/201 |             80 |            165 |            717 | Dừng ở HTTP 429 |

Máy đo bỏ qua hai lượt gửi ở bậc 2,50 và một lượt ở bậc 3,60 để giữ giới hạn đồng thời và tránh dồn tải. Tổng cộng có 970 request trong bốn bậc, gồm 969 phản hồi HTTP 200 hợp lệ và một phản hồi HTTP 429. Số phản hồi 5xx và timeout đều bằng 0. Thời lượng bậc cuối kết thúc sau khi nhận xong request đã gửi.

| Luồng     | Mẫu tại bậc 3,30 req/s | p50 (ms) | p95 (ms) | Chậm nhất (ms) |
| --------- | ---------------------: | -------: | -------: | -------------: |
| Danh sách |                    104 |       89 |      125 |            463 |
| Tìm kiếm  |                    103 |      125 |      188 |            472 |
| Chi tiết  |                    206 |       58 |      101 |            466 |

### Giới hạn qua Gateway

Header production `x-ratelimit-limit-api-gateway-global` trả giá trị `100` và header thời gian đặt lại ban đầu trả `60` giây. Trong lần kiểm tra đầu, bộ đếm còn lại của danh sách và tìm kiếm giảm từ `99` xuống `98`, còn chi tiết trả `99` ở request đầu tiên. Với tải chia đều giữa hai handler, giới hạn cấu hình tương ứng khoảng `2 × 100 / 60 ≈ 3,33 req/s` từ một IP. [Cấu hình rate limit của API Gateway](../../services/api-gateway/src/app.module.ts#L45)

Ở bậc cuối, handler danh sách và tìm kiếm nhận 101 request. Trong đó 100 request trả HTTP 200, rồi request danh sách kế tiếp nhận HTTP 429 kèm `retry-after-api-gateway-global: 60`. Handler chi tiết trả HTTP 200 cho cả 100 request. p95 ở bậc cuối lần lượt là 165 ms cho danh sách, 172 ms cho tìm kiếm và 134 ms cho chi tiết. Một phản hồi danh sách mất 717 ms, và cả ba p95 vẫn dưới mốc 500 ms khi Gateway bắt đầu giới hạn.

Health check sau khi dừng tải trả HTTP 200 với `status=ok` và `environment=production`. Sau khi hết thời gian chờ, request kiểm tra lại danh sách lúc 16:35:45 (UTC+7) trả HTTP 200 trong 383 ms và bộ đếm còn 99 lượt.

Ba luồng đọc này chiếm hai bộ đếm, nên tải dồn vào danh sách hoặc tìm kiếm sẽ có mức giới hạn thấp hơn tải chia đều. Phép đo này phản ánh giới hạn của Gateway từ một IP với cơ cấu tải đã lấy mẫu.

## Đo trực tiếp Product Service trên production

### Môi trường và cách đo

- Chạy trình đo Python 3.12 trên node EC2 production qua AWS Systems Manager. Request đi qua `ClusterIP:3008` tới một pod Product Service sẵn sàng. Pod có giới hạn **300 millicore CPU** và **384 MiB RAM**. Health check nội bộ xác nhận `service=product-service`, `environment=production` và PostgreSQL `up`. [Khai báo Product Service và giới hạn tài nguyên](../../infra/k8s/apps/product-service/deployment.yaml#L41) · [Đường vận hành qua SSM](../ci-cd/runbook.md#L45)
- Giữ cùng ba luồng đọc với tỷ lệ 25% danh sách, 25% tìm kiếm và 50% chi tiết. HTTP 200 chỉ được tính là hợp lệ khi JSON đúng cấu trúc và chi tiết trả đúng ID. Tải trong bảng là số request do trình đo tạo thêm, trên nền lưu lượng production tại thời điểm chạy.
- Một bậc đạt yêu cầu khi hoàn thành đủ thời lượng, gửi ít nhất 98% request dự kiến, không có lỗi và p95 của từng luồng không vượt 500 ms. Trình đo dừng sớm khi gặp lỗi, khi có ít nhất bốn phản hồi trên 750 ms trong 20 phản hồi gần nhất hoặc khi chạm ngưỡng tài nguyên.
- CPU và tỷ lệ chu kỳ bị giới hạn CPU lấy từ cgroup của container, theo cửa sổ khoảng 5 giây. Trình đo dừng nếu có hai cửa sổ liên tiếp vượt ngưỡng 270 millicore CPU pod, 35% chu kỳ bị giới hạn CPU hoặc 75% CPU node. Các ngưỡng dừng về bộ nhớ là 320 MiB ở container hoặc dưới 768 MiB bộ nhớ khả dụng ở node.

Lần thử trung gian ở bậc 11 request/giây dừng sau một `RemoteDisconnected` trên kết nối đã nhàn rỗi. Một health check dùng lại kết nối sau lượt đầu cũng không nhận được HTTP. Hai mẫu đó nằm ngoài kết quả công suất. Trình đo sau đó mở kết nối mới cho health check và cho mỗi lần dùng lại worker đã nhàn rỗi quá hai giây. Các lần xác nhận sau chỉnh sửa đều dùng quy tắc kết nối này.

### Kết quả theo bậc tải trực tiếp

Các lượt đo diễn ra từ 16:45:22 đến 16:58:52 ngày 07/12/2026 (UTC+7). Có 5.841 phản hồi HTTP 200 hợp lệ trong các bậc dưới đây. Thời lượng ở các bậc dừng sớm bao gồm cả thời gian chờ request cuối hoàn tất.

| Lượt                | Mục tiêu (req/s) | Thực tế (req/s) | Thời lượng (giây) | HTTP 200 hợp lệ | p95 chung (ms) | Đỉnh CPU (m) | Đỉnh chu kỳ giới hạn CPU (%) | Kết quả               |
| ------------------- | ---------------: | --------------: | ----------------: | --------------: | -------------: | -----------: | ---------------------------: | --------------------- |
| Tăng tải lần đầu    |                5 |            5,00 |             35,00 |         175/175 |           70,8 |        129,8 |                         16,0 | Đạt                   |
| Tăng tải lần đầu    |               10 |           10,00 |             40,00 |         400/400 |          161,1 |        176,6 |                         20,0 | Đạt                   |
| Tăng tải lần đầu    |               20 |           19,41 |             10,36 |         201/201 |          595,8 |        297,7 |                         94,0 | Dừng theo ngưỡng CPU  |
| Bắt đầu ở 12        |               12 |           10,89 |              4,50 |           49/49 |          983,4 |        280,5 |                         73,3 | Dừng vì phản hồi chậm |
| Xác nhận 90 giây    |                5 |            5,00 |             20,00 |         100/100 |          132,9 |        121,4 |                         17,4 | Đạt                   |
| Xác nhận 90 giây    |               10 |           10,00 |             90,00 |         900/900 |          148,5 |        177,9 |                         21,6 | Đạt                   |
| Xác nhận 90 giây    |               11 |           11,00 |             90,00 |         990/990 |          159,5 |        164,3 |                         15,7 | Đạt                   |
| Tăng dần sau làm ấm |                5 |            5,00 |             15,00 |           75/75 |          108,4 |        131,0 |                         15,4 | Đạt                   |
| Tăng dần sau làm ấm |               10 |           10,00 |             25,00 |         250/250 |          209,9 |        202,3 |                         26,0 | Đạt                   |
| Tăng dần sau làm ấm |               12 |           12,00 |             60,00 |         720/720 |          209,6 |        197,6 |                         22,0 | Đạt                   |
| Tăng dần sau làm ấm |               14 |           14,00 |             60,00 |         840/840 |          262,7 |        200,7 |                         28,0 | Đạt                   |
| Tăng dần sau làm ấm |               16 |           16,00 |             60,00 |         960/960 |          425,9 |        225,0 |                         36,0 | Đạt                   |
| Tăng dần sau làm ấm |               18 |           18,00 |             10,06 |         181/181 |          344,2 |        238,1 |                         42,0 | Dừng theo ngưỡng CPU  |

Ở bậc **16 request/giây**, p95 theo luồng là **290,1 ms** cho danh sách, **349,6 ms** cho tìm kiếm và **488,3 ms** cho chi tiết. p95 chung là **425,9 ms**, p99 là **604,2 ms** và phản hồi chậm nhất là **836,3 ms**. Đỉnh CPU của container là **225 millicore**, RAM đạt **83,1 MiB**, còn CPU toàn node cao nhất là **38,8%**.

Ở bậc **18 request/giây**, trình đo dừng sau **10,06 giây** khi container bị giới hạn CPU trong hai cửa sổ liên tiếp, với đỉnh **42% số chu kỳ**. Cả 181 phản hồi đều hợp lệ. Ở bậc mục tiêu **20 request/giây** của lượt đầu, CPU pod đạt **297,7 trên 300 millicore**, đỉnh **94% số chu kỳ** bị giới hạn CPU và p95 chung lên **595,8 ms**. Tỷ lệ chu kỳ bị giới hạn mô tả số chu kỳ cgroup có throttling, còn CPU millicore đo lượng CPU container thực dùng.

Ở lượt bắt đầu ngay tại mục tiêu 12 request/giây sau giai đoạn nhàn rỗi, p95 là **983,4 ms** trong 49 phản hồi trước khi dừng sớm. Khi tăng qua bậc 5 và 10 trước, bậc 12 chạy đủ 60 giây với p95 **209,6 ms**. Kết quả 16 request/giây áp dụng cho lượt tăng tải từng bậc và cơ cấu truy vấn đã lấy mẫu.

Sau lượt cuối, health check trực tiếp trả HTTP 200, PostgreSQL báo `up`, pod giữ nguyên và bộ đếm restart vẫn là 3.

## Đo số người dùng ảo duyệt đồng thời

Đo trên cùng Product Service production qua ClusterIP. Mỗi người dùng ảo bắt đầu một lượt duyệt mỗi 20 giây. Một nửa số phiên mở danh sách, nửa còn lại tìm theo từ khóa. Sau đó mỗi phiên mở chi tiết của một sản phẩm trả về từ bước đầu. Các thời điểm bắt đầu được rải đều qua mỗi chu kỳ 20 giây.

Ở mỗi bậc, trình đo ghi số phiên ảo, số lượt duyệt hoàn tất, số request thực tế, độ trễ p95 của từng API và độ trễ p95 từ lúc bắt đầu lượt duyệt đến khi nhận xong chi tiết. Bậc đạt khi đủ thời lượng, tất cả phiên ảo hoàn tất ít nhất một lượt, ít nhất 98% lượt dự kiến hoàn tất, mọi phản hồi hợp lệ và p95 từng API không vượt 500 ms. Các ngưỡng dừng về độ trễ và tài nguyên giữ theo phép đo trực tiếp.

| Lượt đo             | Người dùng ảo | Thực tế (req/s) | Thời lượng (giây) | Lượt duyệt hoàn tất | HTTP 200 hợp lệ | p95 request (ms) | p95 lượt duyệt (ms) | Kết quả           |
| ------------------- | ------------: | --------------: | ----------------: | ------------------: | --------------: | ---------------: | ------------------: | ----------------- |
| Thăm dò             |            50 |            5,00 |             20,00 |               50/50 |         100/100 |            153,4 |               239,3 | Đạt               |
| Thăm dò             |           100 |           10,00 |             20,00 |             100/100 |         200/200 |            291,0 |               412,1 | Đạt               |
| Thăm dò             |           140 |           13,63 |             10,42 |              71/140 |         142/142 |            282,3 |               442,7 | Dừng ở ngưỡng CPU |
| Xác nhận kéo dài    |            50 |            5,00 |             20,00 |               50/50 |         100/100 |            129,4 |               205,9 | Đạt               |
| Xác nhận kéo dài    |            90 |            9,00 |             20,00 |               90/90 |         180/180 |            171,2 |               296,2 | Đạt               |
| Xác nhận kéo dài    |           100 |           10,00 |            100,00 |             500/500 |       1000/1000 |            111,7 |               201,3 | Đạt               |
| Xác nhận kéo dài    |           110 |           11,00 |            100,00 |             550/550 |       1100/1100 |            241,0 |               435,4 | Đạt               |
| Xác nhận kéo dài    |           120 |           11,97 |            100,26 |             600/600 |       1200/1200 |            211,6 |               399,5 | Đạt               |
| Xác nhận kéo dài    |           130 |           13,00 |            100,00 |             650/650 |       1300/1300 |            187,4 |               343,8 | Đạt               |
| Tăng dần sau làm ấm |            50 |            5,00 |             20,00 |               50/50 |         100/100 |            103,0 |               195,3 | Đạt               |
| Tăng dần sau làm ấm |           100 |           10,00 |             20,00 |             100/100 |         200/200 |            179,3 |               377,6 | Đạt               |
| Tăng dần sau làm ấm |           120 |           12,00 |             20,00 |             120/120 |         240/240 |            322,9 |               667,0 | Đạt               |
| Tăng dần sau làm ấm |           130 |           12,95 |             20,08 |             130/130 |         260/260 |            163,5 |               336,6 | Đạt               |
| Tăng dần sau làm ấm |           140 |           14,00 |             80,00 |             560/560 |       1120/1120 |            228,5 |               426,0 | Đạt               |
| Tăng dần sau làm ấm |           150 |           15,00 |             80,00 |             600/600 |       1200/1200 |            237,3 |               415,6 | Đạt               |
| Tăng dần sau làm ấm |           160 |           16,00 |             80,02 |             640/640 |       1280/1280 |            235,8 |               443,7 | Đạt               |
| Tăng dần sau làm ấm |           170 |           17,00 |             80,00 |             680/680 |       1360/1360 |            216,5 |               417,5 | Đạt               |
| Tăng dần sau làm ấm |           180 |           18,00 |             15,22 |             137/720 |         274/274 |            221,8 |               442,3 | Dừng ở ngưỡng CPU |

Các lượt mô phỏng diễn ra từ 17:19:08 đến 17:37:17 ngày 07/12/2026 (UTC+7), với 11.356 phản hồi HTTP 200 hợp lệ trong các bậc đo.

Bậc **170 người dùng ảo** chạy **80 giây** ở **17 request/giây**. Mỗi người hoàn tất đủ bốn lượt, tổng cộng **680 lượt duyệt** và **1.360 request hợp lệ**. p95 lần lượt là **196,9 ms** cho danh sách, **232,8 ms** cho tìm kiếm và **239,5 ms** cho chi tiết. p95 từ đầu đến cuối lượt duyệt là **417,5 ms**.

Bậc mục tiêu **180 người dùng ảo** dừng sau **15,22 giây** vì CPU bị giới hạn trong hai cửa sổ liên tiếp, với đỉnh **52,9% số chu kỳ**. Khi dừng, 137 phiên đã hoàn tất lượt đầu và 274 request đã gửi đều hợp lệ. Health check cuối trả HTTP 200, PostgreSQL báo `up` và pod không tăng bộ đếm restart.

Mốc 170 người dùng là bậc cao nhất duy trì được trong kịch bản hai request mỗi 20 giây, với một pod Product Service và giới hạn tài nguyên hiện tại. Kết quả áp dụng cho luồng duyệt sản phẩm công khai qua ClusterIP. Số người mua đồng thời có giỏ hàng và checkout cần phép đo riêng.
