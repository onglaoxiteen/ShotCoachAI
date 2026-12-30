# ShotCoach AI — Checklist IPA Native & Kiến trúc Hybrid On-Device (Apple Vision ANE)

> Tài liệu này ghi lại trạng thái nâng cấp từ **Expo Go** lên bản **`.ipa` Native Hybrid On-Device** (nhánh `feat/hybrid-ondevice-ipa`, build tự động qua GitHub Actions `.github/workflows/build-ios-unsigned-ipa.yml` + cài bằng **SideStore** trên iPhone 14 Pro Max).

---

## 0. Kiến trúc Hybrid On-Device đã triển khai (`modules/shotcoach-vision`)

Thay vì phụ thuộc thư viện ngoài dễ xung đột phiên bản Swift/Expo SDK 58, repo đã tích hợp module Expo native nội bộ **`ShotCoachVision`** (`modules/shotcoach-vision/ios/*.swift`) chạy trực tiếp trên **AVFoundation + Apple Vision (Neural Engine / ANE)** và tự động fallback về `expo-camera` khi mở trên Expo Go:

- [x] **Virtual Multi-Camera (`builtInTripleCamera` / `builtInDualWideCamera`):** chuyển mượt `0.5x ↔ 1x ↔ 2x ↔ 3x/5x` bằng `videoZoomFactor` phần cứng, **không chớp đen**.
- [x] **Preset ống kính & thông số quang học thật (`onHardwareInfo`):** đọc `virtualDeviceSwitchOverVideoZoomFactors`, `minExposureTargetBias`/`maxExposureTargetBias`, LiDAR & ống Tele thật của iPhone 14 Pro Max (`0.5x · 1x · 2x · 3x`).
- [x] **Chạm lấy nét tọa độ thật + Nhấn giữ khóa AE/AF + Kéo EV phần cứng:** `focusPointOfInterest`, `exposurePointOfInterest` và `setExposureTargetBias` trực tiếp trên cảm biến (tự tắt lớp phủ EV giả khi chạy IPA native).
- [x] **Chụp khung hình tức thì `<15ms` không tiếng màn trập cho AI Compose (`captureFastFrame`):** trích trực tiếp từ `CVPixelBuffer` của luồng live và crop đúng khung nhìn `3:4 / 1:1 / 9:16`.
- [x] **Apple Vision Neural Engine Live (`~10fps` scan + `~25fps` tracking):**
  - Đếm số khuôn mặt (`VNDetectFaceLandmarksRequest`), phát hiện nhắm/chớp mắt (`eyesClosed`), tọa độ đường tầm mắt (`eyeLineY`).
  - 15 khớp xương cơ thể (`VNDetectHumanBodyPoseRequest`) cảnh báo trực tiếp khi cắt sát cổ chân / cắt ngang ống chân hoặc đỉnh đầu sát mép trên.
  - Tự định vị vật thể chính (ly cà phê, món ăn, thú cưng) bằng `VNGenerateAttentionBasedSaliencyImageRequest` khi không có người.
  - Khóa bám chủ thể 25fps (`VNTrackObjectRequest`) giữ vòng ngắm `ARComposeOverlay` dính chặt vào mẫu kể cả khi mẫu hoặc tay máy xê dịch.
- [x] **Offline "Bạn gái Audit" 40ms trong Thư viện (`auditPhotoAsync`):** chấm tức thì trên chip iPhone (mở mắt rõ / có người chớp mắt, độ nét Laplacian chống rung mờ, độ sáng Luma) không tốn mạng.
- [x] **Hợp nhất Telemetry On-Device → Cloud Gemini (`on_device_vision` trong `backend/worker.ts`):** gửi kèm số mặt, khớp cổ chân, ISO, tốc độ màn trập, cờ `is_low_light` và tiêu cự vật lý đang dùng để Gemini tự chọn đúng profile (`group` / `full_body` / `portrait`) và ưu tiên ống `1x (24mm f/1.78)` khi quán thiếu sáng.

---

## 1. Câu trả lời nhanh: Bản Hybrid này có vẫn mở trên Expo Go được không?

**Có (chế độ tương thích kép).**
- `IS_NATIVE_VISION_AVAILABLE` dùng `requireOptionalNativeModule('ShotCoachVision')`:
  - Khi cài **file `.ipa` qua SideStore**: tự kích hoạt toàn bộ `ShotCoachVisionView` + Apple Vision ANE.
  - Khi mở trên **Expo Go**: tự động lùi về `CameraView` (`expo-camera`) mà không crash.

