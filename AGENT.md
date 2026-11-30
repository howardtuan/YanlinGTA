# YanlinGTA 開發規範與協作原則 (AGENT.md)

本文件為「中原順起來 · 資管要贏 票投彥霖 (YanlinGTA)」專案的**唯一共同指導原則（Single Source of Truth）**，適用於所有人類開發者與 AI Agent。詳細系統規格（`docs/specs/`）與開發維運手冊（`docs/dev/`）見 [docs/README.md](docs/README.md)。

---

## 一、 核心開發原則與最佳實踐

本規範只守住關鍵底線，不限制實作創意與解題思路；在此框架下請自由採用最適合當下需求的工程最佳實踐：

1. **動工前按領域查閱規格（Context First）**
   - 修改前依 [docs/README.md](docs/README.md) 路由表閱讀對應的 `docs/specs/*.md`。涉及角色、對話、終端機或場景互動時，務必先讀 [easter-eggs-and-secrets.md](docs/specs/easter-eggs-and-secrets.md) 確認刻意設計與版權諧音紅線，嚴禁誤當 Bug 移除。
2. **尊重既有設計，有疑慮先討論（Respect Existing Design）**
   - 既有玩法、劇情對白、彩蛋、角色與系統機制皆為團隊共識，**嚴禁未經討論擅自移除或覆寫**；有疑慮須先與使用者討論，取得同意後方可修改。
3. **遊戲內容異動強制同步 `docs/specs/`（SSOT 鐵律）**
   - 凡新增、調整或修復任何遊戲機制、任務、NPC、建築互動、UI 功能或彩蛋密技，**必須在同一個 PR 內同步更新 `docs/specs/` 對應規格文件**，確保規格與程式碼對齊。
   - **`wiki/` 由使用者主導維護，Agent 不主動改寫文案**：`wiki/` 是面向玩家的趣味百科，非系統規格來源；除非使用者明確指示，Agent 開發遊戲功能時不更動 `wiki/` 內容。
4. **架構與工程底線**
   - **單向無環分層**：維持 `src/` 七大領域分層（`core` / `physics` / `graphics` / `world` / `entities` / `systems` / `ui`），不新增循環匯入或跨層反向依賴（由 `tests/arch/import-graph.test.js` 自動把關）。
   - **最小必要改動**：聚焦任務本身，不順手重構或異動與任務無關的檔案；程式碼格式統一由 Prettier 與 ESLint 把關（Push 前跑 `npm run ci`）。
   - **誠實回報**：不猜測測試或指令結果；若有環境限制導致無法驗證，請如實說明。
   - **個人暫時檔不上 Git**：個人任務清單、草稿、工作記憶檔等暫時性檔案不納入版本控制，由各開發者依習慣於本機自行管理。

---

## 二、 檔案與資產邊界

| 目錄 | 定位 | 說明 |
| :--- | :--- | :--- |
| `assets/`、`data/` | **遊戲執行期資產** | 遊戲實際運行會載入的貼圖、音效、音樂、資料檔（會打包進 `dist/`）。 |
| `docs/specs/`、`docs/dev/` | **單一事實來源與開發維運手冊** | `specs/` 為 6 份領域系統規格（隨遊戲變更強制同步）；`dev/` 為開發測試與部署手冊。絕不進入 `dist/`。 |
| `wiki/`（含 `wiki/media/`） | **玩家趣味百科** | 使用者維護的靜態網站與線上宣傳片，建置輸出至 `dist/wiki/`。 |
| `docs/references/` | **建模原材與圖資備份** | 建模參考素材、平面圖，僅供保存，不進入執行期。 |
| `docs/promo-archive/` | **宣傳母帶與社群素材歸檔** | 不進 `dist/`，Agent 日常勿讀。 |

---

## 三、 GitHub Flow 與上游 Remote 規則

本專案採用 **GitHub Flow**，上游主倉庫（`upstream`: `howardtuan/YanlinGTA`）設有硬性 Rulesets 把關：

### 1. 上游保護與分支白名單
- **開工前必先對齊遠端 `main`**：切出任何新分支或動工前，**必須先執行 `git fetch origin` 並確認本機 `main` 與 `origin/main` 完全同步**（`git merge --ff-only origin/main`），嚴禁在過舊的本機 `main` 上開工。
- **禁止直接 commit 或 push 到 `main`**：本機 `main` 僅用於單向 fast-forward 同步上游最新進度（`git fetch && git merge --ff-only`）。
- **分支命名白名單**：除受保護主幹 `main` 外，所有工作分支**必須**符合以下前綴（不符合者 `git push` 會直接被 GitHub 拒絕）：
  - `feat/*`：新功能或新遊戲內容
  - `fix/*`：Bug 修復
  - `hotfix/*`：線上緊急修復
  - `refactor/*`：無功能破壞的重構或效能最佳化
  - `docs/*`：文件與規範更新
  - `chore/*`：CI/CD、設定檔、工具腳本、相依套件與測試補強
- **短生命週期**：所有分支從最新 `main` 切出，合併後即刪除。

### 2. Push 前本機自驗 CI 與 Headless Smoke / 按需效能驗證
追求流程自動化並避免將失敗的 PR 留給使用者善後，**Push 前必須先在本機跑完 CI 並確認全綠**：

```bash
npm run ci
# 等同依序執行：format:check -> lint -> test -> build -> check:dist
```

