# Hướng dẫn chạy SOPA POS Local & Truy cập từ xa (Điện thoại / 4G / 5G)

Chạy **SOPA POS Local** sử dụng database SQLite ngay trên ổ cứng máy tính cửa hàng:
- **Tốc độ siêu nhanh** (tìm kiếm 21.500+ sản phẩm chỉ vài chục ms).
- **Không giới hạn** 5 triệu lượt đọc/ngày như Cloudflare D1 miễn phí.
- **Vẫn bán hàng bình thường ngay cả khi mất mạng Internet.**
- Vẫn có thể **đưa lên Internet an toàn bằng HTTPS** để truy cập từ điện thoại hoặc xem báo cáo từ xa.

---

## 1. Cài đặt & Tự khởi động trên máy tính Local (1-click)

1. Nếu chuyển sang máy tính mới:
   - Cài **Node.js bản LTS** tại https://nodejs.org (máy hiện tại đã cài sẵn).
   - Chép toàn bộ thư mục dự án (hoặc `git clone https://github.com/luanewb/sopa.git`).
2. Click đúp vào file **`CAI-DAT-LOCAL.bat`** ở thư mục gốc.
3. File sẽ tự động làm toàn bộ 6 việc:
   - Kiểm tra Node.js.
   - Cài thư viện (`npm install`) nếu còn thiếu.
   - Cập nhật cấu trúc Database Local (giữ nguyên dữ liệu cũ).
   - Build bản chạy tối ưu (nhanh và nhẹ RAM hơn chế độ `dev`).
   - Đăng ký **tự khởi động ngầm cùng Windows** (Startup shortcut `SOPA-POS-Local.lnk`) — không cần quyền Admin, không hiện cửa sổ đen, tự chạy lại ngay cả khi **restart máy**.
   - Tạo icon **SOPA POS** trên Desktop, khởi chạy server tại `http://localhost:5180` và mở trình duyệt.

> **Lưu ý:** Server chạy ngầm kèm *watchdog* tự khởi động lại sau 5 giây nếu bị tắt đột ngột. File log nằm tại `local/logs/server.log`.

### Các file tiện ích trong thư mục `local/`
| File | Chức năng |
| --- | --- |
| `CAI-DAT-LOCAL.bat` *(thư mục gốc)* | Cài đặt 1-click, build, đăng ký tự khởi động & mở app |
| `local/start-tunnel.bat` | Đẩy bản Local ra Internet qua **Cloudflare Tunnel** (xem mục 3) |
| `local/bat-tu-khoi-dong-tunnel.bat` | Tự khởi động Cloudflare Tunnel cố định cùng Windows |
| `local/backup-db.bat` | Sao lưu toàn bộ dữ liệu SQLite local ra `local/backups/` |
| `local/mo-cong-lan-5180.bat` | Mở cổng `5180` trên Windows Firewall cho điện thoại cùng Wi-Fi |
| `local/stop-server.bat` | Tắt server local (khi cần bảo trì / nâng cấp) |
| `local/go-bo-tu-khoi-dong.bat` | Gỡ tự khởi động cùng Windows |

---

## 2. Truy cập từ điện thoại trong cùng Wi-Fi cửa hàng (LAN)

1. Khi chạy `CAI-DAT-LOCAL.bat`, màn hình sẽ in sẵn dòng:
   ```
   - Dien thoai cung Wi-Fi: http://192.168.xxx.xxx:5180
   ```
2. Nếu điện thoại **chưa vào được**, click đúp chạy **`local/mo-cong-lan-5180.bat`** (bấm *Yes* cấp quyền Admin để mở cổng TCP `5180` trên Windows Firewall mạng Private).
3. Trên điện thoại (bắt cùng Wi-Fi cửa hàng), mở Chrome/Safari vào địa chỉ `http://192.168.xxx.xxx:5180`.
4. Mẹo tiện dùng: bấm *Menu trình duyệt → Thêm vào màn hình chính* để mở như ứng dụng thật.

> **Mẹo:** Nên vào trang quản trị Router Wi-Fi (phần *DHCP Reservation / Static IP*) gán cố định IP LAN cho máy tính thu ngân để đường link trên điện thoại không bị đổi sau khi mất điện/khởi động lại modem.

---

## 3. Đưa bản Local lên Internet để truy cập từ xa (4G / 5G)

Có 3 cách phổ biến, tùy nhu cầu của bạn:

### Cách 1 (Khuyên dùng): Cloudflare Tunnel — Miễn phí 100%, HTTPS, không cần mở port modem

