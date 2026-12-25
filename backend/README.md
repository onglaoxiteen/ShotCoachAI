# ShotCoach AI — Backend Proxy (Cloudflare Workers)

Máy chủ proxy nhỏ giữ bí mật `GEMINI_API_KEY` (không nhúng API key vào file `.ipa` trên iPhone).

## Cách triển khai miễn phí trên Windows (2 phút)

1. Tạo tài khoản Cloudflare miễn phí và lấy `GEMINI_API_KEY` tại Google AI Studio.
2. Mở Terminal (PowerShell) tại thư mục `backend/`:
   ```bash
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler deploy
   ```
3. Copy đường dẫn HTTPS vừa nhận (dạng `https://shotcoach-ai-proxy.<ten>.workers.dev`).
4. Mở app **ShotCoach AI** trên iPhone → biểu tượng **Cài đặt** → dán URL đó vào ô **URL Máy chủ Proxy AI** → nhấn **Lưu cài đặt**.

## Đổi mô hình AI bất kỳ lúc nào
Chỉnh biến `AI_MODEL` trong `wrangler.toml` (mặc định `gemini-3.5-flash-lite`, có thể đổi sang `gemini-4-hydrogen` cho phản hồi sâu hơn) rồi chạy lại `npx wrangler deploy`.

## Kiểm tra nhanh
Mở `https://<url-cua-ban>/health` trên trình duyệt → trả về `{"ok":true,...}` là xong.
