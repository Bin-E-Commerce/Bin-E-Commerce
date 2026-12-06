# Giải thích và kiểm chứng tám tiêu chí gợi ý

Mỗi tiêu chí tạo một giá trị cho **một sản phẩm ứng viên**. Tám giá trị này và tín hiệu phản hồi âm được đưa vào vectơ để mô hình xếp hạng chấm điểm. Các số dưới đây là dữ liệu giả định để thế vào công thức.

Ký hiệu `clip(x)` giới hạn giá trị vào đoạn từ 0 đến 1. Một giá trị dưới 0 nhận 0, giá trị trên 1 nhận 1 và giá trị hữu hạn đã trong đoạn được giữ nguyên. Các hệ số và ngưỡng gọi là mặc định được đối chiếu với mã triển khai. [Bộ tạo đặc trưng](../../services/recommendation-service/src/modules/recommendation/application/services/ranking/features/ranking-feature.service.ts) · [Cấu hình quy tắc](../../services/recommendation-service/src/modules/profiles/application/services/rules/recommendation-rule.service.ts)

## 1. Sở thích trong hồ sơ

Một sản phẩm có thể hợp với người dùng vì họ từng quan tâm đến chính sản phẩm, đến danh mục hoặc đến thương hiệu của nó. Mỗi chiều có một tổng điểm dương lưu tại thời điểm cập nhật gần nhất.

- **Cách tính.** Với từng chiều, sau `t` ngày, nhân điểm lưu `S` với `2^(−t/7)`. Chia cho ngưỡng `M` của chiều đó và chặn về đoạn từ 0 đến 1. Ngưỡng mặc định lần lượt là 8, 16 và 8. Gộp ba điểm với trọng số 0,5, 0,3 và 0,2.
- **Thế số.** Điểm lưu là (8, 16, 0), đều cách thời điểm chấm 7 ngày. Sau suy giảm còn (4, 8, 0). Chia lần lượt cho (8, 16, 8), được (0,5; 0,5; 0). Điểm hồ sơ = 0,5 × 0,5 + 0,3 × 0,5 + 0,2 × 0 = **0,40**.
- **Kiểm chứng.** Khi thêm 7 ngày, thừa số suy giảm nhân tiếp với 1/2. Kết luận giảm một nửa áp dụng cho phần điểm trước khi chặn. Điểm đã chặn có thể giữ nguyên ở 1 cho đến khi rời vùng bão hòa. Mỗi điểm riêng nằm trong đoạn từ 0 đến 1 và ba trọng số không âm có tổng bằng 1, nên điểm tổng cũng nằm trong đoạn đó.

[Cơ sở toán học](<Sở thích trong hồ sơ/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Sở thích trong hồ sơ/02-kiem-chung-code-va-xep-hang.md>)

## 2. Ngữ cảnh phiên hiện tại

Danh mục và thương hiệu người dùng vừa tương tác giúp nhận ra họ đang tìm gì trong lần truy cập này. Mỗi danh sách bỏ trùng và xếp mục xuất hiện gần nhất lên đầu.

- **Cách tính.** Mục ở vị trí `r` tính từ 0 trong danh sách dài `n` nhận `(n − r) / n`. Mục vắng hoặc danh sách rỗng nhận 0. Điểm phiên là trung bình điểm danh mục và điểm thương hiệu.
- **Thế số.** Danh mục đứng thứ hai trong 5 mục nên được `(5 − 1) / 5 = 0,80`. Thương hiệu đứng thứ hai trong 2 mục nên được `(2 − 1) / 2 = 0,50`. Trung bình là **0,65**.
- **Kiểm chứng.** Với danh sách cố định, lùi một vị trí trừ đúng `1/n`. Vị trí đầu nhận 1 và vị trí cuối nhận `1/n`. Lấy trung bình hai điểm thuộc đoạn từ 0 đến 1 giữ kết quả trong cùng đoạn.

[Cơ sở toán học](<Ngữ cảnh phiên hiện tại/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Ngữ cảnh phiên hiện tại/02-kiem-chung-code-va-xep-hang.md>)

## 3. Sản phẩm tương tự về nội dung

Hệ thống chuyển nội dung sản phẩm thành vectơ. Vectơ truy vấn là trung bình có trọng số của các vectơ sản phẩm mốc hợp lệ.