---

## 2. Đối chiếu các hạng mục Camera Engine (Expo Go → Native IPA)

- [x] **Engine camera Virtual Multi-Camera không chớp đen (`ShotCoachVisionView.swift`):**
  - Tự chọn `builtInTripleCamera` → `builtInDualWideCamera` → `builtInDualCamera` → `builtInWideAngleCamera` (và `builtInTrueDepthCamera` cho cam trước).

- [x] **Preset tiêu cự thật trong `src/components/ZoomDialControl.tsx`:**
  - Nhận prop `nativeHardware` từ sự kiện `onHardwareInfo` để hiển thị đúng mốc quang học thật của máy (ví dụ `0.5x · 1x · 2x · 3x` trên iPhone 14 Pro Max).

- [x] **Lấy nét đúng tọa độ chạm (`focusAtPoint(x, y, lock)`):**
  - Quy đổi qua `AVCaptureVideoPreviewLayer.captureDevicePointConverted(fromLayerPoint:)` chuẩn xác theo khung crop `resizeAspectFill`.

- [x] **Chỉnh đo sáng phần cứng thật (EV Exposure Compensation):**
  - Gắn trực tiếp prop `exposureEv={evValue}` xuống `setExposureTargetBias` và tắt lớp phủ EV mô phỏng khi `IS_NATIVE_VISION_AVAILABLE === true`.

- [x] **Khóa AE/AF chuẩn iPhone:**
  - Nhấn giữ khóa cả AF + AE và tắt `isSubjectAreaChangeMonitoringEnabled` cho tới khi người dùng chạm điểm khác hoặc reset.

- [ ] **Xóa phông quang học / Depth map hậu kì cho nút khẩu độ (`f/1.4 – f/8.0`):**
  - Giai đoạn tiếp theo có thể bật thêm `AVCapturePhotoOutput.isDepthDataDeliveryEnabled` để render bokeh hậu kì thật từ LiDAR / Dual-Pixel Depth.

- [x] **Chụp khung hình nhanh im lặng cho AI Compose (`App.tsx`):**
  - Đã dùng `visionCameraRef.current.captureFastFrame()` không tiếng màn trập, độ trễ `<15ms`.

---

## 3. Hạng mục nâng cấp tùy chọn (chất lượng ảnh & trải nghiệm mượt hơn)

- [ ] **Bộ lọc màu thật (Filter / LUT) thay cho lớp phủ màu tạm (`src/components/FilteredPhotoView.tsx`):**
  - Hiện tại: xem trước filter bằng các lớp View mờ chồng lên nhau (mô phỏng nhanh trên Expo Go).
  - Khi sang IPA native: cân nhắc tích hợp **`@shopify/react-native-skia`** hoặc Core Image (`CIFilter`) để render màu chuẩn xác và xuất ảnh chất lượng gốc.

- [ ] **Cử chỉ Zoom & Lấy nét chạy trên UI Thread (`react-native-gesture-handler` + `react-native-reanimated`):**
  - Hiện tại dùng `PanResponder` JS thread (ổn trên Expo Go, đã tối ưu ref ổn định).
  - Khi sang IPA native: có thể chuyển wheel zoom & kéo EV sang `Reanimated` để đạt độ mượt 120Hz trên iPhone ProMotion, và hỗ trợ **pinch-to-zoom 2 ngón** mượt (`enableZoomGesture` của `VisionCamera`).

- [ ] **Lưu ảnh vào Thư viện iPhone (`expo-media-library` trong `App.tsx`):**
  - Kiểm tra lại `MediaLibrary.requestPermissionsAsync(true)` và `MediaLibrary.Asset.create(item.uri)` trên bản IPA thật (trên iOS standalone sẽ hiện đúng popup quyền `NSPhotoLibraryAddUsageDescription` của ShotCoach AI thay vì quyền của Expo Go).
  - Rà soát lại độ phân giải ảnh lưu và crop đúng tỉ lệ `3:4 / 1:1 / 9:16` (`cropPhotoToAspectRatio` trong `App.tsx`).

---

## 4. Hạng mục Backend (Cloudflare Worker) & Cấu hình trước khi xuất IPA

