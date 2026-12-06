# Kịch bản demo Recommendation tại Bin E-Commerce

**Thời lượng chính 9 phút 20 giây.** Mạch trình bày đi từ một sản phẩm người mua nhìn thấy, qua thao tác nhấp thật, đến sự kiện tương ứng trong Admin. Phần cuối giải thích kết quả nghiên cứu bằng một phép so sánh riêng trên Synerise.

[Slide Recommendation](<Recommendation - Presentation HTML.html>) · [Bản thảo nghiên cứu vòng 2](<../scientific paper/English/Review_Round2/submission/main.tex>)

## Mở sẵn trước khi lên trình bày

| Màn hình           | Đường dẫn và vị trí                                                 | Chuẩn bị                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1 · Slide**     | `Recommendation - Presentation HTML.html`, mở ở trang 1             | Trong Chrome, bấm **F** để trình chiếu. Nếu hoạt ảnh đang dừng, bấm **Chạy lại**. Đặt slide ở tab đầu của cửa sổ chính.                                                                             |
| **A2 · Người mua** | `/goi-y-hom-nay` → **Khám phá ngay** → **Khám phá lựa chọn mới**    | Đặt ở tab thứ hai, mở sẵn với tài khoản demo có lịch sử. Chọn trước một thẻ có tên dễ nhận ra và có dòng giải thích dưới tên. Ví dụ, chọn một mẫu bàn phím nếu nó thật sự xuất hiện ở lần chạy thử. |
| **B · Admin**      | `/admin/recommendation` → **Tổng quan** và **Theo tài khoản**       | Mở trong Chrome profile khác, đăng nhập sẵn bằng tài khoản có quyền phân tích. Thử tìm tài khoản demo trước giờ chiếu vì tab này hiển thị thông tin tài khoản.                                      |
| **Dự phòng**       | Slide 8 → **Trang gợi ý** hoặc **Bảng quản trị** → **Phóng to ảnh** | Ảnh nằm trong file HTML. Nếu mạng không ổn, dùng ngay hai ảnh và nói rõ đây là ảnh chụp từ lần chạy trước.                                                                                          |

Dùng cùng một môi trường cho A2 và B. Nếu chạy dự án ở máy mình, web dev dùng cổng `5173`. Mở Chrome ở 100% và tập một lần ở đúng độ phân giải máy chiếu. Thử đường chuyển **A1 → A2 → A1 → B → A1**. Có thể dùng `Ctrl+1` và `Ctrl+2` trong cửa sổ A, sau đó chọn cửa sổ B khi tới Admin. Khi quay lại slide, nhìn số trang trước khi bấm tiếp.

**Lượt chạy thử trước giờ demo.** Mở A2, cuộn sao cho ít nhất nửa thẻ sản phẩm nằm trong khung nhìn, chờ một nhịp rồi nhấp thẻ. Sang B, chọn khoảng ngày bao gồm hôm nay và tìm tài khoản demo. Kiểm tra tên sản phẩm, thời gian và dòng **Đã xem chi tiết**. Ghi lại một sản phẩm dự phòng đã có sự kiện để trình bày nếu lần chạy mới chậm. Để chế độ so sánh khách vãng lai ở phần hỏi đáp nếu hai danh sách chưa cho thấy khác biệt rõ trong buổi tập.

Khi đổi màn hình, dừng một nhịp để người xem định vị. Điểm chỉ chuột lần lượt là **lý do dưới thẻ → tên sản phẩm → dòng sự kiện trong Admin**. Thay các cụm trong ngoặc vuông bằng dữ liệu mình thật sự nhìn thấy. Nếu cần so sánh hai hồ sơ, tập trước trên cùng trang và cùng môi trường. Chỉ dành thêm 20 giây ở A2 nếu bạn đã xác nhận một khác biệt dễ chỉ ra, chẳng hạn nhóm sản phẩm đầu danh sách hoặc lý do hiển thị.

## Bảng nhắc khi đứng trên sân khấu