- **Cách tính.** Với cấu hình khoảng cách Cosine, Qdrant so hướng vectơ truy vấn và vectơ của ứng viên. Cosine là tích vô hướng chia cho tích độ dài của hai vectơ khác 0. Bộ tạo đặc trưng lấy điểm đã clip lớn nhất từ nguồn ngữ nghĩa, mặc định 0 khi ứng viên thiếu đóng góp của nguồn này.
- **Thế số.** Với truy vấn `q = (1, 0)` và ứng viên `v = (3, 4)`, tích vô hướng bằng 3, hai độ dài bằng 1 và 5. Cosine bằng `3 / (1 × 5)`, nên đặc trưng là **0,60** với một đóng góp này.
- **Kiểm chứng.** Nhân một vectơ với hệ số dương làm tử và mẫu tăng cùng tỷ lệ, nên cosine giữ nguyên. Theo bất đẳng thức Cauchy–Schwarz, cosine nằm trong đoạn từ −1 đến 1. Phép clip đưa điểm âm về 0 trước khi truyền tiếp.

[Cơ sở toán học](<Sản phẩm tương tự về nội dung/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Sản phẩm tương tự về nội dung/02-kiem-chung-code-va-xep-hang.md>)

## 4. Sản phẩm thường đi cùng nhau

Một ứng viên có thể liên quan đến sản phẩm mốc vì người mua thường xem chung, thêm giỏ chung hoặc mua chung. Mỗi loại quan hệ có thang điểm riêng.

- **Cách tính.** Với điểm quan hệ không âm sau suy giảm `s`, tính `s / (s + k)`. Hệ số `k` mặc định là 1, 3 và 6 tương ứng với xem, giỏ và mua. Lấy đóng góp đã chuẩn hóa lớn nhất, mặc định 0 khi ứng viên thiếu đóng góp đồng hành vi.
- **Thế số.** Quan hệ giỏ có `s = 6` và `k = 3` nên nhận `6 / 9 ≈ 0,667`. Quan hệ mua có `s = 6` và `k = 6` nên nhận `6 / 12 = 0,50`. Với hai đóng góp này, chọn **xấp xỉ 0,667**.
- **Kiểm chứng.** Khi `s = k` thì điểm bằng 0,5 ở mọi loại. Viết lại công thức thành `1 − k / (s + k)` cho thấy điểm tăng khi `s` tăng và luôn dưới 1 với `s` hữu hạn, `k > 0`.

[Cơ sở toán học](<Sản phẩm thường đi cùng nhau/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Sản phẩm thường đi cùng nhau/02-kiem-chung-code-va-xep-hang.md>)

## 5. Mức độ phổ biến

Một sản phẩm có thể có doanh số tích lũy cao hoặc đang đứng tốt trong một danh sách xu hướng. Hệ thống giữ bằng chứng mạnh nhất trong các tín hiệu này.

- **Cách tính.** Đổi doanh số không âm thành `ln(1 + lượt bán) / 12`. Với hạng `r` tính từ 1 trong nguồn xu hướng hoặc bán chạy có `n > 1` sản phẩm, điểm hạng là `(n − r) / (n − 1)`. Nguồn một mục cho điểm 1 khi mục được xếp hạng 1. Hạng thiếu hoặc bất hợp lệ nhận 0. Lấy giá trị lớn nhất giữa doanh số và các điểm hạng, rồi áp dụng clip.
- **Thế số.** Bán 250 lượt cho `ln(251) / 12 ≈ 0,460`. Hạng 7 trong 11 mục cho `4 / 10 = 0,40`. Với một hạng nguồn này, điểm phổ biến **xấp xỉ 0,460**.
- **Kiểm chứng.** Một lượt bán tăng thêm đóng góp `ln((s + 2) / (s + 1)) / 12`. Khi doanh số `s` tăng, tỷ số này tiến về 1 nên phần tăng giảm dần. Với cùng danh sách nhiều mục, hạng đầu nhận 1 và hạng cuối nhận 0.

[Cơ sở toán học](<Mức độ phổ biến/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Mức độ phổ biến/02-kiem-chung-code-va-xep-hang.md>)

## 6. Độ mới của sản phẩm

Tuổi sản phẩm được tính từ lúc tạo đến lúc gợi ý. Mỗi khoảng tuổi có một giá trị cố định.

- **Cách tính.** Chênh lệch thời điểm tính theo mili giây chia cho 86.400.000 và chặn dưới ở 0. Các dải tuổi lần lượt là từ 0 đến 1, trên 1 đến 7, trên 7 đến 30, trên 30 đến 90 và trên 90 ngày. Điểm tương ứng là 1,00, 0,80, 0,55, 0,30 và 0,10.
- **Thế số.** Sản phẩm đúng 7 ngày vẫn thuộc khoảng thứ hai, nhận **0,80**. Sản phẩm 8 ngày thuộc khoảng thứ ba, nhận **0,55**.
- **Kiểm chứng.** Năm khoảng phủ toàn bộ tuổi không âm. Điểm cố định trong mỗi khoảng và giảm khi chuyển sang khoảng tiếp theo. Do đó tuổi tăng thì điểm không tăng.

