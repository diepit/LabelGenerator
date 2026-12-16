# LabelGenerator

Web app chuyển file **PXK (Bảng kê chứng từ phiếu xuất, .xls/.xlsx)** thành **nhãn cấp phát 72×72 mm** để in bằng máy in nhãn Godex.
Không cần cài đặt. File Excel chỉ được đọc trong trình duyệt và không tải lên server nào.

## Cách dùng
1. Mở trang web và kéo thả file PXK vào trang.
2. **Kiểm tra dữ liệu**: mỗi dòng là một nhãn, đã xếp theo *Số lô SP*, rồi *Tên SP*, rồi *Ngày TH*, để nhãn cùng lô và cùng sản phẩm luôn đứng liền nhau.
   - Bấm vào một dòng để xem từng cột Excel gốc, kết quả và quy tắc đã áp dụng. Bạn sửa tay được.
   - Cảnh báo (tam giác vàng): bấm **Loại cảnh báo** để chọn loại nào được báo. Có 2 nhóm: *Thiếu dữ liệu* (Số lô SP, Tên SP, Mã/Tên NPL, Số lô NPL, Người TH) và *Dữ liệu sai hoặc cần xem lại* (Số lượng không đọc được, số lẻ bị làm tròn, kho lạ, Ngày TH lỗi, HSD trước Ngày TH). Mặc định chỉ bật Thiếu Số lô SP và Thiếu Tên SP; lựa chọn được lưu trên trình duyệt.
   - Bấm ô "dòng có cảnh báo" hoặc tick *Chỉ dòng có cảnh báo* để lọc riêng. Sửa tay xong thì cảnh báo của dòng đó tự hết.
   - Bỏ tick những dòng không muốn in.
   - Tab **Quy tắc xử lý** → **Sửa quy tắc**: sửa danh sách **Người kiểm tra** (thêm người mới), Người TH, Người kiểm tra và cách làm tròn Số lượng theo kho (thêm/bỏ kho; kho không có trong bảng dùng Người kiểm tra của *kho khác*), ngưỡng số lẻ, dấu tách cột W, định dạng ngày. Phải ghi *Lý do sửa*; hộp sửa cho xem trước các thay đổi và số nhãn bị ảnh hưởng. Mỗi lần lưu là một **phiên bản mới**.
   - **Lịch sử**: xem từng phiên bản (thời gian, người sửa, lý do, thay đổi gì). **Quay về bản này** tạo một phiên bản mới với nội dung bản cũ, nên không mất bản nào. Lịch sử lưu trên trình duyệt; dùng *Tải lịch sử về (.json)* để sao lưu hoặc chuyển sang máy khác (*Nhập lịch sử*).
3. **Xem trước nhãn**: các nhãn hiện đúng thứ tự in.
   - **Cài đặt nhãn** → *Tên nhãn*: đổi dòng tiêu đề `NHÃN CẤP PHÁT` để dùng cho loại nhãn khác.
4. **Xuất Word**: tải file `.docx`. **In nhãn**: in thẳng từ trình duyệt.

## Khoá sửa quy tắc bằng mã PIN
Sửa quy tắc, quay về bản cũ và nhập lịch sử cần mã PIN. Nhập đúng thì mở khoá tới khi bấm *Khoá lại* hoặc đóng trang; sai 5 lần thì chờ 30 giây.
- Đặt hoặc đổi mã PIN: chạy `node tools/set-pin.js`, rồi đưa file `pin-config.js` lên GitHub. File này chỉ chứa dấu vân tay (PBKDF2) của mã PIN, không chứa mã.
- Đây là khoá chống sửa nhầm, không phải bảo mật tuyệt đối: app chạy hoàn toàn trên trình duyệt nên người rành kỹ thuật vẫn vượt qua được trên máy của họ (và chỉ ảnh hưởng máy họ).

## Cài app lên máy tính
Bấm **Cài app** trên thanh đầu trang (dùng Chrome hoặc Edge). App mở trong cửa sổ riêng, có biểu tượng trên Desktop và menu Start, và **dùng được cả khi không có mạng** sau lần mở đầu tiên. Có bản mới thì app tự cập nhật khi mở lúc có mạng.
- Sau khi cài, chuột phải file `.xls`/`.xlsx` → *Mở bằng* → *LabelGenerator* để mở thẳng file trong app.
- App cài và trang web trong cùng trình duyệt dùng chung cài đặt và lịch sử quy tắc.
- Gỡ app: mở app → menu `⋮` → *Gỡ cài đặt LabelGenerator*.

## In bằng máy Godex
- Mỗi nhãn nằm trên một trang riêng, trang đúng bằng khổ nhãn 72 × 72 mm (đổi khổ trong **Cài đặt nhãn**). Áp dụng cho cả **In nhãn** và **Xuất Word**.
- Driver Godex: khổ giấy 72 × 72 mm, loại giấy *Label with gaps*; máy tự dò khe giữa các nhãn.
- In từ trình duyệt: lề **Không có (None)**, tỉ lệ **100%**, tắt *Đầu trang và chân trang*. Bấm **In nhãn** sẽ hiện hộp nhắc các bước này (tắt được).
- In bị lệch lên/xuống (mất dòng đầu hoặc dòng cuối): **Cài đặt nhãn** → *In trang căn chỉnh*, xem số mm nằm sát mép trên tem, nhập vào *Dịch nhãn xuống (mm)* (lệch lên: số dương, lệch xuống: số âm). Mặc định 16 mm, khớp máy Godex đang dùng; nếu máy đã chỉnh hết lệch thì đặt về 0. Tốt nhất vẫn là hiệu chỉnh cảm biến khe của máy Godex.
- In bị mất chữ ở mép: trong **Cài đặt nhãn** tăng *Lề từ mép nhãn tới khung* (mặc định 3 mm) hoặc giảm *Cỡ chữ tối đa* (mặc định 85%).

## Quy tắc
Xem tab **Quy tắc xử lý** trong app.
Code quy tắc nằm trong [rules.js](rules.js).

## Kiểm tra
```
node tests/rules.test.js
```
Test chỉ dùng dữ liệu giả: tự dựng một file PXK mẫu trong bộ nhớ rồi kiểm tra cách đọc, xử lý, cảnh báo, sắp xếp và lịch sử quy tắc. Test đối chiếu với file thật nằm trong `tests/local/` và chỉ có trên máy, không đưa lên GitHub.