| Mốc         | Màn hình       | Thao tác và điểm cần chốt                                                                                       |
| ----------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| 00:00–00:35 | A1 · Slide 1   | Bật F. Giới thiệu bài toán chọn ứng viên rồi xếp thứ tự.                                                        |
| 00:35–02:10 | A2 · Người mua | Chỉ một lý do gợi ý. Nhấp thẻ từ danh sách, ghi nhớ tên và thời điểm.                                           |
| 02:10–03:20 | A1 · Slide 2–4 | Chỉ top 300 → top 10, đường qua Gateway và cảnh **Cache miss**.                                                 |
| 03:20–04:40 | A1 · Slide 5–7 | Nối cú nhấp với luồng ghi, tính tay tiêu chí **Hồ sơ**, sau đó chỉ LightGBM.                                    |
| 04:40–05:45 | B · Admin      | **Làm mới dữ liệu** ở **Tổng quan**. Sang **Theo tài khoản** và đối chiếu đúng sự kiện.                         |
| 05:45–06:55 | A1 · Slide 8–9 | Lướt qua hai giao diện, rồi giải thích chia theo thời gian và chính sách hai nhóm trên Synerise.                |
| 06:55–08:40 | A1 · Slide 10  | Chỉ mức tăng NDCG@10, chuyển **Độ bao phủ ứng viên**, nêu giới hạn và kết quả nhóm giỏ hàng.                    |
| 08:40–09:20 | A1 · Slide 11  | Chốt điều vừa chứng minh trên hệ thống và điều đo được trong nghiên cứu. Dừng ở trang kết luận để nhận câu hỏi. |

## Lời nói và thao tác theo từng chặng

### 00:00–00:35 · Mở bằng một câu hỏi

**Trên màn hình.** Slide 1, cảnh **Các tầng gợi ý**. Chỉ lần lượt hai khối **Sinh ứng viên** và **Xếp hạng**. Giới thiệu tên đề tài theo yêu cầu của buổi demo.

> Em xin chào thầy cô. Khi danh mục có nhiều sản phẩm, hệ thống phải giải hai việc. Đầu tiên là tìm ra một tập ứng viên đủ tốt. Sau đó mới quyết định món nào đáng xuất hiện trước. Nhóm em xây dựng và tích hợp hai tầng này vào Bin E-Commerce. Em sẽ bắt đầu bằng một sản phẩm thực tế trên giao diện người mua, rồi theo dõi cú nhấp của mình trong bảng quản trị.

### 00:35–02:10 · Demo chính trên giao diện người mua

1. Mở A2. Bấm **Khám phá ngay** và chờ lưới ổn định. Chỉ đúng một thẻ, đọc nguyên văn lý do đang hiện dưới tên sản phẩm.
2. Để thẻ nằm trong khung nhìn vài giây, rồi **nhấp trực tiếp** thẻ từ danh sách gợi ý. Giữ trang chi tiết đủ lâu để khán giả nhận ra đó là cùng sản phẩm. Nhớ **tên sản phẩm và giờ nhấp** để đối chiếu ở Admin.
3. Có thể cuộn tới **Có thể bạn cũng thích** nếu cụm này có dữ liệu. Chỉ đúng cụm Recommendation. **Các sản phẩm khác của Shop** là cụm riêng. Để dành phần thêm giỏ cho lần hỏi sâu trên tài khoản thử đã chuẩn bị.

> Đây là trang gợi ý của người mua. Chẳng hạn, dưới sản phẩm [tên sản phẩm] đang có lý do “[đọc nguyên văn trên thẻ]”. Dòng này mô tả nguồn chọn ứng viên mà hệ thống gắn với sản phẩm. Em sẽ nhấp đúng thẻ này để lát nữa đối chiếu lại. Bây giờ mình đã vào trang chi tiết của cùng sản phẩm, và hệ thống có thể ghi nhận cú nhấp kèm ngữ cảnh của lần gợi ý.

**Câu chuyển.** “Trong lúc sự kiện được xử lý, em quay lại sơ đồ để giải thích danh sách này được tạo như thế nào.”

### 02:10–03:20 · Chỉ đường đi của một yêu cầu