#### 1A. Tạo link nhanh để dùng thử ngay (không cần tên miền)
1. Click đúp **`local/start-tunnel.bat`**.
2. Nếu máy chưa có `cloudflared`, bấm `Y` để script tự cài qua `winget`.
3. Chờ vài giây, màn hình sẽ hiện đường link dạng:
   ```
   https://ten-ngau-nhien.trycloudflare.com
   ```
4. Mở link đó trên điện thoại dùng 4G/5G là đăng nhập bán hàng / xem báo cáo được ngay. *(Giữ cửa sổ tunnel mở khi dùng; mỗi lần mở lại link tạm sẽ đổi).*

#### 1B. Gắn tên miền riêng cố định 24/7 (VD: `pos.tenmiencuaban.com`)
Nếu bạn có một tên miền đã trỏ về Cloudflare (DNS miễn phí):
1. Truy cập **Cloudflare Zero Trust**: https://one.dash.cloudflare.com
2. Vào **Networks → Tunnels → Create a tunnel → Cloudflared**, đặt tên ví dụ `sopa-pos-store`.
3. Ở bước cài đặt *Install and run a connector*, copy chuỗi **token** (phần sau `--token `).
4. Tạo file `local/tunnel-token.txt` và dán **chỉ chuỗi token đó** vào (1 dòng duy nhất, không dấu cách thừa).
5. Quay lại Cloudflare, bấm **Next → Public Hostname**:
   - **Subdomain:** `pos` (hoặc tên tùy chọn)
   - **Domain:** chọn tên miền của bạn
   - **Service Type:** `HTTP`
   - **URL:** `localhost:5180`
   - Bấm **Save tunnel**.
6. Click đúp **`local/bat-tu-khoi-dong-tunnel.bat`** để Tunnel chạy ngầm ngay và **tự chạy mỗi khi bật máy tính**.
7. Từ giờ, dù ở bất kỳ đâu bằng 4G/5G bạn chỉ cần mở `https://pos.tenmiencuaban.com`!

> **Bảo mật thêm (tùy chọn):** Trên Cloudflare Zero Trust, bạn có thể bật **Access → Applications** (đăng nhập bằng email OTP miễn phí) để chặn người lạ truy cập trang đăng nhập từ Internet.

---

### Cách 2: Tailscale VPN — Miễn phí, riêng tư tuyệt đối (không công khai ra Internet)

Phù hợp nếu chỉ **riêng bạn và vài điện thoại nhân viên** cần xem từ xa:
1. Đăng ký tài khoản miễn phí tại https://tailscale.com.
2. Cài Tailscale trên **máy tính cửa hàng** và trên **điện thoại** (iOS/Android), đăng nhập cùng tài khoản.
3. Trong ứng dụng Tailscale trên máy tính, xem địa chỉ IP dạng `100.x.y.z`.
4. Trên điện thoại (dù dùng 4G/5G), bật Tailscale và mở `http://100.x.y.z:5180`.
   *(Dữ liệu đi qua đường hầm mã hóa riêng, người ngoài không thể truy cập).*

---

### Cách 3: Cloudflare Workers + D1 (Chạy Cloud 24/7 kể cả khi tắt máy tính cửa hàng)

Nếu bạn muốn máy tính cửa hàng tắt đi mà vẫn truy cập được Online:
```bash
npm run db:migrate:remote
npm run deploy
```
*(Bản v1.0.5 đã tối ưu FTS5 + index hậu tố + bảng đếm `store_stats`, giảm mạnh lượt đọc D1 so với trước. Lưu ý chạy `db:migrate:remote` sau khi D1 reset hạn mức miễn phí lúc 07:00 sáng giờ VN hoặc khi dùng gói Workers Paid).*

---

## 4. Sao lưu & Phục hồi dữ liệu Local

Dữ liệu nằm tại thư mục `.wrangler/state/v3/d1/`.
- **Sao lưu:** Click đúp **`local/backup-db.bat`** → tạo bản sao có ngày giờ trong `local/backups/sopa-db-YYYYMMDD-HHMMSS/`.
- **Khuyên dùng:** Copy định kỳ thư mục `local/backups/` lên **Google Drive / OneDrive / USB** để an toàn kể cả khi máy tính hỏng ổ cứng.
- **Phục hồi:**
  1. Chạy `local/stop-server.bat`.
  2. Chép đè nội dung từ thư mục backup cần khôi phục vào `.wrangler/state/v3/d1/`.
  3. Chạy lại `CAI-DAT-LOCAL.bat`.

---

## 5. Cập nhật phiên bản mới

Mỗi khi có bản cập nhật code trên GitHub:
```bash
git pull
```
Sau đó chạy `local/stop-server.bat` rồi click đúp **`CAI-DAT-LOCAL.bat`** để tự động migrate DB, build bản mới và chạy lại ngầm.
