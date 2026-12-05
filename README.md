# DENTAL OS — Hệ thống Quản trị Phòng khám Nha khoa

**DENTAL OS** là ứng dụng web quản trị nội bộ dành cho phòng khám nha khoa tư nhân, số hóa toàn bộ quy trình vận hành: tiếp nhận bệnh nhân, quản lý lịch khám đa ghế, hồ sơ bệnh án, sơ đồ răng FDI (32 răng vĩnh viễn / 20 răng sữa), kế hoạch điều trị, tài chính (VND) và phân quyền RBAC theo 4 vai trò.

## 1. Kiến trúc & Chế độ hoạt động

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (Light Mode mặc định + Dark Mode), React Router, Recharts, Lucide Icons, font `Be Vietnam Pro` & `JetBrains Mono`.
- **Backend**: Express (`server.ts`) cung cấp REST API đầy đủ tại `/api/*`, xác thực mật khẩu bằng `crypto.scrypt` kèm salt ngẫu nhiên, phiên đăng nhập `Authorization: Bearer` ký HMAC-SHA256 (lưu trong bộ nhớ trình duyệt), phân quyền RBAC ở máy chủ, khóa chống đặt trùng lịch đồng thời và nhật ký kiểm toán (`audit_logs`).
- **Chế độ Demo nội bộ**: Khi chưa kết nối cơ sở dữ liệu PostgreSQL/Cloud SQL bên ngoài, hệ thống chạy ở **Chế độ Demo nội bộ** với dữ liệu giả lập lưu tại `.data/dental-os-store.json` và tệp đính kèm bảo mật tại `.data/uploads/`. Schema SQL sản xuất đầy đủ 25 bảng kèm Row Level Security (RLS) được cung cấp sẵn tại `database/schema.sql`.

## 2. Tài khoản kiểm thử (Chế độ Demo nội bộ)

Mật khẩu chung cho các tài khoản demo: `DentalOS@2026`

| Vai trò | Email | Phạm vi quyền mặc định |
| --- | --- | --- |
| Chủ phòng khám | `bs.minh@dentalos.vn` | Toàn quyền quản trị phòng khám, nhân sự, RBAC, tài chính |
| Bác sĩ nha khoa | `bs.linh@dentalos.vn` | Lịch khám, bệnh nhân, điều trị & sơ đồ răng FDI (không xem tài chính/nhân sự) |
| Nhân viên lễ tân | `letan.hoa@dentalos.vn` | Lịch khám, tiếp nhận bệnh nhân, tạo phiếu thu & thu tiền (không quản trị nhân sự) |
| Nhân viên phụ tá | `phuta.nam@dentalos.vn` | Lịch khám trong ngày, hỗ trợ cập nhật điều trị (không xem tài chính/nhân sự) |

## 3. Cài đặt & Chạy ứng dụng

```bash
# Cài đặt thư viện
npm install

# Khởi chạy môi trường phát triển (cổng 3000)
npm run dev

# Kiểm tra TypeScript & build production
npm run lint
npm run build
```

## 4. Kiểm thử logic nghiệp vụ

Bộ unit test (`node:test`) kiểm tra phân quyền RBAC, xung đột lịch khám (bác sĩ, ghế nha khoa, giờ nghỉ trưa, ngày nghỉ), công nợ/tính bất biến chứng từ tài chính và sơ đồ răng FDI:

```bash
npx --yes tsx --test src/shared/domain.test.ts
```

## 5. Triển khai PostgreSQL / Supabase Production

1. Tạo cơ sở dữ liệu PostgreSQL (Supabase hoặc Cloud SQL) và chạy file `database/schema.sql` để khởi tạo đầy đủ 25 bảng, chỉ mục và chính sách Row Level Security (`clinic_id`).
2. Thiết lập biến môi trường `SESSION_SECRET` (chuỗi ngẫu nhiên tối thiểu 32 ký tự) và biến kết nối DB trên môi trường triển khai (không lưu bí mật trong mã nguồn).
3. Cấu hình cổng `PORT=3000`, build bằng `npm run build` và khởi chạy bằng `npm start`.