**Trên màn hình.** Trở về A1. Slide 2 khoảng 10 giây, slide 3 khoảng 20 giây, slide 4 khoảng 40 giây. Ở slide 4, ưu tiên **Cache miss**. Nếu còn nhịp, bấm **Cache hit** để chỉ bước tạo mã yêu cầu mới.

> Trên hình, Recall@300 trả lời câu hỏi sản phẩm mục tiêu có lọt vào tập ứng viên hay không. NDCG@10 cho biết các sản phẩm liên quan đứng cao đến đâu trong mười vị trí đầu. Nếu tầng đầu bỏ sót một món, tầng xếp hạng không thể đưa món đó lên đầu danh sách.

> Từ Web, yêu cầu qua API Gateway đến Recommendation Service. Khi chưa có kết quả trong cache, dịch vụ lấy bối cảnh, gộp ứng viên từ nhiều nguồn, lọc và gửi đặc trưng sang AI Service. AI trả điểm, sau đó hệ thống hoàn thiện danh sách để trả về Web. Khi cache hit, hệ thống dùng lại thứ tự đã lưu và tạo mã yêu cầu mới để gắn với lần hiển thị này.

### 03:20–04:40 · Cho thấy cú nhấp và một đầu vào của mô hình

| Trang                | Thao tác                                                                                 | Câu nói                                                                                                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **5 · Luồng ghi**    | Giữ **Tương tác người mua**. Chỉ đoạn Trình duyệt → Interaction API → Kafka → Consumers. | “Cú nhấp vừa rồi đi vào luồng ghi sự kiện. API đưa sự kiện vào Kafka, rồi consumer xử lý phía sau. Vì vậy em sẽ kiểm tra sự kiện trong Admin sau một nhịp.”                                                  |
| **6 · Tám tiêu chí** | Mở **1. Hồ sơ**. Chỉ lần lượt ô dữ liệu giả định, phép thế số và tính chất.              | “Sau 7 ngày, điểm lưu 8, 16 và 0 còn 4, 8 và 0. Chia cho ngưỡng riêng được 0,5, 0,5 và 0. Nhân trọng số rồi cộng ra 0,40 trong ví dụ này. Tổng trọng số bằng 1 nên điểm hồ sơ nằm từ 0 đến 1.”               |
| **7 · Xếp hạng AI**  | Giữ **Luồng dự đoán**, chỉ lô ứng viên và điểm trả về.                                   | “Bản tích hợp web dùng LightGBM LambdaRank để chấm theo lô. Vectơ gồm tám tiêu chí và một tín hiệu phản hồi âm. Dịch vụ gợi ý dùng điểm đó để sắp xếp, rồi áp dụng các quy tắc hiển thị cho danh sách cuối.” |

Nếu được hỏi thêm, mở **6. Độ mới** để chỉ cách tra đúng khoảng ở 7 và 8 ngày hoặc **8. Khám phá** để kiểm tra dấu `≤` ở 0,40. [Cơ sở toán học của tám tiêu chí](../docs/recommendation/tam-tieu-chi-giai-thich-va-kiem-chung.md)

### 04:40–05:45 · Đối chiếu sự kiện trong Admin

1. Mở cửa sổ B. Ở **Tổng quan**, bấm **Làm mới dữ liệu** nếu cần và chỉ hai dòng **Impression** và **Click**. Dành phần lớn thời gian cho bảng chi tiết.
2. Chuyển **Theo tài khoản**. Tìm và chọn **tài khoản người mua demo**. Tìm tên sản phẩm vừa nhấp, dòng **Đã xem chi tiết** và thời gian. Chỉ thêm cột **Nguồn gợi ý** hoặc hạng `#` nếu chúng có dữ liệu. Cột **Vị trí** cho biết nơi gợi ý xuất hiện.
3. Nếu chưa thấy sự kiện, kiểm tra một lần tài khoản và khoảng ngày. Nút **Làm mới dữ liệu** dùng cho **Tổng quan**. Với bảng theo tài khoản, có thể tải lại trang và mở lại tài khoản demo nếu đã tập thao tác này. Nếu vẫn chưa thấy trong khoảng 10 giây, chuyển sang phương án dự phòng.

**Khi thấy đúng dòng mới**

