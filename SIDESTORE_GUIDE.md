# Hướng dẫn chạy ShotCoach AI trên iPhone (Windows + SideStore, không cần Mac)

Dự án **ShotCoach AI** dùng **Expo SDK 58** nên bạn có thể đi theo 2 bước rất gọn:

---

## Bước 1 — Test nhanh mỗi ngày qua Expo Go (miễn phí, sửa code thấy ngay)

1. Tải app **Expo Go** trên App Store cho iPhone.
2. Trên laptop Windows, mở PowerShell trong thư mục `ShotCoachAI`:
   ```bash
   npm install
   npx expo start
   ```
   *(Nếu Wi-Fi chặn mạng LAN, chạy `npx expo start --tunnel`).*
3. Mở **Camera iPhone** quét mã QR hiện trên PowerShell → app mở trực tiếp trên iPhone với camera thật, thước cân bằng chân trời thật, khung tạo dáng SVG và luồng **AI Gợi ý**.

*(Lưu ý: Mặc định khi chưa nhập URL máy chủ AI, app chạy ở **Chế độ thử nghiệm** để bạn duyệt UX ngay. Để gắn Cloud AI Gemini thật, làm theo `backend/README.md` rồi dán URL HTTPS vào nút **Cài đặt** trong app).*

---

## Bước 2 — Xuất file `.ipa` không ký bằng GitHub Actions & cài qua SideStore

Vì bạn **không có máy Mac**, workflow `.github/workflows/build-ios-unsigned-ipa.yml` đã cấu hình sẵn để máy ảo **macOS trên GitHub** biên dịch giúp file `ShotCoachAI-unsigned.ipa`.

### 2.1. Đẩy code lên GitHub & chạy Build
1. Tạo 1 repository trên GitHub (khuyên dùng **Public** nếu muốn chạy macOS runner miễn phí hoàn toàn, hoặc Private trong hạn mức phút miễn phí của GitHub).
   > **An toàn:** Không bao giờ commit `GEMINI_API_KEY` vào repo — key đó nằm trên Cloudflare Worker (`backend/`).
2. Trên Windows, đẩy thư mục `ShotCoachAI` lên GitHub:
   ```bash
   git init
   git add .
   git commit -m "Initial ShotCoach AI Expo app"
   git branch -M main
   git remote add origin https://github.com/<tai-khoan>/<ten-repo>.git
   git push -u origin main
   ```
3. Mở repo trên trình duyệt → tab **Actions** → chọn **Build Unsigned iOS IPA (SideStore)** → nhấn **Run workflow**.
4. Chờ khoảng **10–20 phút** cho đến khi báo xanh ✅.
5. Vào lượt chạy vừa xong → mục **Artifacts** → tải file **`ShotCoachAI-unsigned-ipa`** → giải nén lấy file **`ShotCoachAI-unsigned.ipa`**.

### 2.2. Cài file `.ipa` lên iPhone bằng SideStore
1. Chuyển file `ShotCoachAI-unsigned.ipa` sang iPhone (qua iCloud Drive, Google Drive, Telegram Saved Messages hoặc cáp USB).
2. Trên iPhone, bật VPN **WireGuard / LocalDevVPN** của SideStore (nếu cần refresh).
3. Mở **SideStore** → tab **My Apps** → nhấn dấu **`+`** góc trên → chọn `ShotCoachAI-unsigned.ipa`.
4. Chờ SideStore tự ký bằng Apple ID miễn phí và cài **ShotCoach AI** ra màn hình chính iPhone.
5. Định kỳ mỗi **7 ngày**, bấm **Refresh** trong SideStore (không cần cắm máy tính).

---

## Ghi chú nâng cấp sau này
- Nếu sau này muốn phát hành lên **App Store / TestFlight**, chỉ cần đăng ký Apple Developer (\$99/năm) và chạy `eas build -p ios` (đã có sẵn file `eas.json`).
- Có thể đổi sang `react-native-vision-camera` + `react-native-skia` + mô hình nhận diện khung xương on-device ngay trên cùng project này khi cần auto-shutter tự động khớp dáng thời gian thực.
