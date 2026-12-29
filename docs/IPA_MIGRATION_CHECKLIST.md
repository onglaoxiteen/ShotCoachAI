# ShotCoach AI — Checklist chuyển từ Expo Go sang IPA Native (SideStore / EAS)

> Tài liệu này ghi lại **toàn bộ các giới hạn của Expo Go** và **các đoạn code cần nâng cấp** khi chuyển sang bản build `.ipa` riêng (qua GitHub Actions `.github/workflows/build-ios-unsigned-ipa.yml` + SideStore, hoặc `eas build`).

---

## 1. Câu trả lời nhanh: Có chuyển sang `react-native-vision-camera` ngay trên Expo Go được không?

**Không.**
- **Expo Go** chỉ chứa sẵn bộ native module mặc định của Expo SDK (ví dụ `expo-camera`, `expo-haptics`, `expo-sensors`...).
- `react-native-vision-camera` chứa mã **Swift / Objective-C native riêng**, nên **bắt buộc phải build IPA riêng** (hoặc `expo-dev-client` IPA cài qua SideStore) thì mới chạy được.
- Do đó lộ trình hợp lý nhất là:
  1. **Chốt UX/UI, luồng AI Compose, Thư viện & Crop/Filter trên Expo Go** như hiện tại.
  2. Khi mọi thứ ổn → **Build `.ipa` riêng** và thực hiện lần lượt các mục bên dưới.

---

## 2. Hạng mục BẮT BUỘC nâng cấp khi chuyển sang `react-native-vision-camera` (Camera Engine)

Hiện tại app dùng `expo-camera` và đang có các giải pháp tạm (workaround) do giới hạn của Expo Go:

- [ ] **Đổi engine camera từ `expo-camera` → `react-native-vision-camera`:**
  - Cài đặt: `npx expo install react-native-vision-camera react-native-reanimated` (nếu dùng zoom mượt UI thread).
  - Thêm plugin vào `app.json` (giữ `NSCameraUsageDescription`).
  - Lợi ích lớn nhất: sử dụng **virtual multi-camera device**:
    ```ts
    const device = useCameraDevice('back', {
      physicalDevices: ['ultra-wide-camera', 'wide-angle-camera', 'telephoto-camera'],
    });
    ```
    → **Chấm dứt hoàn toàn hiện tượng chớp đen** khi chuyển `0.5x ↔ 1x ↔ 2x ↔ 3x/5x` (không còn `beginConfiguration` / tháo-gắn lại `AVCaptureDeviceInput` như `expo-camera`).

- [ ] **Thay thế công thức zoom ước lượng trong `src/components/ZoomDialControl.tsx`:**
  - Hiện tại: dùng hằng số `LN_IOS_PHOTO_MAX_ZOOM = Math.log(105)` và đoán tiêu cự Tele theo `Dimensions.get('screen').width` (`402/440` → `5x`, có LiDAR → `3x`, còn lại → `2x`), đồng thời truyền `selectedLens` thủ công.
  - Khi sang IPA native: dùng trực tiếp **`device.minZoom`**, **`device.neutralZoom`**, **`device.maxZoom`** và **`device.physicalDevices`** thật từ `VisionCamera`.
  - Xóa hoàn toàn logic `selectedLens` & `onAvailableLensesChanged` cũ của `expo-camera`.

- [ ] **Lấy nét đúng tọa độ chạm (`camera.focus({ x, y })`):**
  - Hiện tại trong `App.tsx`: chạm vào màn hình chỉ bật `autofocus='on'` toàn khung (vì `expo-camera` không mở `focusPointOfInterest`).
  - Khi sang IPA native: gọi `await cameraRef.current?.focus({ x, y })` với đúng tọa độ ngón tay (kiểm tra `device.supportsFocus`).

- [ ] **Chỉnh đo sáng phần cứng thật (EV Exposure Compensation):**
  - Hiện tại trong `App.tsx`: thanh mặt trời `evValue` (`-2.0 .. +2.0`) mới chỉ **mô phỏng bằng lớp phủ màu** (`evOverlayColor` + `evOverlayOpacity`), ảnh chụp thật chưa thay đổi độ sáng phần cứng.
  - Khi sang IPA native: gắn trực tiếp vào prop **`exposure={evValue}`** của `VisionCamera` (giới hạn theo `device.minExposure` / `device.maxExposure`), và xóa lớp overlay giả `evOverlayColor` / `evOverlayOpacity`.

- [ ] **Khóa AE/AF chuẩn iPhone:**
  - Hiện tại trong `App.tsx`: nhấn giữ bật `autofocusMode = 'on'` (chỉ khóa AF tạm thời theo hành vi `expo-camera`).
  - Khi sang IPA native: kết hợp `focus({ x, y })` + khóa exposure/AF theo API native (không tự đổi lại `off` cho tới khi người dùng chạm điểm khác).

- [ ] **Xóa phông quang học / Depth thật cho nút khẩu độ (`f/1.4 – f/8.0`):**
  - Hiện tại trong `src/components/ProfileSettingsScreen.tsx` đang ghi rõ: *"Expo Go dùng gợi ý AI; xóa phông quang học thật cần build .ipa native"*.
  - Khi sang IPA native: bật `enableDepthData` / `AVCapturePhotoOutput.isDepthDataDeliveryEnabled` (hoặc tích hợp xử lý Portrait bokeh trên ảnh chụp thật).

- [ ] **Kiểm tra chụp khung hình nhanh cho AI Compose (`App.tsx`):**
  - Hiện tại `runLiveCompose` gọi `cameraRef.current.takePictureAsync({ quality: 0.5, skipProcessing: true })`.
  - Khi sang IPA native: chuyển sang `cameraRef.current.takePhoto({ enableShutterSound: false })` (hoặc lấy frame snapshot nhẹ hơn để AI phân tích nhanh và không phát tiếng màn trập).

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
- Khi đã thêm `react-native-vision-camera` (hoặc bất kỳ native lib mới nào):
  1. Đảm bảo plugin tương ứng đã khai báo trong `app.json`.
  2. Chạy kiểm tra local trước khi push:
     ```powershell
     npx tsc --noEmit
     npx expo export --platform ios
     ```
  3. Push lên GitHub → tab **Actions** → chạy **Build Unsigned iOS IPA (SideStore)**.
  4. Tải artifact `ShotCoachAI-unsigned.ipa` → cài qua **SideStore**.
  5. Test thực tế trên iPhone:
     - [ ] Chuyển `0.5x ↔ 1x ↔ 2x ↔ 3x/5x` mượt **không chớp đen**.
     - [ ] Chạm lấy nét đúng điểm & nhấn giữ khóa AE/AF chuẩn iPhone.
     - [ ] Kéo mặt trời đổi độ sáng **thật** trên cảm biến & ảnh chụp ra đúng độ sáng.
     - [ ] Đổi tỉ lệ `3:4 / 1:1 / 9:16` có animation mượt, tầng 1 đứng yên cố định.
     - [ ] Chụp lưu vào Thư viện app → chấm điểm Rubric → Filter/Crop → lưu vào Ảnh iPhone không mất góc, đúng tỉ lệ.
     - [ ] AI Compose tự chọn đúng tiêu cự theo cảnh & cho phép chỉnh tay lại bằng bánh xe zoom.
