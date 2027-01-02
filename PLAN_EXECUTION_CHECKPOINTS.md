# ShotCoach AI — Kế hoạch Thực thi Tổng thể & Bảng Checkpoint Tiếp nối

> **Mục đích tài liệu:** Lưu trữ toàn bộ kế hoạch nâng cấp tiếp theo của **ShotCoach AI** dưới dạng checklist có trạng thái (`[ ]` / `[x]`). Nếu phiên làm việc bị gián đoạn hoặc hết quota giữa chừng, ở phiên mới chỉ cần nhắn:
> **`"Đọc file PLAN_EXECUTION_CHECKPOINTS.md và tiếp tục từ checkpoint chưa hoàn thành tiếp theo"`** — AI sẽ nắm đầy đủ bối cảnh, quyết định kiến trúc và làm tiếp chính xác từ vị trí đang dở.

---

## 0. Quy tắc Tiếp nối Phiên (Session Handoff Protocol cho AI)

1. **Đọc file này đầu tiên** khi bắt đầu phiên mới, kiểm tra bảng **Tổng hợp Tiến độ** bên dưới và `git log -n 5 --oneline`.
2. **Làm cuốn chiếu từng Checkpoint (`CP-x.y`):**
   - Sau khi hoàn thành mỗi checkpoint, bắt buộc chạy `npx tsc --noEmit` (và `npm test` từ sau `CP-0.3`) đảm bảo **0 lỗi**.
   - Cập nhật ngay `[ ]` thành `[x]`, điền **Commit SHA** và ngày/ghi chú ngắn vào đúng dòng checkpoint và bảng Tổng hợp Tiến độ trong file `PLAN_EXECUTION_CHECKPOINTS.md` này.
   - Commit code kèm cập nhật file `PLAN_EXECUTION_CHECKPOINTS.md` và `git push origin main` (ở `CP-0.1` là bước gộp sang `main`).
3. **Quy tắc Xuất IPA & Deploy Worker:**
   - **KHÔNG tự động gắn tag `v*` / KHÔNG tự kích hoạt xuất IPA** sau mỗi checkpoint. Chỉ push code lên nhánh `main` để lưu tiến độ; chỉ xuất IPA khi người dùng yêu cầu rõ.
   - Nếu checkpoint có sửa `backend/worker.ts` hoặc `backend/adminHtml.ts`, ghi chú rõ ở cuối câu trả lời để người dùng chạy `npx wrangler deploy` trên máy cá nhân (hoặc deploy khi kết thúc Phase).

---

## 1. Các Quyết định Kiến trúc Đã Chốt (ADR)

- **Nhánh làm việc & Cài đặt test:** Gộp (`fast-forward`) toàn bộ nhánh `feat/hybrid-ondevice-ipa` vào **`main`**. Từ nay phát triển trực tiếp trên `main` và kiểm thử 100% qua bản **`.ipa` cài trên iPhone 14 Pro Max** (không dùng Expo Go để test nữa).
- **Chân dung người dùng chính:**
  1. **Ưu tiên số 1:** Cặp đôi / bạn bè chụp hộ nhau (giao diện khung ngắm tối giản, phản hồi thị giác im lặng cho người cầm máy).
  2. **Ưu tiên số 2 (bổ trợ):** Đặt máy tự chụp rảnh tay (`Hands-free Capture`) từ khoảng cách 2–3m.
