# SOPA POS v1.0.0 — Phần mềm Quản lý Siêu thị Mini

Giải pháp quản lý siêu thị mini mã nguồn mở, không phí thuê bao hàng tháng, chạy Online 24/7 trên tầng miễn phí của **Cloudflare Workers + Cloudflare D1 (SQLite)**.

## Tính năng nổi bật
- **Bán hàng POS tốc độ cao:** Quét mã vạch cộng dồn, nhiều tab hóa đơn song song, phím tắt (`F2` tìm hàng, `F4` khách hàng, `F8` chiết khấu, `F9` thanh toán & in, `F10` đơn mới), tự hiện mã **VietQR** động, in nhiệt **K80 / K58**.
- **Hàng hóa đa đơn vị tính:** Ví dụ Lon (×1) / Lốc (×6) / Thùng (×24), mỗi đơn vị có giá bán & mã vạch riêng, tự sinh mã **EAN-13 nội bộ**, in tem mã vạch **35×22mm (2 tem/hàng)** & giấy **A4**.
- **Import Excel từ Sapo:** Nhập nhanh Sản phẩm, Khách hàng, Nhà cung cấp từ file `.xlsx/.xls/.csv` xuất từ Sapo, có ghép cột tự động & file mẫu.
- **Kho hàng, Lô & Hạn sử dụng (FEFO):** Nhập hàng NCC tự cập nhật giá vốn bình quân gia quyền, cảnh báo cận date (hết hạn / ≤ 15 / ≤ 30 ngày), xuất hủy, kiểm kho cân bằng, thẻ kho.
- **Khuyến mãi, Tích điểm & Phân quyền 3 vai trò:** `Chủ cửa hàng`, `Quản lý kho`, `Thu ngân` (ẩn giá vốn & báo cáo lãi lỗ với thu ngân).
- **Quản lý Ca làm việc:** Mở ca / kết ca đối soát tiền mặt lý thuyết vs thực đếm & chênh lệch két.
- **Thuế, Sổ quỹ & Báo cáo:**
  - Sổ quỹ Thu – Chi & Chi phí vận hành (điện, nước, mặt bằng, lương, phí thẻ/ship).
  - Báo cáo **Lãi – Lỗ (P&L)** thực tế & **Bảng kê thuế VAT** đầu ra / đầu vào.
  - Xuất trọn bộ 4 sổ kế toán Hộ kinh doanh theo **Thông tư 88/2021/TT-BTC** (`S1-HKD`, `S2-HKD`, `S3-HKD`, `S6-HKD`).
  - Khung API **Hóa đơn điện tử** sẵn chế độ **Sandbox (thử nghiệm)** và cấu hình kết nối MISA / Viettel / VNPT / EasyInvoice.

---

## 1. Chạy trên máy tính (Local) — Khuyên dùng (1-click)

- **Cách nhanh nhất (Windows):** Click đúp file **`CAI-DAT-LOCAL.bat`** ở thư mục gốc. Script sẽ tự cài thư viện (nếu thiếu), cập nhật database local, build bản chạy tối ưu, tạo shortcut Desktop, đăng ký **tự khởi động ngầm cùng Windows** và mở `http://localhost:5180`.
- **Hướng dẫn đầy đủ truy cập từ điện thoại Wi-Fi & Online từ xa (Cloudflare Tunnel / Tailscale / Sao lưu):** xem [HUONG-DAN-LOCAL-VA-ONLINE.md](HUONG-DAN-LOCAL-VA-ONLINE.md).

**Hoặc chạy chế độ phát triển (dev):**
```bash
npm install
npm run db:migrate:local
npm run dev
```

Mở trình duyệt vào `http://localhost:5180`. Lần đầu chạy sẽ hiện màn hình **Khởi tạo cửa hàng & tài khoản Chủ cửa hàng**.

---

## 2. Triển khai Online miễn phí lên Cloudflare Workers + D1

1. Đăng ký tài khoản miễn phí tại [Cloudflare](https://dash.cloudflare.com) và đăng nhập CLI:
   ```bash
   npx wrangler login
   ```
2. Tạo database D1 trên Cloud:
   ```bash
   npx wrangler d1 create sopa-db
   ```
3. Copy giá trị `database_id` mà Cloudflare vừa trả về dán vào file `wrangler.jsonc` (thay thế `00000000-0000-0000-0000-000000000000`).
4. Tạo bảng dữ liệu trên Cloud:
   ```bash
   npm run db:migrate:remote
   ```
5. Deploy phần mềm lên Cloud:
   ```bash
   npm run deploy
   ```
6. Sau khi deploy xong, Cloudflare sẽ cấp đường link `https://sopa-pos.<ten-cua-ban>.workers.dev` để bạn mở trên cả **PC thu ngân** lẫn **điện thoại** (bấm *Thêm vào màn hình chính* để dùng như app).

> **Lưu ý về Hóa đơn điện tử (HĐĐT):** Hiện tại SOPA POS mặc định chạy chế độ **Sandbox** để bạn dùng thử nút *Xuất HĐĐT* ngay trên trang Đơn hàng. Khi nào bạn ký hợp đồng với nhà cung cấp HĐĐT (MISA, Viettel, VNPT, EasyInvoice), chỉ cần vào **Cài đặt → Hóa đơn điện tử** để chọn nhà cung cấp và điền thông số kết nối.

## Tài liệu hạn mức miễn phí Cloudflare (tham khảo)
- Cloudflare Workers: 100.000 lượt truy cập/ngày miễn phí.
- Cloudflare D1: 5 GB lưu trữ, 5 triệu lượt đọc & 100.000 lượt ghi/ngày miễn phí.