- **雲端 CI 僅作功能守門**：`npm run ci` 維持純 Node 快速檢查；PR CI 的 `Verify` job（`ubuntu-24.04` + SwiftShader 軟體渲染）自動執行 `npm run test:smoke`（[tools/e2e/smoke.mjs](tools/e2e/smoke.mjs)，掛載於 `/YanlinGTA/`），驗證「過初始讀取條進主畫面 (`title`) → 點擊開始過進場讀取條進入遊玩 (`play`)」且 0 執行期錯誤，並將確定性資源指標寫入 `$GITHUB_STEP_SUMMARY`（雲端無硬體 GPU，軟體幀率不作為效能依據）。
- **效能測試採按需同機前後對照（不維護全專案效能資料庫）**：
  - 一般功能、地圖、物件、UI 或文件 PR **無須執行**效能 Benchmark，維持 PR 內文乾淨即可。
  - 僅在處理長期效能追蹤 Issue（如 `#469` 及其子 Issue）或明確涉及渲染／記憶體／載入優化時，於本機真 GPU（或遠端 `--cdp`）執行核心基準測試：
    ```bash
    # iPhone 模擬三段完整路線（430x932@3x，?device=mobile）；桌機改用 npm run bench:desktop -- --no-build
    npm run bench:iphone -- --no-build
    # 若需與基準 Commit／相依 PR 對照，重跑基準產出 JSON 後於同一台機器執行：
    npm run bench:iphone -- --no-build --compare=<baseline-report.json>
    ```
    > **沙盒權限提醒**：若 AI Agent 預設在受限沙盒內執行指令，執行 `npm run bench:iphone` / `bench:desktop` / `profile_scene` 時**必須申請宿主機執行權限（跳脫沙盒）**，才能存取本機 Chrome 與真實硬體 GPU（Mac Apple Metal / Linux Vulkan·EGL 獨顯或內顯），避免退回軟體渲染。基線一律從相依追蹤 Issue／PR 查找或直接切回基準 Commit 在同機重跑取得，並將對照數據與運行硬體附在該優化 PR 內文即可。

若改動涉及特定子系統的進階驗證（如 WASM 精度測試、E2E 劇本測試、室內平面圖產圖等），請依改動性質視需要補跑，完整指令清冊見 [docs/dev/developer-guide.md](docs/dev/developer-guide.md)。

### 3. PR 策略與全自動合併 (Auto-merge)
- **僅允許 Merge Commit**：上游鎖定 **Create a merge commit**（禁用 Squash / Rebase）。送出 PR 前請在分支內整理好乾淨、有意義的 Commit，避免把雜亂的 `wip` 歷史帶入 `main`。
- **CI 必過才可合併**：須通過 [ci.yml](.github/workflows/ci.yml) 全部 2 項平行檢查（`Verify` 含 Headless Chrome Smoke Test、`Docker Build Verification`）。
- **PR 內文須遵循模板**：建立 PR 時須依 [.github/pull_request_template.md](.github/pull_request_template.md) 填寫變更說明與驗證項目；上游已開放 Auto-merge（`Required approvals = 0`），具權限者建立 PR 後可立即設定自動合併，讓 CI 全綠後直接合併：

```bash
gh pr create --repo howardtuan/YanlinGTA --base main --head <owner>:<branch> --title "<type>(<scope>): <簡述>" --body-file <pr-body.md>
gh pr merge <PR編號或URL> --repo howardtuan/YanlinGTA --auto --merge
```

> 因為主幹鎖定 Merge Commit，CLI 務必加上 `--merge` 參數。

---

## 四、 專案命名規範

| 項目 | 規範 | 範例 |
| :--- | :--- | :--- |
| **Branch** | `<白名單前綴>/<topic>`（全小寫 kebab-case） | `feat/new-minigame`、`fix/save-fallback`、`docs/update-guide` |
| **Commit Message** | `<type>(<scope>): <繁體中文或英文簡述>`（Conventional Commits） | `feat(systems): 新增小遊戲計分機制`、`fix(save): handle corrupt data` |
| **PR Title** | `<type>(<scope>): <簡述>`（關聯單號置於句尾括號） | `fix(security): 修補 iframe 沙盒（#487）` |
| **Issue Title** | `[<領域>/<子領域>] <簡述>`；母單用 `[總追蹤 <領域>] <簡述>` | `[Perf/Render] ...`、`[總追蹤 Governance] ...` |
| **`src/` 模組檔名** | `PascalCase.js`（核心類別與業務模組） | `GameLoop.js`、`MissionSystem.js`、`VehPhysics.js` |
| **`tools/` 腳本檔名** | `snake_case`（開發與檢核腳本） | `check_wasm.mjs`、`build_map.py` |
| **`docs/` 文件與目錄** | 小寫 `kebab-case` | `developer-guide.md`、`missions-and-quests.md` |
| **`tests/` 測試檔名** | `<topic>.test.js` | `import-graph.test.js`、`data-consistency.test.js` |
| **程式碼識別字** | 英文（camelCase 變數/函式、PascalCase 類別、UPPER_SNAKE 常數） | `applySave()`、`MissionSystem`、`SERVICE_TAG` |
| **文案與註解語言** | 文件、UI 文案與遊戲設計／劇情註解用**繁體中文**；底層通用演算法可使用**英文** | — |

---

## 五、 文件導覽

- 📑 文件總索引：[docs/README.md](docs/README.md)
- 🧭 路由總表：[docs/README.md](docs/README.md)
- 🏛️ [architecture.md](docs/specs/architecture.md)・🌍 [world-and-entities.md](docs/specs/world-and-entities.md)・📜 [missions-and-quests.md](docs/specs/missions-and-quests.md)
- 🎮 [gameplay-and-ui.md](docs/specs/gameplay-and-ui.md)・🧑‍🤝‍🧑 [npcs-and-characters.md](docs/specs/npcs-and-characters.md)・🔒 [easter-eggs-and-secrets.md](docs/specs/easter-eggs-and-secrets.md)
- 💻 [developer-guide.md](docs/dev/developer-guide.md)・🚢 [deployment.md](docs/dev/deployment.md)