[Cơ sở toán học](<Độ mới của sản phẩm/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Độ mới của sản phẩm/02-kiem-chung-code-va-xep-hang.md>)

## 7. Chất lượng và tồn kho

Tiêu chí này dùng ba thông tin trên sản phẩm gồm sao trung bình, số lượt đánh giá và còn hàng.

- **Cách tính.** Đổi sao sang `R = clip(sao / 5)`, đổi số lượt sang `N = clip(ln(1 + lượt đánh giá) / ln(101))`, đặt `S = 1` khi còn hàng và 0 khi hết hàng. Lấy `clip(0,55R + 0,25N + 0,20S)`.
- **Thế số.** Sản phẩm 4,5 sao, 100 lượt đánh giá và còn hàng có `R = 0,90`, `N = 1`, `S = 1`. Tổng = 0,495 + 0,25 + 0,20 = **0,945**.
- **Kiểm chứng.** Tại 100 lượt, tử và mẫu của `N` bằng nhau, nên thành phần đánh giá bão hòa ở 1 từ mốc này. Ba hệ số không âm có tổng 1, nên tổng của ba điểm chuẩn hóa nằm trong đoạn từ 0 đến 1.

[Cơ sở toán học](<Chất lượng và tồn kho/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Chất lượng và tồn kho/02-kiem-chung-code-va-xep-hang.md>)

## 8. Khám phá sản phẩm mới

Tiêu chí đánh dấu ứng viên đến từ nguồn sản phẩm mới hoặc nguồn khám phá trong trường hợp hồ sơ chưa thể hiện mức phù hợp cao.

- **Cách tính.** Gán 1 khi **đồng thời** thỏa hai điều kiện. Điểm hồ sơ không vượt 0,40 và ứng viên có ít nhất một nguồn `NEWEST` hoặc `EXPLORE`. Trường hợp còn lại gán 0.
- **Thế số.** Hai ứng viên đều có nguồn `NEWEST`. Hồ sơ bằng 0,40 cho cờ **1**, hồ sơ bằng 0,41 cho cờ **0**. Bỏ nguồn hợp lệ thì cả hai cờ đều bằng 0.
- **Kiểm chứng.** Mỗi điều kiện là một biến chỉ thị nhận 0 hoặc 1. Tích bằng 1 đúng khi cả hai bằng 1. Ca đúng ngưỡng 0,40 xác nhận dấu `≤`.

[Cơ sở toán học](<Khám phá sản phẩm mới/01-co-so-toan-hoc-va-nghien-cuu.md>) · [Đối chiếu triển khai](<Khám phá sản phẩm mới/02-kiem-chung-code-va-xep-hang.md>)

## Tín hiệu bổ sung từ phản hồi âm

Phản hồi âm tạo một chiều riêng. Mã cộng độ lớn âm đã suy giảm sau khi chia cho ngưỡng theo từng chiều, áp dụng clip rồi nhân 0,15. Với độ lớn (4, 4, 0) và ngưỡng (8, 16, 8), ta có `0,15 × (4 / 8 + 4 / 16) = 0,1125`. Vì giá trị sau clip nằm trong đoạn từ 0 đến 1, đặc trưng nằm trong đoạn từ 0 đến 0,15. [Đối chiếu phần hồ sơ và phản hồi âm](<Sở thích trong hồ sơ/02-kiem-chung-code-va-xep-hang.md>)

## Lời nói ở trang 6

> “Mỗi tiêu chí biến một loại tín hiệu thành một giá trị đầu vào. Em chọn Hồ sơ để minh họa. Giả sử điểm lưu cho sản phẩm, danh mục và thương hiệu là 8, 16 và 0. Sau 7 ngày chúng còn 4, 8 và 0. Chia cho ngưỡng riêng của từng chiều được 0,5, 0,5 và 0. Nhân các trọng số rồi cộng, giá trị trong ví dụ là 0,40. Ba trọng số cộng thành 1, nên giá trị hồ sơ luôn nằm từ 0 đến 1. Mô hình sau đó dùng toàn bộ vectơ để chấm điểm từng ứng viên.”

Khi cần kiểm tra thêm, mở **Phiên** để đối chiếu hai vị trí hoặc **Khám phá** để thử điều kiện đúng tại ngưỡng 0,40.
