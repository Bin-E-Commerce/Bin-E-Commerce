# ADR-001 · Huấn luyện Ridge theo shop và phục vụ snapshot theo ngày

- **Trạng thái:** Đề xuất
- **Ngày:** 2026-11-29
- **Phạm vi:** Forecast MVP của Seller Dashboard

## Bối cảnh

Dashboard đã có `grossRevenue` và `revenueTrend`. Nguồn doanh thu do Order Service tính, Seller Service xác định shop từ chủ tài khoản và Gateway kiểm tra quyền trước khi proxy. Nhu cầu mới là dự báo 7 ngày với dữ liệu ngắn, có phép huấn luyện do nhóm thực hiện và có cách so với baseline rõ ràng. Runtime hiện có AI Service Python 3.12, NumPy, FastAPI và Redis.

## Các phương án

| Phương án                                                | Điểm phù hợp                                                                      | Chi phí hoặc giới hạn                                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ridge fit theo shop trong AI Service, lưu snapshot Redis | Có phép fit thực sự, đọc được đóng góp của đầu vào, chạy CPU, dùng hạ tầng sẵn có | Mỗi shop phải đủ lịch sử. Khả năng nắm chương trình khuyến mãi phụ thuộc biến được đưa vào                                                           |
| Seasonal naive làm phương pháp duy nhất                  | Dễ tái lập, dự báo khỏe khi nhịp tuần ổn định                                     | Cũng chính là mốc so sánh. Ít phản ứng với thay đổi ngoài chu kỳ                                                                                     |
| LightGBM hoặc mô hình tiền huấn luyện                    | Có thể thử khi có dữ liệu đa shop hoặc yêu cầu dự báo phức tạp hơn                | Kết quả từ benchmark ngoài cần đánh giá lại cho metric và thời hạn của repo. Mô hình tiền huấn luyện không thể thay thế bằng chứng nhóm tự fit Ridge |
| Huấn luyện trong mỗi GET                                 | Triển khai luồng gọi đơn giản ở giai đoạn thử                                     | Tăng thời gian tải dashboard và tạo tải lặp. Khó biết người dùng đang xem kết quả từ lần tính nào                                                    |

## Quyết định

1. Giữ **Order** làm nguồn chỉ số, **Seller** làm nơi xác định shop và điều phối, **AI** làm nơi fit, đánh giá, lưu và đọc snapshot.
2. Dùng chuẩn hóa cột và Ridge (`alpha=10`) với ngày trong tuần và độ trễ 7, 14, 28 ngày. Plan 02 dùng NumPy để giải cùng bài toán với `StandardScaler` + `Ridge`. Dùng seasonal naive làm baseline và phương án phục vụ khi Ridge không cải thiện trên phép backtest có mẫu số dương.
3. Lưu snapshot kết quả, không lưu tệp model cho MVP. Khóa gồm phiên bản, shop và ngày cắt; snapshot đã tạo giữ nguyên trong ngày. Tính lại mỗi mốc bằng chuỗi đã đóng ngày.
4. Dùng Redis đã có và thao tác tạo công khai có kiểm soát trong môi trường demo. Tác vụ theo lịch và lưu lịch sử dài hạn có kế hoạch riêng. [Vận hành và lộ trình](06-van-hanh-va-lo-trinh.md)

## Hệ quả

- GET và quá trình huấn luyện có vòng đời riêng. Có thể đổi mô hình bằng cách tăng phiên bản mà không thay chỉ số hiển thị.
- Redis là kho kết quả tạm. Mất key tạo trạng thái chưa có dự báo và có thể tính lại. Redis lỗi cần trả lỗi hệ thống rõ ràng.
- Ngày tạo đơn và trạng thái thanh toán/hoàn tất/hoàn tiền có thể được biết ở những thời điểm khác nhau. Backtest dựng lại từ snapshot hiện hành cần được ghi nhãn theo đúng giới hạn dữ liệu. Dự báo đo theo lịch sử thông tin thực sự có tại từng mốc cần lưu daily vintage trước khi đánh giá.
- Người bán xem kết quả tự động do backend chọn. Phần demo gắn nhãn đúng khi Ridge hoặc baseline là phương pháp được phục vụ.

## Điều kiện xem lại

Xem xét thay đổi nếu backtest nhiều shop cho thấy Ridge thường không thắng baseline, nếu cần tái tạo chính xác lịch sử kết quả lâu hơn TTL Redis, hoặc khi cần dùng giá, khuyến mãi và tồn kho làm yếu tố dự báo. Mọi thay đổi cách tính doanh thu cần được thống nhất với chủ sở hữu dashboard. [Pipeline huấn luyện](../../services/ai-service/app/modules/revenue_forecast/application/service.py) · [Hợp đồng API](../../packages/common/types/seller-revenue-forecast-response.schema.ts)