- [ ] **Deploy bản Worker mới nhất (`backend/worker.ts`):**
  - Đã mở rộng `recommended_zoom` lên `0.5 – 3.5` và cập nhật prompt để AI chủ động chọn `0.5x / 1x / 2x` theo bối cảnh thay vì mặc định `1.2x`.
  - Lệnh chạy trên Windows:
    ```powershell
    cd D:\Github\ShotCoachAI\backend
    npx wrangler deploy
    ```

- [ ] **Kiểm tra URL máy chủ AI mặc định (`src/services/storage.ts`):**
  - Đảm bảo bản IPA có sẵn URL Worker hợp lệ (hoặc luồng hướng dẫn dán URL rõ ràng trong tab **Tôi** nếu phát hành cho người khác).
  - **Không bao giờ** commit `GEMINI_API_KEY` hoặc `ADMIN_TOKEN` vào repo/IPA.

- [ ] **Kiểm tra `app.json` trước khi build IPA:**
  - Cập nhật `expo.version` và `ios.buildNumber` (và chuỗi phiên bản hiển thị trong `src/components/ProfileSettingsScreen.tsx`).
  - Xác nhận đủ các khóa `infoPlist`:
    - `NSCameraUsageDescription`
    - `NSPhotoLibraryUsageDescription`
    - `NSPhotoLibraryAddUsageDescription`
    - `NSMotionUsageDescription`
    - `NSMicrophoneUsageDescription` (giữ nếu dự định quay video, hoặc bỏ nếu chỉ chụp ảnh).
  - Kiểm tra `assets/icon.png` và splash screen hiển thị đẹp trên màn hình chính iPhone.

- [ ] **Tắt / xóa thẻ `AI Debug` trước khi xuất bản IPA chính thức:**
  - Thẻ `AI Debug · Cơ sở chấm điểm` (`src/components/AIDebugCard.tsx`) hiện đang giữ lại trong cả `CoachSuggestionSheet.tsx` và `AlbumScreen.tsx` để dễ theo dõi & tinh chỉnh skill khi test.
  - Khi xuất IPA phát hành: **vô hiệu hóa hoặc gỡ `<AIDebugCard />`** khỏi cả 2 nơi trên (và có thể lược bỏ `scoring_debug` khỏi prompt/schema trong `backend/worker.ts` để giảm token & tăng tốc độ phản hồi).

---

## 5. Quy trình xuất IPA & cài qua SideStore (không cần Mac)

- Xem chi tiết từng bước trong [`SIDESTORE_GUIDE.md`](../SIDESTORE_GUIDE.md).
- Trên nhánh `feat/hybrid-ondevice-ipa`, workflow `.github/workflows/build-ios-unsigned-ipa.yml` tự động chạy ngay khi `git push`:
  1. Chạy kiểm tra local trước khi push:
     ```powershell
     npx tsc --noEmit
     npx expo-modules-autolinking resolve -p ios
     npx expo export --platform ios
     ```
  2. Push lên GitHub → mở tab **Actions** → chọn workflow **Build Unsigned iOS IPA (SideStore)**.
  3. Tải artifact **`ShotCoachAI-unsigned-ipa`** → giải nén lấy `ShotCoachAI-unsigned.ipa` → cài qua **SideStore**.
  4. Test thực tế trên **iPhone 14 Pro Max**:
     - [ ] Chuyển `0.5x ↔ 1x ↔ 2x ↔ 3x` mượt **không chớp đen**, bánh xe zoom hiển thị đúng 4 mốc quang học thật.
     - [ ] Chạm lấy nét đúng điểm & nhấn giữ khóa AE/AF chuẩn iPhone.
     - [ ] Kéo mặt trời đổi độ sáng **thật** trên cảm biến & ảnh chụp ra đúng độ sáng.
     - [ ] Pill **`ANE · ...`** góc trên hiển thị số người/vật thể theo thời gian thực + tiêu cự vật lý & cảnh báo thiếu sáng (khi ISO cao).
     - [ ] Khung nhận diện mặt, khớp xương mờ và cảnh báo tức thì khi mẫu **nhắm/chớp mắt** hoặc **cắt sát cổ chân**.
     - [ ] Bấm **AI Compose**: chụp khung hình im lặng không tiếng màn trập, vòng ngắm bám dính chủ thể ở 25fps khi xê dịch máy, Gemini nhận được telemetry `on_device_vision`.
     - [ ] Mở ảnh trong **Thư viện** app: hiện huy hiệu **`Chip iPhone: ...`** kiểm tra mở mắt / độ nét / độ sáng tức thì (kể cả khi tắt mạng).
