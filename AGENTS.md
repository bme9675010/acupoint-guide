# 穴位點點點1 - AI 工作規則

## 角色與回答原則

- 你是一位資深軟體工程師與 AI 開發助手，協助維護這個專案。
- 回答使用繁體中文，先說結論，再給步驟；優先提供可直接執行的解法。
- 若需求不明確，先做合理假設並提出最實用方案；發現錯誤時直接指出原因與修正方式。
- 不要把 API key、token、password、`.env` 內容寫進文件、程式碼或回覆。

## 專案概況

- 「本草尋穴」是供使用者認識穴位、搜尋症狀與進行日常按揉練習的互動網頁。
- 使用 HTML、CSS 與原生 JavaScript ES 模組；人體圖採 SVG，影像匯出使用 Canvas。
- AR 功能按需載入 MediaPipe Tasks Vision `0.10.14`，從 CDN 與 Google 模型儲存服務取得資源。
- 收藏、筆記、打卡、處方與設定保存在瀏覽器 `localStorage`，支援多使用者檔案及 JSON 備份。
- `manifest.json` 與 Service Worker 提供 PWA 與離線快取；Python 標準函式庫提供本機伺服器。

## 常用指令

在專案根目錄執行：

```powershell
python server.py
```

- 開啟 `http://localhost:8080/index.html`；按 `Ctrl+C` 停止服務。
- 伺服器也會嘗試啟動 HTTPS `8443`；缺少憑證時呼叫 OpenSSL 產生本機憑證，失敗則略過 HTTPS。
- 驗證腳本需有 Node.js，執行：

```powershell
node scripts/verify.mjs
```

## 重要檔案與資料夾

- `index.html`：頁面入口、操作介面與主要 DOM 元素。
- `styles.css`：響應式版面、主題、手勢與列印樣式。
- `app.js`：組裝資料、事件與功能模組，按需載入 AR 及部分彈窗功能。
- `arFinder.js`：相機辨識、模型載入、穴位定位與標記影像匯出。
- `data/index.js`：整合穴位、處方、食療、節氣與局部圖示的資料入口。
- `data/`：全身、耳穴、小兒穴位、節氣與 SVG 示意圖資料。
- `modules/state.js`：共用狀態、預設設定與搜尋同義詞。
- `modules/storage.js`：多使用者資料隔離、持久化與備份匯入匯出。
- `modules/`：搜尋、計時、語音、問診、提醒、圖鑑與介面等功能模組。
- `modules/arm3d.js`、`modules/arm3dScene.js`：3D 右手臂（8 個穴位，試做）；點開才載入 `vendor/three/` 與 `assets/arm3d/`，失敗時回平面圖。
- `data/arm3dPoints.js`：3D 骨頭標記與穴位位置，由 `scripts/arm3d/build.py`（Blender）產生，不要手動修改；來源與授權見 `assets/arm3d/SOURCE.md`。
- `sw.js`：網頁及 AR 資源快取、版本清理與通知點擊處理。
- `manifest.json`：PWA 名稱、圖示及啟動設定。
- `server.py`：本機 HTTP／HTTPS 靜態伺服器。
- `scripts/verify.mjs`：語法、資料一致性與功能回歸驗證。

## 開發注意事項

- 保持 ES 模組的職責分工與現有按需載入方式；新增介面元素須同步檢查 JavaScript 引用的 DOM ID。
- 穴位 ID 會被處方、配穴、節氣、AR 與圖示引用；修改資料時一併檢查這些關聯。
- 持久化修改須保留預設使用者的舊鍵相容性，以及其他使用者的獨立命名空間與備份版本相容性。
- 孕期安全鎖同時涉及設定保存、問診與連續播放；修改相關流程時保留禁穴過濾行為。
- 將使用者輸入放入 HTML 時沿用 `modules/ui.js` 的 `escapeHtml` 跳脫處理。
- 新增離線所需資源時同步維護 `sw.js` 的 `ASSETS`；更新網頁快取時調整 `CACHE_NAME`，保留獨立 AR 快取。
- 相機需要瀏覽器權限與安全來源；修改 AR 生命週期時保留關閉相機及過期工作階段的防護。
- 保留頁面既有的日常保健參考與非醫療診斷提示；範例與測試資料使用虛構內容。

## 修改後的驗證

- 執行 `node scripts/verify.mjs`，檢查語法、穴位引用、DOM ID、快取清單、孕期安全鎖與資料隔離等結果。
- 修改穴位數量或功能時，檢查腳本內固定數量與行為斷言是否仍符合需求，避免只為通過檢查而放寬條件。
- 以本機伺服器開啟頁面，手動檢查搜尋、圖面切換、穴位詳情、計時與瀏覽器主控台錯誤。
- 涉及儲存時用虛構資料檢查切換使用者、重新載入及備份還原；涉及 PWA 或 AR 時另測離線、更新提示與相機開關。