> Đây là cùng sản phẩm em vừa nhấp và thời điểm khớp với thao tác. Bảng ghi “Đã xem chi tiết”. Dòng này cho quản trị viên lần theo một tương tác phát sinh từ gợi ý, từ sản phẩm người mua nhìn thấy đến hành động họ thực sự thực hiện.

**Khi dùng dữ liệu từ lần chạy trước**

> Sự kiện vừa phát chưa xuất hiện trên bảng. Em dùng một lần chạy đã ghi nhận trước buổi demo để chỉ cách đối chiếu. Dòng này cho thấy tên sản phẩm, hành động và ngữ cảnh của gợi ý.

### 05:45–06:55 · Từ demo sang thiết kế thực nghiệm

**Trên màn hình.** Trở về A1. Ở slide 8, lướt hai ảnh để nối lại câu chuyện vừa xem. Sang slide 9, giữ **Chia tập thời gian**, sau đó bấm **Chính sách hai nhóm**. Dừng một nhịp khi chỉ hai nhánh.

> Đến đây, demo cho thấy website trả danh sách và hệ thống ghi nhận hành động trên danh sách. Để đánh giá chất lượng xếp hạng, nhóm dùng log Synerise trong một phép thử ngoại tuyến riêng. Tại mỗi mốc, đặc trưng chỉ dùng hành vi trước mốc. Nhãn là giao dịch mua trong 14 ngày kế tiếp. Nhóm dùng tập xác thực để chọn cấu hình rồi giữ chính sách cố định khi kiểm tra cuối.

> Hai cách xếp hạng dùng cùng truy vấn và tập ứng viên. Mốc so sánh giữ thứ tự RRF. Ở chính sách theo lịch sử, nhóm có tương tác mua hoặc giỏ trước mốc được xếp lại bằng XGBoost LambdaMART, nhóm còn lại giữ thứ tự RRF. Hai tên LightGBM và XGBoost xuất hiện vì chúng thuộc hai phần khác nhau, một phần tích hợp web và một phần thử nghiệm.

### 06:55–08:40 · Đọc kết quả và nói đúng giới hạn

**Trên màn hình.** Slide 10 → **NDCG@10 và khoảng tin cậy** → **Độ bao phủ ứng viên**. Nếu khán giả theo kịp, bấm **Kết quả theo nhóm** và nói thêm phát hiện của bản thảo vòng 2. Để **Đánh đổi đa dạng** cho phần hỏi đáp.

> Trên 196.010 cặp khách hàng và mốc thời gian trong phép kiểm tra chính, macro NDCG@10 tăng từ 0,010530 lên 0,014070 khi giữ nguyên truy vấn và ứng viên. Chênh lệch tuyệt đối là +0,003540. Khoảng tin cậy 95% theo bootstrap ghép cặp theo khách hàng nằm hoàn toàn trên 0. Kết quả này ủng hộ mức tăng thứ hạng trong thiết kế đánh giá trên Synerise.

> Điểm cần nhìn tiếp là độ bao phủ. Trong toàn bộ nhãn mục tiêu của tập kiểm tra, tầng truy xuất đưa được khoảng 7,8% vào tập ứng viên. Xếp hạng tốt hơn chỉ giúp trong phạm vi các món đã được tìm thấy. Vì vậy, mở rộng độ bao phủ là một hướng cải tiến rõ ràng.

> Trong phân tích bổ sung, lợi ích tập trung ở nhóm từng mua. Với nhóm chỉ có lịch sử giỏ hàng, NDCG@10 giảm. Phát hiện này cho thấy cách dùng lịch sử để chọn nhánh xếp hạng còn cần điều chỉnh.

Nếu đọc số trước hội đồng, hãy nói **“tăng khoảng 0,00354 điểm NDCG”** sau khi chỉ đúng biểu đồ. Khi được hỏi mẫu số, nói rõ 196.010 là số cặp khách hàng và mốc có ít nhất một lượt mua sản phẩm warm trong 14 ngày kế tiếp. Con số 7,8% là 23.962 trên 307.085 nhãn warm. Theo định nghĩa của bài, SKU warm có metadata và đã xuất hiện trong sự kiện mua, thêm giỏ hoặc bỏ giỏ trước mốc. **CTR recommendation** trong Admin mô tả tương tác vận hành theo khoảng ngày đã chọn.

