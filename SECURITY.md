# 安全性政策（Security Policy）

感謝你協助讓「中原順起來 · 資管要贏 票投彥霖（YanlinGTA）」更安全。

## 支援版本

本專案只維護最新版本：`main` 分支與線上版 <https://yanlin-gta.com/>。舊的 commit、fork 與自行架設的副本不另外修補。

## 適用範圍

- 遊戲網頁與它載入的程式、資料、自託管資產（`dist/`，含 `vendor/`）
- 遊戲百科 `wiki/` 與網站根目錄檔案（`sitemap.xml`、`robots.txt`、`llms.txt`）
- 開發伺服器的 `/__dev/` API（`vite.config.js`，`npm run dev`）與 NPC 儀表板
- GitHub Actions 工作流程（`.github/workflows/`）、`Dockerfile` 與 `docker/`

不在範圍內：遊戲內電腦瀏覽器開啟的第三方網站本身、YouTube／Google 地圖等第三方服務、需要先取得受害者裝置或帳號控制權才能做到的情境，以及純粹的效能問題（請開一般 issue）。

## 如何回報漏洞

**請不要在公開的 issue、Pull Request、Discussions 或社群貼出漏洞細節。**

請使用 GitHub 的私下回報功能：

1. 到倉庫的 **Security** 分頁，按 **Report a vulnerability**，或直接開啟
   <https://github.com/howardtuan/YanlinGTA/security/advisories/new>
2. 內容只有你和維護者看得到。

回報時請盡量附上：

- 受影響的網址、檔案或功能
- 重現步驟（越精簡越好）與你觀察到的影響
- 你使用的瀏覽器、作業系統與版本
- 若有想法，也歡迎附上修補建議

## 處理方式

維護者是學生志工團隊，會盡快確認並回覆。確認是漏洞後，我們會修補並合併進 `main`，修補上線後再於 GitHub Security Advisory 公開說明；若你願意，我們會在公告中致謝。
