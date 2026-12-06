# Kế hoạch triển khai quy trình bác sĩ Dental OS

**Mục tiêu** — Hoàn thành năm luồng bác sĩ và bàn giao bản Cloudflare staging để duyệt trước khi live.

**Kiến trúc** — React mở phiếu khám từ lịch và hàng chờ. Express kiểm tra quyền và trạng thái, rồi lưu phiếu, yêu cầu lễ tân và lịch sử thay đổi vào Durable Object của staging. Dữ liệu hiện có được mở rộng khi đọc.

**Nguồn** — [DENTAL OS — Doctor User Flow](https://lucid.app/lucidchart/c1b238bb-d217-4cb7-bbb2-a7b41dfd833d/edit).

| Bước | Thay đổi | Tiêu chí nghiệm thu |
| --- | --- | --- |
| 1. Đăng nhập và quyền | Hoàn thiện email xác minh, đặt lại mật khẩu và lời mời. Áp dụng quyền hồ sơ theo phân công ở phía API. | Tài khoản bị vô hiệu hóa hoặc chưa xác minh bị chặn. Bác sĩ chỉ mở được hồ sơ thuộc phân công. Hàng chờ và KPI tái khám phản ánh trạng thái thật. |
| 2. Phiếu khám | Gắn phiếu với lịch hẹn, dùng lại tiền sử, FDI hai bộ răng và tệp đính kèm. | Sau check-in, bác sĩ lưu lý do đến, triệu chứng, chẩn đoán, chỉ định và nháp chờ kết quả. Phiếu có thể mở lại. |
| 3. Điều trị | Ghi phương án, dự phí, số buổi, quyết định của bệnh nhân, dịch vụ thực tế và bước tiếp theo. | Kiểm thử các nhánh dự phòng, từ chối, hoãn, buổi khác, thực hiện trong buổi, còn buổi và hoàn thành. |
| 4. Bàn giao | Kiểm tra phiếu, xác nhận chuyên môn, ghi lịch sử sửa, chuyển chi phí và yêu cầu hẹn cho lễ tân. | Lễ tân lập hóa đơn từ dịch vụ thực tế, ghi thu tiền và check-out. Bàn giao lặp lại không tạo hóa đơn hoặc yêu cầu trùng. |
| 5. Công việc cá nhân | Xem ca ngày/tuần, theo dõi kế hoạch đang điều trị và tái khám, gửi yêu cầu đổi lịch hoặc giờ làm. | Yêu cầu qua lễ tân, dùng kiểm tra xung đột hiện tại. Có nhắc tái khám, ghi vấn đề và yêu cầu hẹn sớm. |
| 6. Xác minh và staging | Kiểm tra TypeScript, build, unit test và kiểm thử luồng qua API trên dữ liệu giả lập. | Cloudflare Worker staging phục vụ phiên bản mới và các vai trò kiểm thử mở được luồng tương ứng. |

Môi trường duyệt dùng dữ liệu giả lập. Kiểm tra quyền sai phân công, khám trước check-in, lưu nháp thiếu kết quả, xác nhận thiếu dữ liệu, thanh toán chưa đủ và đặt trùng lịch. Email thật cần cấu hình dịch vụ gửi thư và địa chỉ người gửi.

## Bản duyệt

- Cách duyệt — chọn tài khoản demo **Dentist** hoặc **Receptionist** ở trang đăng nhập. Bác sĩ mở **Doctor Workspace** và ca đã check-in. Lễ tân mở **Front Desk Queue** để xem bàn giao và yêu cầu.
- Kiểm chứng — TypeScript, build Vite, kiểm thử API với dữ liệu giả lập và kiểm tra thao tác browser. API Worker cũng chạy trong Wrangler local.
- Môi trường duyệt dùng Cloudflare staging. Nếu cần Cloudflare Tunnel để duyệt tạm, gửi URL hiện hành qua kênh bàn giao.
- Gửi email thật sử dụng Resend và địa chỉ gửi đã xác minh. Google OAuth yêu cầu client ID, client secret và callback khớp với URL môi trường. Kiểm thử hiện tại dùng tài khoản và mã demo.