### 08:40–09:20 · Chốt ba điều người nghe vừa thấy

**Trên màn hình.** Slide 11 → **Kết luận**. Lần lượt chỉ ba khối **Truy xuất**, **Xếp hạng**, **Hướng tiếp theo**.

> Từ một thẻ sản phẩm, nhóm em đã cho thấy danh sách gợi ý, lý do đi kèm và sự kiện phát sinh khi người mua nhấp. Trong thử nghiệm Synerise, chính sách theo lịch sử xếp tốt hơn RRF cố định trên cùng tập ứng viên. Độ bao phủ còn thấp và có nhóm người dùng bị giảm điểm. Hướng tiếp theo của nhóm là cải thiện truy xuất và thiết kế phép đo trên website để kiểm tra tác động tới hành vi thực tế. Em cảm ơn thầy cô.

## Phương án khi có trục trặc

| Tình huống                                    | Làm ngay                                                                                                                             | Câu chuyển                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Trang gợi ý tải chậm hoặc rỗng                | Dùng **Thử lại** một lần nếu nút có hiện. Sau đó chuyển slide 8 → **Trang gợi ý** → **Phóng to ảnh**.                                | “Em dùng ảnh từ lần chạy trước để chỉ vị trí danh sách và lý do trên thẻ.”                                             |
| Admin chưa có cú nhấp mới                     | Dùng dòng đã kiểm tra trước hoặc ảnh **Bảng quản trị** ở slide 8.                                                                    | “Đây là dữ liệu từ lần kiểm tra trước. Em dùng nó để minh họa cách đối chiếu.”                                         |
| Guest và tài khoản có lịch sử hiện giống nhau | Giữ màn hình người mua và giải thích đúng lý do đang hiện. Có thể dùng slide 4 → **Hợp nhất ứng viên** để giải thích nguồn khởi đầu. | “Trong lần tải này, một số sản phẩm trùng nhau. Em sẽ chỉ lý do gợi ý và sự kiện có thể đối chiếu ngay trên hệ thống.” |
| Mất mạng hoặc hết thời gian                   | Dùng slide HTML tại chỗ. Ưu tiên các trang 1, 4, 8, 10 và 11.                                                                        | “Em sẽ dùng hai ảnh giao diện đã chuẩn bị, rồi đi thẳng tới kết quả thử nghiệm.”                                       |

## Bản rút gọn 5 phút

| Mốc         | Thao tác                                             | Lời nói chính                                                                                                                                                 |
| ----------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 00:00–00:30 | Slide 1, sau đó mở A2                                | “Nhóm em làm gợi ý theo hai tầng, tìm sản phẩm rồi xếp thứ tự. Em sẽ theo dõi một cú nhấp từ giao diện tới Admin.”                                            |
| 00:30–01:35 | A2 → đọc lý do → nhấp thẻ → chỉ tên ở trang chi tiết | “Ở thẻ này có lý do [đọc đúng dòng]. Em nhấp sản phẩm này và sẽ tìm lại đúng tên trong bảng sự kiện.”                                                         |
| 01:35–02:15 | Slide 4 và 5                                         | “Luồng đọc tạo danh sách từ bối cảnh và tập ứng viên. Luồng ghi đưa cú nhấp vào Kafka để consumer xử lý.”                                                     |
| 02:15–03:05 | B → **Theo tài khoản** hoặc slide 8                  | “Đây là dòng sự kiện tương ứng” nếu khớp. Nếu dùng dữ liệu cũ, dùng câu dự phòng ở trên.                                                                      |
| 03:05–04:35 | Slide 9 rồi slide 10                                 | “Trên Synerise, hai phương án giữ cùng ứng viên. NDCG@10 tăng 0,00354 điểm so với RRF cố định. Tầng truy xuất bao phủ khoảng 7,8% nhãn mục tiêu.”             |
| 04:35–05:00 | Slide 11                                             | “Demo cho thấy luồng gợi ý và ghi nhận sự kiện. Nghiên cứu cho thấy mức tăng thứ hạng ngoại tuyến. Bước tiếp theo là cải thiện truy xuất và đo trên website.” |

