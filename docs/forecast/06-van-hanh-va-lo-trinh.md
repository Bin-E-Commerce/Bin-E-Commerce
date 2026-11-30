# 06 · Vận hành demo và lộ trình sau MVP

**Mục tiêu:** Chạy được một shop thật trong môi trường demo với đơn hàng giả lập, phục hồi rõ ràng khi lỗi, và có đường nâng cấp sang cập nhật theo lịch.

Lượt P0 đã có [kết quả đo và diễn tập phục hồi](ket-qua-p0-van-hanh-demo.md).
P1 dùng [CronJob mỗi ngày và retry riêng theo shop](ket-qua-p1-tao-du-bao-hang-ngay.md).

## 1. Chuẩn bị môi trường

1. Dùng môi trường chỉ chứa shop và giao dịch demo. Mở khóa bằng quyền dashboard hợp lệ, chạy seed local trước khi tạo dự báo.
2. Khởi động [bộ Compose demo](../../scripts/forecast-demo/compose.yml) theo [hướng dẫn chạy demo](ket-qua-p1-tao-du-bao-hang-ngay.md#kiểm-chứng-trên-docker-demo). Redis của AI giữ snapshot trên volume riêng. Gateway và Auth dùng Redis chung cho giới hạn lưu lượng và cache quyền. Kiểm tra Seller có thể gọi AI qua `AI_SERVICE_URL` và các token nội bộ được nạp từ cấu hình runtime.
3. Web bật thẻ mặc định. Đặt `NEXT_PUBLIC_SELLER_FORECAST_ENABLED=false` và build lại Web để ẩn thẻ và dừng truy vấn Forecast từ Web. Luồng tạo demo cần cả `NEXT_PUBLIC_SELLER_FORECAST_MANUAL_ENABLED=true` trên Web và `SELLER_FORECAST_MANUAL_ENABLED=true` ở Seller Service. Seller Service vẫn kiểm tra quyền shop khi nhận GET hoặc POST.
4. Tạo snapshot khi chuỗi demo đã sẵn sàng. Ghi `cutoffDate`, `generatedAt`, phương pháp và ảnh chụp bảng sai số. Reload để kiểm tra GET đọc đúng snapshot.

## 2. Giới hạn tải và số liệu vận hành

| Tín hiệu                                                                 | Đo ở đâu                                           | Mục đích                                                                     |
| ------------------------------------------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| Độ trễ GET/POST và thời gian Order/AI/Redis                              | HTTP qua Gateway và log từng bước cùng `requestId` | Đo truy vấn lịch sử ở Order, fit/backtest ở AI và publish snapshot qua Redis |
| Kết quả `ready`, `insufficient_history`, `not_generated`, lỗi downstream | API và ghi nhận nội bộ với nhãn cardinality thấp   | Nhìn ra tỷ lệ lỗi, độ phủ và trường hợp shop thiếu dữ liệu                   |
| `ridge` hay `seasonal_naive`                                             | Snapshot AI                                        | Biết tỷ lệ Ridge thắng baseline trên các mốc đo                              |
| Lease contention, timeout và Redis lỗi                                   | AI và Seller                                       | Xác định POST đồng thời, lock hết hạn hoặc hạ tầng lỗi                       |
| Tuổi snapshot theo ngày cắt                                              | Seller phục vụ GET                                 | Theo dõi cập nhật theo lịch và lỗi qua ngày                                  |

Ngân sách P0 trên shop demo đã seed là **GET ≤ 1 giây** và **POST ≤ 5 giây**. Khi phục hồi sau restart, dùng phản hồi Forecast đúng dữ liệu làm mốc riêng với health probe. Giới hạn chuỗi 180 ngày và một lần tạo đang chạy trên mỗi shop/ngày. Log các bước chỉ dùng `requestId` để đối chiếu thời gian. [Cách chạy và số liệu P0](ket-qua-p0-van-hanh-demo.md)

## 3. Tình huống lỗi và cách xử lý

| Tình huống                                | Hành vi người dùng thấy                                                                                                                        | Việc cần làm                                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chưa có snapshot hôm nay                  | Thẻ hiện chưa có, cho phép tạo nếu môi trường demo bật                                                                                         | Kiểm tra cutoff Việt Nam, job hoặc thao tác tạo                                                                                                            |
| Redis flush/eviction                      | GET hiện chưa có nếu xác nhận key đã mất                                                                                                       | Tạo lại từ đúng ngày cắt và chuỗi nguồn; theo dõi nguyên nhân mất key                                                                                      |
| Redis của AI hoặc AI mất kết nối          | API Forecast trả `503`. Overview tiếp tục đọc từ Order và Product.                                                                             | Khởi động lại dịch vụ, kiểm tra health rồi GET snapshot trước khi gửi POST.                                                                                |
| Order mất kết nối                         | Khi overview trả `502`, Web vẫn hiện snapshot Forecast đã xác nhận được ở chế độ chỉ đọc. API POST tạo mới trong lúc thiếu snapshot trả `503`. | Kiểm tra POST `201` rồi GET đọc lại bản vừa tạo sau khi Order phục hồi.                                                                                    |
| Redis của Gateway/Auth mất kết nối        | Yêu cầu có thể lỗi hoặc hết thời gian chờ ở Gateway trước khi tới Seller.                                                                      | Khôi phục Redis của Gateway/Auth trước. Dùng request ID để xác định lỗi thuộc bộ giới hạn lưu lượng hay pipeline Forecast.                                 |
| Lần tạo bị timeout                        | Có thể đọc lại sau; nếu đã ghi, nhận đúng snapshot                                                                                             | Đọc GET trước khi POST lại, phân biệt mất response và phép tính lỗi                                                                                        |
| Số liệu nguồn sai                         | Đánh dấu kỳ ảnh hưởng khi kiểm tra nội bộ và dừng tạo ngày tiếp theo nếu cần                                                                   | Chốt lại truy vấn parity và kịch bản dữ liệu; MVP tạo mới ở cutoff tiếp theo. Trường hợp sửa kết quả đã công bố cần luồng quản trị có truy vết ở phase sau |
| Tính năng gây lỗi hoặc không đạt deadline | Cờ Web tắt cả thẻ và request. Cờ Seller Service chặn endpoint POST.                                                                            | Dùng các cờ ở mục chuẩn bị môi trường. Dùng bản HTML cho phần demo nếu dịch vụ chưa đạt.                                                                   |

## 4. Các pha sau hai ngày

| Pha                    | Triển khai                                                                                                                                                                                                     | Điều kiện chuyển pha                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| P0 · MVP               | Shop demo, API manual, Ridge và baseline, snapshot Redis và dashboard                                                                                                                                          | Hoàn tất [bảng nghiệm thu](ket-qua-p0-van-hanh-demo.md), đo độ trễ và có evidence              |
| P1 · Cập nhật mỗi ngày | Tác vụ chạy sau khi ngày Việt Nam đóng. Lấy danh sách shop đủ điều kiện từ Seller, chia batch nhỏ và dùng chung pipeline/lease. Đưa thao tác tạo khỏi luồng người bán thật                                     | Mốc có thể chạy lại an toàn, có báo cáo shop lỗi, không bỏ qua ngày im lặng                    |
| P2 · Đánh giá thực tế  | Lưu vintage dữ liệu và dự báo đã công bố theo từng mốc với retention đã duyệt. Chốt một quy tắc về thời điểm đáp án ổn định, chấm tuần phát sinh sau khi mở tính năng, tách nhóm shop theo quy mô/dữ liệu thưa | Đo ngoài mẫu cho từng phương pháp và chính sách chọn, biết tác động của hoàn tất/trả hàng muộn |
| P3 · Cải thiện         | Sau khi có báo cáo, thử lịch khuyến mãi biết trước, doanh thu SKU hoặc LightGBM theo nhiều chuỗi. Giữ cùng cutoff/chấm và chi phí chạy, tăng phiên bản khi thay mô hình                                        | Cải thiện lặp lại qua nhiều shop và chấp nhận được về vận hành                                 |

P1 dùng Kubernetes CronJob lúc 00:15 giờ Việt Nam, đồng bộ theo image release Seller. Prometheus báo khi đã qua cửa sổ 15 phút mà scheduler chưa tạo Job hoặc khi Job của kỳ hiện tại bị đánh dấu thất bại. Nếu scheduler khôi phục trong ngày, Kubernetes có thể tạo bù tới 22:15. Retry riêng là lệnh vận hành và chỉ chấp nhận ngày Việt Nam hiện tại. P2 cần quyết định retention và data model riêng vì snapshot Redis 8 ngày phục vụ dashboard và điều tra ngắn hạn. [ADR-001](adr-001-ridge-va-snapshot.md)
