# ShotCoach AI — Cloudflare Worker Proxy (`v4-profiles-kv`)

Proxy bảo mật giữa iPhone App và Cloud AI (Gemini API), đồng thời lưu **1 nguồn spec Skill & AI Photographer Profiles duy nhất** để đồng bộ trực tuyến mà không cần build lại `.ipa`.

## Các endpoint
- `GET /health` — kiểm tra trạng thái, model, phiên bản Skill và KV.
- `GET /v1/skills` — App gọi để đồng bộ danh sách AI Photographer Profiles & Rubric mới nhất.
- `POST /v1/coach` — Phân tích bố cục, vẽ tọa độ AR và chấm điểm Rubric 4 trục theo đúng trọng số Photographer đang chọn.
- `GET /admin` — **Trang quản trị Web UI** để chỉnh sửa Skill, thêm/sửa AI Photographer, xem/rollback phiên bản & xuất/nhập JSON.
- `GET / PUT /v1/admin/skills`, `POST /v1/admin/skills/rollback` — Admin API (yêu cầu header `Authorization: Bearer <ADMIN_TOKEN>`).

## Thiết lập lần đầu (hoặc nâng cấp từ bản cũ lên Cấp 2 — Cloudflare KV)

Trong thư mục `backend/`:

```bash
# 1. Tạo KV namespace lưu Skill & lịch sử phiên bản
npx wrangler kv namespace create SKILLS_KV
```

Copy `id` vừa trả về, mở file `backend/wrangler.toml`, bỏ dấu `#` và dán vào:

```toml
[[kv_namespaces]]
binding = "SKILLS_KV"
id = "DAN_ID_VAO_DAY"
```

```bash
# 2. Đặt mật khẩu cho trang quản trị /admin (tự nghĩ mật khẩu mạnh)
npx wrangler secret put ADMIN_TOKEN

# 3. Deploy Worker lên Cloudflare (GEMINI_API_KEY cũ được giữ nguyên!)
npx wrangler deploy
```

Sau khi deploy xong, mở trình duyệt vào:
`https://shotcoach-ai-proxy.<subdomain>.workers.dev/admin`
→ Nhập `ADMIN_TOKEN` → Chỉnh sửa Photographer Profiles, Trend Note, trọng số Rubric → Bấm **Lưu & Publish Live**.
Toàn bộ app iPhone sẽ tự nhận bộ Skill mới khi mở lại app (hoặc bấm **Đồng bộ** trong tab `Tôi` / modal chọn Nhiếp ảnh gia).