- **Chi phí & Tầng Cloud AI:** Lúc chụp live (`/v1/coach`) giữ **100% trên `flash-lite`** (`gemini-3.5-flash-lite` kèm fallback, schema gọn nhẹ tránh timeout `18s`). Riêng tác vụ biên soạn/trích xuất hướng dẫn dáng (`/v1/pose-guide`, chỉ chạy 1 lần lúc tạo pose rồi lưu cứng vào `PoseTemplate.steps`) ưu tiên **`Gemini Flash` bản chuẩn** (`gemini-3.6-flash` / `gemini-2.5-flash`, fallback `flash-lite`) để câu hướng dẫn 3 bước tinh tế, tự nhiên mà không cần tới model lớn Pro.
- **Bảo mật Worker thực tế:** Bật **Rate Limit theo IP** ngay trên Cloudflare Worker + header `x-app-key` nhẹ chống bot quét ngẫu nhiên (không khoá cứng CORS, không dùng Apple App Attest vì đang cài qua SideStore / tài khoản Apple ID miễn phí).
- **Không gọi Cloud ngầm sau khi tự chụp:** Giữ chụp lưu Thư viện nháp 0 độ trễ, tuyệt đối không tự động gửi hàng loạt ảnh nháp lên Gemini chấm điểm nền. Thay bằng kiểm định ảnh **100% On-Device miễn phí** (`auditPhotoOnDeviceAsync` trên Apple Vision ANE) để gắn nhãn nhanh ảnh nhắm mắt / mờ rung / thiếu sáng.
- **Thêm & Biên soạn dáng mới (`AddCustomPoseModal` & Admin):** Mặc định giữ tách dáng 100% On-Device (~0.3s, offline) + tự suy luận `category` 0ms từ khớp xương ANE. Thêm nút tuỳ chọn **`"✨ AI Tạo hướng dẫn & Tag"`** (dùng `Gemini Flash`, gửi kèm khớp xương ANE) tự sinh tên dáng, `#tag` và **3 bước tạo dáng ngắn (`steps[]`: Thân/Chân → Tay/Đạo cụ → Mặt/Ánh nhìn)** cho phép sửa tay trước khi lưu; hiển thị `steps[]` trong modal xem nhanh ảnh mẫu kèm nút loa đọc 1 chạm.
- **Phản hồi khớp dáng (`Live Coach`):** Không phát giọng nói TTS nhắc sửa từng khớp mỗi 2 giây ở nơi đông người, không nhồi luật góc 2D cứng (`maxDeltaDeg`) vào Skills JSON. Thay bằng **phản hồi màu sắc trực quan theo vùng (Đầu vs Thân/Tay)** trên `PoseOverlay`.
- **Pose Pack & Học gu:** Pose Pack do Admin biên soạn hoặc nhập/xuất file `.json` (gồm cả `steps[]`, không cần hệ thống tài khoản user). Học gu (`tasteProfile.ts`) lưu **100% cục bộ trên máy**, không thu thập telemetry về server.

---

## 2. Bảng Tổng hợp Tiến độ (Progress Dashboard)

| Phase | Hạng mục chính | Số CP | Trạng thái | Ghi chú / Commit gần nhất |
| :--- | :--- | :---: | :---: | :--- |
| **Phase 0** | Gộp nhánh `main`, Rate-limit Worker & Khung Unit Test | 3 | ✅ Hoàn thành | `CP-0.1` (`15b7b75`), `CP-0.2` (`b1b8092`), `CP-0.3` (`12de620`) |
| **Phase 1** | Nối `Custom Pose + #tag` với AI, Luồng `ShotRecipe` liên tục & Auto Face AF/AE | 4 | ✅ Hoàn thành | `CP-1.1` (`54130c9`), `CP-1.2` (`d0563a5`), `CP-1.3` (`8fe11e4`), `CP-1.4` (`47f6453`) |
| **Phase 2** | Tách gọn `App.tsx` (~3.000 dòng) thành 3 Custom Hooks | 3 | ✅ Hoàn thành | `CP-2.1` (`2fb979f`), `CP-2.2` (`60013f1`), `CP-2.3` (`f939eb0`) |
| **Phase 3** | Auto-category 0ms, AI tạo `steps[]` & Tag (`Flash`), Khớp vùng & On-Device Audit | 4 | ✅ Hoàn thành | `CP-3.1` (`3f1eb5e`), `CP-3.2` (`4a9057c`), `CP-3.3` (`0aeeba1`), `CP-3.4` (`c1336ac`) |
| **Phase 4** | Tính năng "Wow": Reference Match ("Chụp giống ảnh mẫu") & Pose Pack JSON | 3 | ✅ Hoàn thành | `CP-4.1` (`8e25adf`), `CP-4.2` (`db4e56a`), `CP-4.3` (`32af675`) |
| **Phase 5** | Tổng kiểm tra, Deploy Worker & Xuất IPA nghiệm thu trên iPhone 14 Pro Max | 2 | ✅ Hoàn thành | `CP-5.1` QA OK, `CP-5.2` tag `v1.4.0-shot-recipe` |
| **Phase 6** | Cloud Pose Library chuẩn (Cloudflare **D1 + R2** + Admin Tab + App Sync) | 4 | ✅ Hoàn thành | `CP-6.1` (`bb540a8`), `CP-6.2` (`3fa28ab`), `CP-6.3` (`b1bf18b`), `CP-6.4` (`968aed9`) |

---

## 3. Chi tiết Từng Giai đoạn & Checkpoints

### Phase 0 — Dọn nền, Gộp vào `main` & Bảo vệ Worker