## Câu hỏi dễ gặp

**Một lần nhấp có làm danh sách đổi ngay không?** Hệ thống ghi nhận hành vi qua luồng bất đồng bộ. Kết quả gợi ý còn phụ thuộc vào bối cảnh, cache và catalog. Bằng chứng mình đối chiếu trên sân khấu là sự kiện kèm ngữ cảnh gợi ý của lần nhấp.

**Tại sao khách chưa có lịch sử vẫn thấy gợi ý?** Tầng truy xuất của web có các nguồn như bán chạy, sản phẩm mới và khám phá. RRF dự phòng trên slide 9 là chính sách của benchmark Synerise cho nhóm không có lịch sử sản phẩm. Có thể mở slide 4 → **Hợp nhất ứng viên** để chỉ nhánh khởi đầu.

**Lý do dưới thẻ có phải giải thích toàn bộ điểm AI không?** Đó là lời giải thích theo nguồn ứng viên được chọn hiển thị. Điểm cuối của mô hình còn dùng các đặc trưng khác. Nếu cần giải thích một đặc trưng, quay lại slide 6.

**Admin có chỉnh được trọng số hay xem trạng thái model?** Với quyền đọc thích hợp, mở **Model ranking** để xem chế độ serving, phiên bản artifact và nguồn tạo ứng viên. Đây là màn hình quan sát trạng thái.

**Điểm tăng có nghĩa là CTR hay doanh thu tăng không?** Điểm này đo thứ hạng trong benchmark ngoại tuyến. Muốn kết luận tác động lên CTR hay doanh thu phải có thiết kế đánh giá riêng trên website.

**Nhóm có chứng minh LambdaMART tự nó tốt hơn không?** Kết quả chính so sánh hai chính sách trên cùng tập ứng viên. Ở đối chứng pointwise với cùng 10 vòng, khoảng tin cậy của chênh lệch chứa 0. Hiệu quả cũng khác nhau theo lịch sử mua và giỏ hàng. [Phân tích vòng 2](<../scientific paper/English/Review_Round2/submission/main.tex>)

**Kết quả chính và nhóm giỏ hàng cụ thể là bao nhiêu?** Mức tăng chính là +0,003540, khoảng tin cậy 95% từ +0,003274 tới +0,003797. Nhóm chỉ có lịch sử giỏ hàng giảm 0,001890 điểm. Đây là phân tích theo nhóm trong bản thảo vòng 2. [Bảng kết quả và phân tích theo nhóm](<../scientific paper/English/Review_Round2/submission/main.tex>)

**Muốn mở thêm sơ đồ kỹ thuật ở đâu?** Slide 4 có ba cảnh đọc, slide 5 có luồng tương tác, đơn hàng và embedding. Nếu cần trang diễn giải khác trên website, mở `/showcase/recommendation` ở phần hỏi đáp.

## Căn cứ để tập và đối chiếu

- Luồng thẻ gợi ý, lý do và ngữ cảnh quy kết tương tác. [Trang gợi ý](<../web/src/app/(public)/goi-y-hom-nay/components/RecommendationsPageContent.tsx>) · [Thẻ sản phẩm](<../web/src/app/(public)/products/components/ProductCard.tsx>) · [Luồng truy vấn gợi ý](../services/recommendation-service/src/modules/recommendation/application/services/query/recommendation-query.service.ts)
- Tên tab, nút làm mới và dữ liệu hiển thị trong bảng sự kiện. [Recommendation Center](<../web/src/app/(admin)/admin/recommendation/components/AdminRecommendationPageClient.tsx>) · [Bảng theo tài khoản](<../web/src/app/(admin)/admin/recommendation/components/activity/components/ActivityEventTable.tsx>) · [Nhãn sự kiện](<../web/src/app/(admin)/admin/recommendation/components/activity/activity.utils.ts>)
- Thiết kế khóa chính sách, NDCG@10, độ bao phủ và các phân tích theo nhóm. [Bản thảo vòng 2](<../scientific paper/English/Review_Round2/submission/main.tex>)
