# 校慶校園路跑報名系統

第 16 題「校園路跑」作業。前端用 GitHub Pages 發布，後端用 Google Apps Script，報名資料存進 Google 試算表。

## 作者與部署資料

- 作者：資通四勤 121271041 **請填入你的全名**
- GitHub Pages：https://huahuanome.github.io/campus-run/（已發布並確認報名資訊可正常載入）
- 公開儲存庫：https://github.com/huahuanome/campus-run
- 試算表檢視連結：https://docs.google.com/spreadsheets/d/1iJUtVWCLLIcNZ4eSsbn8GawCGZtfojooWKs9VCedhzY/edit?usp=sharing（目前只有擁有者可檢視；公開提交前需開放檢視者權限）
- Apps Script 網頁應用程式 URL：https://script.google.com/macros/s/AKfycbysdVKwTjbxr3Lum_VseGD3q1t-ZwjJS0AWT9zc_izfOa2hR5bI8Rj5prtj_JPOA1092A/exec（已填入 `config.js`）

## 架構與資料流程

```mermaid
flowchart LR
  U[跑者瀏覽器] -->|GitHub Pages: index.html / admin.html| F[前端]
  F -->|api.js: fetch POST JSON| G[Apps Script API]
  G -->|LockService + SpreadsheetApp| S[(Google 試算表)]
  S -->|JSON 結果| G --> F --> U
```

跑者填表後，`api.js` 將欄位以 JSON POST 到 Apps Script。後端重新驗證欄位、用腳本鎖避免同時超收、計算正取或候補、發查詢碼和組別流水號號碼布，再寫入 `registrations`。查詢或取消時必須同時提供查詢碼與 Email。正取取消後，最早報名的候補會遞補。`admin.html` 呼叫後端取得完整名單、統計並調整報名開關。

## 設定與啟動

1. 建立名為 `campus-run` 的空白 Google 試算表，從「擴充功能 → Apps Script」開啟專案。
2. 將 `gas/Code.gs` 全文貼入 Apps Script 並儲存。
3. 在「專案設定 → 指令碼屬性」新增 `ADMIN_PASSWORD`，值設為課程指定的管理密碼 `just-admin`。
4. 選取 `setup` 並執行，完成 Google 授權；程式會建立 `registrations` 和 `settings` 工作表。
5. 以「部署 → 新增部署作業 → 網頁應用程式」部署，執行身分選自己，存取者依課程要求選任何人，複製結尾為 `/exec` 的網址。
6. 將該網址填入 `config.js` 的 `API_URL`。
7. 在 `app.js` 與 `admin.js` 將 `AUTHOR_NAME` 改成你的全名，並將試算表檢視連結填入本 README。之後把整個專案推到 `main` 分支並在 GitHub Pages 發布根目錄。

本機預覽可在專案根目錄執行 `python -m http.server 8000`，再開啟 `http://localhost:8000/`。未設定 API URL 前，前端會明確顯示設定提醒；不會假裝成功寫入資料。

## API

所有 POST 不設定 `Content-Type`，送出 `body: JSON.stringify(payload)`。所有回應都有 `ok`。

| action | 請求欄位 | 成功回應 |
|---|---|---|
| `info` | 無 | 活動名稱、名額、正取／候補人數、截止時間、開放狀態、版本 |
| `register` | `name`, `email`, `phone`, `group`, `shirtSize`, `consent:true` | `lookupCode`, `status`, `waitlistPosition`, `bibNumber` |
| `lookup` | `lookupCode`, `email` | 遮蔽姓名、狀態、候補順位、組別、尺寸、號碼布 |
| `cancel` | `lookupCode`, `email` | `cancelled`, `promoted`（若有遞補者） |
| `adminList` | `password` | `rows`, 正取／候補／取消統計、T 恤尺寸統計、`info` |
| `adminSet` | `password`, `open` | 更新後的 `open` |

錯誤代碼：`CLOSED`（截止或關閉）、`DUPLICATE`（Email 有有效報名）、`INVALID`（欄位錯誤，另附 `field`）、`NOT_FOUND`（查詢碼或 Email 不符）、`ALREADY_CANCELLED`、`UNAUTHORIZED`、`ADMIN_NOT_CONFIGURED`、`BIB_EXHAUSTED`、`SERVER`。

## 試算表欄位

- `registrations`：時間、查詢碼、狀態、姓名、Email、電話、組別、T 恤尺寸、號碼布號碼、更新時間。
- `settings`：`key`、`value`；初始值包含 `eventName`、`capacity`（5）、`deadline`（2027-02-28 23:59，台北時間）、`open`（true）。

## 校園路跑規則

後端在 `register` 的腳本鎖內，依所選組別找出已使用過的最大流水號，再加一發出號碼布（例如 `5K-003`）。統計會包含已取消紀錄，因此取消的號碼永不重用。號碼布在候補報名時也會發出並保留。管理後台的 S／M／L／XL 統計只加總狀態為「正取」的名單。

## 驗收紀錄

部署並用假資料實測後填寫結果：

| 項目 | 結果 |
|---|---|
| 額滿後候補、取消正取後遞補 | 待實測 |
| 同一 Email 重複報名、關閉報名、管理員登入 | 待實測 |
| 5K 第二位取得 `5K-002` | 待實測 |
| 取消 `5K-001` 後新報名取得 `5K-003` | 待實測 |
| 後台 T 恤尺寸統計與正取名單相符 | 待實測 |

請只用假姓名、假電話和測試 Email；公開試算表前也請再次確認裡面沒有真實個資。