- [x] **`CP-0.1` — Fast-forward gộp `feat/hybrid-ondevice-ipa` vào nhánh `main`**
  - **Thao tác:** Kiểm tra trạng thái sạch trên `feat/hybrid-ondevice-ipa`, checkout `main`, chạy `git merge --ff-only feat/hybrid-ondevice-ipa` và `git push origin main`. Chuyển nhánh làm việc hiện tại sang `main`.
  - **Kiểm chứng:** `git log -n 1 main` trùng commit mới nhất; workflow `.github/workflows/build-ios-unsigned-ipa.yml` có mặt trên `main` (vẫn chỉ chạy khi `workflow_dispatch` hoặc push tag `v*`).
  - **Commit / Ghi chú:** Hoàn thành fast-forward `8c089a0..fc74aac` sang `main`.

- [x] **`CP-0.2` — Bảo vệ `backend/worker.ts` bằng Rate Limit theo IP + Soft `x-app-key`**
  - **File:** `backend/worker.ts`, `backend/wrangler.toml` (comment hướng dẫn), `src/services/aiCoach.ts`.
  - **Nội dung:**
    - Bổ sung bộ đếm Rate Limit trượt theo IP (`CF-Connecting-IP`) ngay trong Worker (kết hợp bộ nhớ Isolate + fallback nhẹ, giới hạn hợp lý ~25 request AI/phút/IP) trả mã `429` kèm thông báo tiếng Việt thân thiện khi vượt ngưỡng.
    - Hỗ trợ biến môi trường tuỳ chọn `env.APP_KEY`: nếu được cấu hình trên Worker thì kiểm tra header `x-app-key` từ `aiCoach.ts` (nếu chưa cấu hình secret thì vẫn tương thích ngược để không làm gãy bản IPA đang cài).
  - **Kiểm chứng:** `npx tsc --noEmit` pass; ghi chú nhắc deploy Worker (`npx wrangler deploy`).
  - **Commit / Ghi chú:** `b1b8092` — Thêm `guardAiEndpoint` (25 req/phút/IP + soft `x-app-key` tương thích ngược), nhắc chạy `npx wrangler deploy`.

- [x] **`CP-0.3` — Thiết lập khung Unit Test nhẹ (`node --test`) cho các hàm lõi**
  - **File:** `package.json` (script `"test"`), `src/services/__tests__/poseMatcher.test.ts`, `src/services/__tests__/scoringAndNormalize.test.ts`.
  - **Nội dung:** Dùng trình chạy test tích hợp sẵn của Node 22 (không cài thêm thư viện nặng làm phình `node_modules`) để kiểm thử:
    1. `computeWeightedScore` theo trọng số từng `PhotographerProfile`.
    2. `evaluateLivePoseMatch` (trường hợp khớp dáng + mở mắt, trường hợp khớp dáng nhưng `eyesClosed: true` phải chặn `isReadyToLock`, trường hợp xoay ngang `landscapeLeft`/`landscapeRight` và `poseScale`).
  - **Kiểm chứng:** `npm test` và `npx tsc --noEmit` pass 100%.
  - **Commit / Ghi chú:** `12de620` — 13/13 unit tests pass trên Node 22 không cài thêm package ngoài.

---

### Phase 1 — Nối dây `Pose ↔ Cloud AI ↔ Hands-free` & Auto Face AF/AE

- [x] **`CP-1.1` — Đưa `customPoses` + `#tag` vào `Pose Index` gửi cho Cloud AI**
  - **File:** `src/services/aiCoach.ts`, `App.tsx`, `backend/worker.ts`.
  - **Nội dung:**
    - Truyền danh sách `customPoses` vào `analyzeCameraFrame`.
    - Gộp `POSE_CATALOG` + `customPoses` thành chỉ mục gọn `{ id, name, category, people, tags, lens, angle }`.
    - Tiền lọc ngay trên máy dựa vào số người/mặt từ `onDeviceVision` (ví dụ: cảnh 1 người thì ưu tiên dáng 1 người lên trước) và gửi tối đa ~25–30 ứng viên tốt nhất lên Worker.
    - Mở rộng `validPoseIds` trong `aiCoach.ts` bao gồm cả ID dáng tự thêm (`pose_custom_*`); cập nhật `IncomingPose` và `buildSystemPrompt` trong `backend/worker.ts` để hiển thị `#tag` cho Gemini chọn chính xác.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass.
  - **Commit / Ghi chú:** `54130c9` — Thêm `buildPoseCandidatesForAI`, hỗ trợ `pose_custom_*` + `#tag` trên cả Client & Worker.

