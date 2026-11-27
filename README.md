# 照護科技展覽通

國內外 **輔具、長期照護、遠距醫療、智慧醫療** 展覽公告網站。資料每天自動更新，不需手動維護。

## 功能

| 需求 | 做法 |
| --- | --- |
| 只放展覽資訊（國內外） | `data/events.json` 收錄台灣及國外展覽，每筆含展期、地點、主辦、入場方式、官方網站與資料來源 |
| 自動更新 | GitHub Actions 每天台灣時間 08:17 執行 `scripts/update.py`：比對官網日期、建立下一屆、封存舊展、抓取新聞，有變動就自動 commit 並重新部署 |
| 篩選 | 領域（可複選）、國內／國外、狀態、月份、國家、關鍵字；篩選條件會記在瀏覽器 |
| 資訊完整正確 | 每筆都附官方網站與來源；未公布的展期標「日期待公布」，絕不猜測；每天比對官網，日期變動會顯示警示 |

### 查證等級

- **✓ 官方確認**：官方網站或主辦單位公告的日期與資料一致
- **多方來源一致，待官網確認**：多個展覽資料庫一致，但尚未在官網比對到
- **自動擷取自官網**：原本日期待公布，官網只出現一組未來展期，系統自動填入
- **⚠ 官網日期有變動**：官網出現不同日期，網頁會顯示偵測到的新日期
- **日期待主辦公布**：主辦單位尚未公布

## 部署到 GitHub Pages（約 5 分鐘）

1. 在 GitHub 建立新的 repository，把這個資料夾的所有檔案推上 `main` 分支。
2. 到 repository 的 **Settings → Pages**，Source 選 **GitHub Actions**。
3. 到 **Actions** 分頁，選「每日自動更新展覽資料並部署」，按 **Run workflow** 執行第一次。
4. 完成後網址是 `https://<你的帳號>.github.io/<repository 名稱>/`。之後每天自動更新。

## 本機預覽

```bash
python3 -m http.server 8000
```

然後開啟 http://localhost:8000 。

## 手動執行更新與測試

```bash
python3 scripts/update.py
```

```bash
python3 -m unittest discover -s tests
```

## 新增展覽

在 `data/events.json` 的 `events` 陣列加入一筆，欄位說明：

- `categories`：`at`（輔具）、`ltc`（長照）、`telehealth`（遠距醫療）、`smart`（智慧醫療）
- `region`：`domestic`（國內）或 `international`（國外）
- `start`／`end`：`YYYY-MM-DD`；未公布填 `null`
- `verification`：`official`、`tbc`、`tba`
- `series`：同一展覽各屆共用的代號，用來在結束後自動建立下一屆

## 檔案結構

```
index.html / style.css / app.js   網站前端（純靜態，無需建置）
data/events.json                  展覽資料（由程式自動維護）
data/news.json                    相關新聞（每日自動抓取）
data/archive.json                 結束超過 120 天的展覽
data/update-log.json              最近一次自動更新的變動紀錄
scripts/update.py                 自動更新程式（僅用 Python 標準函式庫）
tests/test_update.py              日期擷取與更新邏輯的測試
.github/workflows/update.yml      每日排程與部署
```
