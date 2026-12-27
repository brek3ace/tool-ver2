# Ctrl+S Source ZIP Uploader

Gồm 2 phần:
- `extension/` — Chrome/Edge Extension (Manifest V3) bắt `Ctrl + S`, đóng gói HTML + CSS + JS + ảnh thành file `.zip`, lưu về thư mục Downloads và upload lên API.
- `server/` — Node.js Express server nhận file `.zip` ở môi trường dev và lưu vào `server/uploads/`.

## 1. Chạy Node.js dev server

```bash
cd server
npm install
npm start
```

Server chạy tại `http://localhost:3000`:
- `POST http://localhost:3000/upload` — nhận `multipart/form-data` với field `file` (file `.zip`) + metadata (`url`, `title`, `capturedAt`, `assetCount`, `failedCount`).
- `GET  http://localhost:3000/files` — liệt kê các file đã nhận.
- `GET  http://localhost:3000/health` — kiểm tra server.

File sẽ được lưu trong `server/uploads/` kèm file `.meta.json`.

## 2. Cài Extension (Load unpacked)

1. Mở `chrome://extensions` (hoặc `edge://extensions`).
2. Bật **Developer mode**.
3. Chọn **Load unpacked** → trỏ vào thư mục `ext-testing/extension`.
4. Reload (`F5`) các tab web đang mở sẵn.
5. Nhấn **`Ctrl + S`** (hoặc bấm icon extension → **Capture ngay**).

## 3. Đổi sang API production

Bấm vào icon extension → sửa ô **API Upload URL** → bấm **Lưu cấu hình**.
Hoặc sửa mặc định trong `extension/config.js`.