- [x] **`CP-1.2` — Lớp `ShotRecipe` mỏng ở Client & Giữ mạch `AI Compose → Khung dáng → Hands-free`**
  - **File:** `src/types.ts`, `src/components/ComposeBottomStrip.tsx`, `src/components/CoachSuggestionSheet.tsx`, `App.tsx`.
  - **Nội dung:**
    - Định nghĩa interface `ActiveShotRecipe` gọn ở Client kết hợp gợi ý của `AICoachResult` (`profileId`, `poseId`, `recommendedZoom`, `recommendedAperture`, `targetPitchDeg`).
    - Thêm chip/nút 1 chạm **"Gắn dáng: `<Tên dáng #1>`"** ngay trên `ComposeBottomStrip.tsx` để user bật khung dáng gợi ý ngay lập tức mà không phải mở sheet cuộn xuống dưới cùng.
    - Tách bạch 2 hành động khi rời `AI Compose`:
      1. **Áp dụng & Chụp (`Apply Recipe`):** Thoát lớp phủ quét AR nhưng **giữ nguyên `activePoseId`, `zoomMultiplier` và `aperture`** mà AI vừa căn, cho phép bấm chụp hoặc bật luôn `Hands-free Capture`.
      2. **Huỷ (`Cancel`):** Mới khôi phục về zoom cũ và xoá trạng thái tạm.
  - **Kiểm chứng:** `npx tsc --noEmit` pass; kiểm tra luồng state không bị mất `activePoseId` khi chuyển từ Compose về màn chụp chính.
  - **Commit / Ghi chú:** `d0563a5` — Bổ sung `ActiveShotRecipe`, chip `Gắn dáng` 1 chạm trên `ComposeBottomStrip` và tách `Áp dụng` / `Huỷ AI`.

- [x] **`CP-1.3` — Tự động Lấy nét & Đo sáng Bám mặt (Auto Face AF/AE) trên chip iPhone**
  - **File:** `modules/shotcoach-vision/ios/ShotCoachVisionView.swift`, `modules/shotcoach-vision/ios/VisionFrameAnalyzer.swift` (nếu cần truyền toạ độ mặt chuẩn camera).
  - **Nội dung:**
    - Khi camera đang ở chế độ tự động (người dùng **không** khoá nét tay `isFocusLocked == false` và đã qua `4.5s` kể từ lần chạm tay lấy nét cuối cùng), nếu Apple Vision phát hiện khuôn mặt chính (`primaryFace`):
    - Tự cập nhật êm `focusPointOfInterest` + `exposurePointOfInterest` vào tâm khuôn mặt với cơ chế chống giật: chỉ cập nhật khi tâm mặt dịch chuyển `> 6%` khung hình và cách lần cập nhật trước tối thiểu `0.65s` (dùng `.continuousAutoFocus` & `.continuousAutoExposure` để chuyển nét mượt tự nhiên như Camera gốc của iPhone, không làm nhấp nháy khung ngắm).
  - **Kiểm chứng:** Rà kỹ cú pháp Swift, kiểu `CGPoint`/thread-safety trên `sessionQueue`, `npx tsc --noEmit` pass.
  - **Commit / Ghi chú:** `8fe11e4` — Auto Face AF/AE mượt vào tầm mắt mặt chính (`>6%` dịch chuyển, `>=0.65s` debounce, `4.5s` nhường chạm tay).

- [x] **`CP-1.4` — Liên kết mềm `Skills ↔ Pose` qua `preferredPoseTags` trong Hồ sơ Nhiếp ảnh gia**
  - **File:** `src/types.ts`, `src/data/defaultSkills.json`, `src/services/aiCoach.ts`, `backend/worker.ts`, `backend/adminHtml.ts`.
  - **Nội dung:**
    - Thêm trường tuỳ chọn `preferredPoseTags?: string[]` và `preferredPoseIds?: string[]` vào `PhotographerProfile`.
    - Cập nhật 6 profile mặc định trong `defaultSkills.json` (bản `2026.12.5`) với các `preferredPoseTags` hợp ngữ cảnh (vd: profile Cafe ưu tiên `["cafe", "ngồi ghế", "cầm ly"]`).
    - Khi lọc danh sách ứng viên gửi lên AI ở `aiCoach.ts` và trong prompt của `worker.ts`, cộng điểm ưu tiên cho các dáng (cả dáng sẵn lẫn dáng tự thêm của user) có khớp `preferredPoseTags`. Hỗ trợ hiển thị/chỉnh sửa trường này trong `adminHtml.ts`.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass; JSON `defaultSkills.json` hợp lệ.
  - **Commit / Ghi chú:** `47f6453` — Nâng `defaultSkills.json` lên `2026.12.5`, nối mềm `preferredPoseTags`/`preferredPoseIds` trên Client, Worker & Admin UI.

---

### Phase 2 — Tách gọn `App.tsx` thành Custom Hooks dễ bảo trì

- [x] **`CP-2.1` — Tách hook `src/hooks/useHandsFreeCapture.ts`**
  - **File:** `src/hooks/useHandsFreeCapture.ts`, `App.tsx`.
  - **Nội dung:** Di chuyển toàn bộ state, refs và vòng lặp `150ms` của Tự chụp rảnh tay (`handsFreeEnabled`, `handsFreeBanner`, `poseOverlayAccentColor`, đếm khoá `1.1s`, kiểm tra `!eyesClosed`, giọng báo `"Đã chụp"`, cooldown `3.8s`) sang hook độc lập.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass; hành vi giữ nguyên 100%.
  - **Commit / Ghi chú:** `2fb979f` — Tách `useHandsFreeCapture` + helper `toggleHandsFree`.

- [x] **`CP-2.2` — Tách hook `src/hooks/useStageGestures.ts`**
  - **File:** `src/hooks/useStageGestures.ts`, `App.tsx`.
  - **Nội dung:** Di chuyển `stagePanResponder` và toàn bộ logic chạm 1 ngón lấy nét, nhấn giữ `460ms` khoá AE/AF, vuốt dọc chỉnh EV mượt 60fps, và giữ 2 ngón kéo pinch-to-resize khung dáng (`poseScale` `0.35x–2.2x`) sang hook riêng.
  - **Kiểm chứng:** `npx tsc --noEmit` pass; không rớt frame khi kéo EV hoặc pinch 2 ngón.
  - **Commit / Ghi chú:** `60013f1` — Tách `useStageGestures` độc lập khỏi `App.tsx`.

- [x] **`CP-2.3` — Tách hook `src/hooks/useAICompose.ts`**
  - **File:** `src/hooks/useAICompose.ts`, `App.tsx`.
  - **Nội dung:** Gom luồng 4 pha `idle → scanning → aim_ring → zoom_frame → ready`, quản lý `aiResult`, `ActiveShotRecipe`, điều khiển mượt `smoothZoomToMultiplier` và áp dụng/huỷ Compose sang hook riêng, giúp `App.tsx` gọn sạch, dễ đọc.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass.
  - **Commit / Ghi chú:** `f939eb0` — Tách `useAICompose`, rút gọn `App.tsx` từ `3.141` xuống `2.453` dòng (-688 dòng).

---

### Phase 3 — Thông minh hoá Thêm Dáng, Khớp Dáng Theo Vùng & Kiểm định Nháp On-Device

- [x] **`CP-3.1` — Tự suy luận `category` 0ms ngay trên máy khi tách dáng (`PoseExtractor`)**
  - **File:** `modules/shotcoach-vision/ios/PoseExtractor.swift`, `modules/shotcoach-vision/src/index.ts`, `src/components/AddCustomPoseModal.tsx`.
  - **Nội dung:** Từ kết quả nhận diện khớp xương và số người ngay trên ANE, tự động suy luận `suggestedCategory` (`group` nếu `>=3` người, `couple` nếu `2` người, `seated` nếu tỷ lệ gấp hông–gối rõ, `full_body` nếu thấy rõ cổ chân & chiều cao cơ thể dài, mặc định `portrait`/`cafe`) và điền sẵn trên `AddCustomPoseModal` với tốc độ **0ms, 100% offline**.
  - **Kiểm chứng:** Rà kỹ Swift types, `npx tsc --noEmit` pass.
  - **Commit / Ghi chú:** `3f1eb5e` — Thêm `inferSuggestedCategory` 0ms offline trên ANE (`group`/`couple`/`seated`/`dynamic`/`full_body`/`portrait`).

- [x] **`CP-3.2` — Nút tuỳ chọn `"✨ AI Tạo hướng dẫn & Tag"` dùng `Gemini Flash` (sinh 3 bước `steps[]` + `#tag`)**
  - **File:** `src/types.ts`, `src/services/customPoseStore.ts`, `backend/worker.ts`, `src/services/aiCoach.ts`, `src/components/AddCustomPoseModal.tsx`, `src/components/PoseOverlay.tsx`.
  - **Nội dung:**
    - Thêm trường `steps?: string[]` (3 bước ngắn: *1. Thân/Chân → 2. Tay/Đạo cụ → 3. Mặt/Ánh nhìn*) vào `PoseTemplate` và lưu bền vững trong `customPoseStore.ts`.
    - Thêm route `POST /v1/pose-guide` trên `worker.ts`: ưu tiên model **`Gemini Flash` bản chuẩn** (`gemini-3.6-flash` / `gemini-2.5-flash`, fallback `gemini-3.5-flash-lite`), nhận ảnh nén kèm tóm tắt khớp xương/số người từ ANE, trả JSON gọn `{ suggestedName, category, tags[], shortTip, steps: [bước 1, bước 2, bước 3] }`.
    - Trên `AddCustomPoseModal`: thêm nút `"✨ AI Tạo hướng dẫn & Tag"` (chỉ gọi khi bấm, tôn trọng `aiConsentAccepted`) tự điền tên, gắn `#tag`, mẹo ngắn và hiển thị 3 ô `steps[]` cho phép user/Admin chỉnh sửa câu chữ trước khi Lưu.
    - Trên `PoseOverlay` (modal xem nhanh ảnh demo khi đi chụp): hiển thị rõ danh sách 3 bước `1 - 2 - 3` kèm nút loa đọc nhanh 1 chạm (`expo-speech` tiếng Việt).
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass.
  - **Commit / Ghi chú:** `4a9057c` — Thêm `POST /v1/pose-guide` (Gemini Flash), `callGeminiJson`, nút AI tạo `steps[]` + chỉnh tay và loa đọc 1 chạm ở `PoseOverlay`.

- [x] **`CP-3.3` — Phản hồi khớp dáng im lặng theo vùng (Đầu vs Thân/Tay) trên `PoseOverlay`**
  - **File:** `src/services/poseMatcher.ts`, `src/components/PoseOverlay.tsx`, `src/services/__tests__/poseMatcher.test.ts`.
  - **Nội dung:**
    - Mở rộng `PoseMatchEvaluation` trả riêng `headMatched: boolean` và `bodyMatched: boolean`.
    - Trên `PoseOverlay` (khi bật `Hands-free Capture`), cho phép khung đầu và khung xương thân đổi màu độc lập (ví dụ: đầu đã vào đúng khung thì vòng đầu xanh ngọc `#34D399`, tay/vai chưa khớp thì nét xương thân màu vàng `#F5C451`), giúp mẫu đứng xa 2–3m nhìn hình hiểu ngay cần chỉnh phần nào mà không gây ồn bằng giọng nói liên tục.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass (`15/15`).
  - **Commit / Ghi chú:** `0aeeba1` — Thêm `headMatched`/`bodyMatched` (ngưỡng `72`), truyền qua `HandsFreeBannerState` và `useHandsFreeCapture` (`poseOverlayHeadAccentColor`/`poseOverlayBodyAccentColor`), tô màu độc lập khung đầu vs xương thân trong `AnePoseSvgShapes`.

- [x] **`CP-3.4` — Kiểm định ảnh nháp On-Device miễn phí (`auditPhotoOnDeviceAsync`) & Học gu cục bộ mở rộng**
  - **File:** `src/types.ts`, `src/services/draftStore.ts`, `src/components/AlbumScreen.tsx`, `src/services/tasteProfile.ts`, `App.tsx`.
  - **Nội dung:**
    - Lưu kèm `onDeviceAudit` (chạy nền nhẹ bằng `auditPhotoOnDeviceAsync` ngay trên chip iPhone sau khi chụp, 0 tốn mạng/quota) và `poseId` vào `DraftPhoto` (đồng thời bổ sung cơ chế re-resolve đường dẫn ảnh nháp trong `Documents/drafts/` giống `customPoseStore` để cài đè IPA qua SideStore không bao giờ mất ảnh nháp).
    - Hiển thị nhãn cảnh báo nhỏ tinh tế trong `AlbumScreen` nếu ảnh bị `Nhắm mắt` hoặc `Mờ rung` để bạn gái duyệt ảnh nhanh và chỉ bấm `"Chấm điểm AI"` cho những tấm đạt chuẩn.
    - Mở rộng `tasteProfile.ts` (100% cục bộ) ghi nhớ thêm `savedPoseCounts` và `savedProfileCounts` mỗi khi xuất ảnh sang Apple Photos, dùng để ưu tiên sắp xếp dáng hợp gu.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass (`15/15`).
  - **Commit / Ghi chú:** `c1336ac` — Thêm `onDeviceAudit`/`poseId` vào `DraftPhoto`, `reResolveDraftUri` cho `Documents/drafts/`, chạy nền `auditPhotoOnDeviceAsync` sau khi chụp, nhãn cảnh báo nhỏ trên ô lưới `AlbumScreen` (`Nhắm mắt`/`Mờ rung`/`Thiếu sáng`/`Dư sáng`) và lưu cục bộ `savedPoseCounts`/`savedProfileCounts` trong `tasteProfile.ts`.

---

### Phase 4 — Tính năng "Wow": Reference Match ("Chụp giống ảnh mẫu") & Pose Pack JSON

- [x] **`CP-4.1` — Backend & Service phân tích Công thức từ Ảnh mẫu (`Reference Match`)**
  - **File:** `backend/worker.ts`, `src/services/aiCoach.ts`, `src/types.ts`.
  - **Nội dung:**
    - Thêm route gọn `POST /v1/reference-recipe` trên `worker.ts` (dùng `flash-lite`): từ 1 tấm ảnh mẫu user thích, trích xuất `{ sceneName, recommendedLens, recommendedAperture, targetPitchDeg, subjectBox, lightingTip, poseTip, filterParams }`.
    - Ở Client, kết hợp song song kết quả Cloud trên với `extractPoseFromPhotoOnDeviceAsync` (ANE tách viền dáng/khung xương 1:1) để tạo thành một `ActiveShotRecipe` hoàn chỉnh + tuỳ chọn lưu luôn vào Thư viện dáng.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass (`15/15`).
  - **Commit / Ghi chú:** `8e25adf` — Thêm `POST /v1/reference-recipe` (flash-lite + `callGeminiJson` + `guardAiEndpoint`), `ReferenceRecipeResult` trong `src/types.ts`, `lensToZoomMultiplier`, `analyzeReferencePhotoRecipe` & `buildRecipeFromReference` trong `src/services/aiCoach.ts`.

- [x] **`CP-4.2` — Giao diện & Trải nghiệm `"Chụp giống ảnh mẫu"` trên Camera**
  - **File:** `src/components/PosePickerModal.tsx` (hoặc nút vào nhanh), `src/hooks/useAICompose.ts`, `App.tsx`.
  - **Nội dung:**
    - Cho phép chọn **"Chụp theo ảnh mẫu"** → tự động cài tiêu cự gợi ý, mức xoá phông, phủ khung dáng 1:1 của ảnh mẫu lên viewfinder, dẫn hướng độ nghiêng máy `targetPitchDeg`, bật sẵn preset màu tham chiếu cho bản nháp và sẵn sàng cho cả chụp hộ lẫn `Hands-free Capture`.
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass (`15/15`).
  - **Commit / Ghi chú:** `db4e56a` — Thêm nút gọn `"Ảnh mẫu"` cạnh `"+ Thêm dáng"` trong `PosePickerModal.tsx`, chạy song song `analyzeReferencePhotoRecipe` + `extractPoseFromPhotoOnDeviceAsync`, tự lưu pose 1:1 và đổ thẳng vào `ActiveShotRecipe` (lens, khẩu, lưới, góc nghiêng, filter tham chiếu).

- [x] **`CP-4.3` — Nhập / Xuất Gói Khung Dáng (`Pose Pack .json`) kèm `steps[]`**
  - **File:** `src/services/customPoseStore.ts`, `src/components/ProfileSettingsScreen.tsx` (hoặc `PosePickerModal.tsx`), `backend/adminHtml.ts` (công cụ hỗ trợ Admin biên soạn nhanh nếu cần).
  - **Nội dung:** Hỗ trợ xuất các dáng tự thêm (vector ANE + `#tag` + 3 bước hướng dẫn `steps[]` + metadata) ra file `.json` và nhập gói `Pose Pack .json` do Admin biên soạn vào máy chỉ bằng 1 chạm chọn file (tương tự tính năng nhập file JSON Skills).
  - **Kiểm chứng:** `npx tsc --noEmit` & `npm test` pass (`16/16`).
  - **Commit / Ghi chú:** `32af675` — Thêm `serializePosePack`, `parsePosePackJson`, `importPosePack` (bảo toàn `steps[]`, `tags[]`, vector; tự bỏ `file://` cục bộ), card xuất/nhập JSON dùng `Share.share` + Modal dán JSON không cần thêm native module tại `ProfileSettingsScreen.tsx`, và unit test round-trip.

---

### Phase 5 — Tổng Kiểm tra, Deploy Worker & Xuất IPA Nghiệm thu

- [x] **`CP-5.1` — Tổng kiểm tra toàn bộ hệ thống & Đồng bộ Cloudflare Worker**
  - **Nội dung:**
    - Chạy `npx tsc --noEmit`, `npm test`, và kiểm tra tính tương thích autolinking của module Swift `ShotCoachVision`.
    - Kiểm tra danh sách thay đổi trong `backend/` và hướng dẫn người dùng chạy `npx wrangler deploy` cập nhật Worker.
  - **Commit / Ghi chú:** `tsc` 0 lỗi, `npm test` `16/16 pass`, `defaultSkills.json` hợp lệ, Swift module (`expo-module.config.json`, `ShotCoachVision.podspec`, 4 file `.swift`) nguyên vẹn; cần user chạy `npx wrangler deploy` cho `backend/worker.ts`, `backend/adminHtml.ts`, `backend/wrangler.toml`.

- [x] **`CP-5.2` — Gắn tag phiên bản mới trên `main` để xuất bản Unsigned `.ipa` (chỉ khi người dùng yêu cầu)**
  - **Nội dung:** Sau khi người dùng xác nhận xuất IPA, tạo tag phiên bản mới (vd `v1.4.0-shot-recipe`) đẩy lên `origin` để GitHub Actions đóng gói `.ipa` cài qua SideStore trên iPhone 14 Pro Max.
  - **Commit / Ghi chú:** Đã gắn tag & push `v1.4.0-shot-recipe` theo yêu cầu người dùng để kích hoạt workflow `Build Unsigned iOS IPA (SideStore)`.

---

### Phase 6 — Cloud Pose Library chuẩn (Cloudflare D1 + R2 + Admin Tab + App Sync)

- [x] **`CP-6.1` — Schema D1 (`backend/schema.sql`), bindings `wrangler.toml` & API CRUD/Phân quyền trên `worker.ts`**
  - **File:** `backend/schema.sql`, `backend/wrangler.toml`, `backend/worker.ts`.
  - **Commit / Ghi chú:** `bb540a8` — Tạo bảng `poses` trên D1 (`access_level`: `public`/`vip`/`hidden`, `is_active`, `sort_order`, `tags_json`, `steps_json`, vector JSON, R2 asset keys), route `GET /v1/poses`, `GET /v1/poses/assets/*`, `GET/POST/PUT/DELETE /v1/admin/poses*`, `POST /v1/admin/poses/upload`.

- [x] **`CP-6.2` — Tab `"Quản lý Pose & Phân quyền (D1 + R2)"` trong `/admin`**
  - **File:** `backend/adminHtml.ts`.
  - **Commit / Ghi chú:** `3fa28ab` — Thêm tab tách riêng trong `/admin` với CRUD đầy đủ, chọn quyền `public`/`vip`/`hidden`, bật/tắt `is_active`, thứ tự `sortOrder`, upload ảnh `demo`/`silhouette`/`sketch` lên R2, lọc theo tên/`#tag`/quyền/nhóm, và nút `✨ AI Tạo hướng dẫn & Tag` (`POST /v1/pose-guide`).

- [x] **`CP-6.3` — Đồng bộ Pose Cloud về App (cache offline)**
  - **File:** `src/services/remotePosesSync.ts`, `App.tsx`.
  - **Commit / Ghi chú:** `b1bf18b` — Gọi `GET /v1/poses` đồng thời khi đồng bộ Skills, cache cục bộ trong `AsyncStorage` để dùng offline, tự gộp vào `activePose` và `PosePickerModal`. `tsc` 0 lỗi, `npm test` `16/16 pass`.

- [x] **`CP-6.4` — Offline-first R2 image cache & Pose Pack JSON đầy đủ ảnh base64**
  - **File:** `src/services/remotePosesSync.ts`, `src/services/customPoseStore.ts`, `App.tsx`, `src/services/__tests__/scoringAndNormalize.test.ts`.
  - **Commit / Ghi chú:** `968aed9` — Tải/cache ảnh `demo`/`silhouette`/`sketch` từ R2 về `Documents/remote_poses/` (tự re-resolve UUID khi cài đè SideStore); chỉ tự sync Cloud Poses lần đầu khi cache trống (các lần sau đọc 100% offline, bấm "Đồng bộ" mới tải lại); bổ sung `serializePosePackWithAssets` & khôi phục ảnh base64 trong `importPosePack` để chia sẻ pose giữa các iPhone đầy đủ 100% cả ảnh lẫn `steps[]`, `#tags`, vector.
