# 系統架構與引擎底層規格 (`architecture.md`)

本文件為 YanlinGTA 引擎核心、分層邊界、啟動自癒、渲染與記憶體生命週期、雙 WASM 運算及持久化系統的**單一事實來源（SSOT）**。凡修改 `src/core/`、`src/physics/`、`src/graphics/` 或 `src/systems/SaveSystem.js`，動工前須查閱本規格並於同一 PR 同步維護。

---

## 一、 核心設計哲學

1. **單向無環依賴（DAG）**：全專案劃分為 7 大領域分層，底層模組（核心、物理、圖形）嚴禁反向匯入上層業務或 UI 模組，由 `tests/arch/import-graph.test.js` 於 CI 強制把關。
2. **時脈與渲染解耦**：物理推進固定為離散時間步長（`1 / 60` 秒），與瀏覽器可變刷新率（`requestAnimationFrame` 60Hz～240Hz）解耦，確保跨裝置操控手感與碰撞一致。
3. **雙軌高效能 WASM**：剛體物理（Rapier 3D）與程序化噪聲／法線貼圖（Rust Kernels）皆採用 WebAssembly 加速，並具備零誤差或輕量級純 JavaScript Fallback。
4. **行動端記憶體防護與啟動自癒**：針對 iOS Safari / `WKWebView` 嚴格的 `<canvas>` 記憶體配額，實施依硬體分檔縮放、兩階段上傳即釋放；啟動分階計時與 `?diag=` 開發者診斷（玩家端自動安全模式已於 #455 移除）。
5. **集中式版本化持久化**：遊戲進度經 `SaveSystem` 統一校驗與序列化，獨立子系統（資管學堂、啟動診斷、手機相簿）分區隔離儲存。

---

## 二、 7 大領域分層與職責定義 (7-Layer Architecture)

```mermaid
flowchart TD
    subgraph Layer7["第 7 層：UI 與人機互動 (src/ui/)"]
        HUD["HUD 儀表板・對話框・轉場 (HUD, Prompts)"]
        Phone["i-Piyan 智慧手機・拍照觀景窗 (phone/*, PhotoMode)"]
        PC["電腦桌面・終端機・一鍵通關介面 (PC, AutoSolveUI)"]
        Wardrobe["衣櫃換裝・24 號球衣殼層 (Wardrobe, Jersey)"]
    end

    subgraph Layer6["第 6 層：遊戲業務系統 (src/systems/)"]
        Mission["競選主線與 5 大支線 (MissionSystem, quests/*)"]
        Save["存讀檔與相簿持久化 (SaveSystem, PhotoStore)"]
        Audio["音效與情境配樂 (AudioSystem)"]
        Economy["靈感股市・校園新聞・衣櫃資料 (StockMarket, News, Outfits)"]
        Nav["A* 路網尋路與動態追蹤 (Navigation)"]
        MiniGames["打工・偵探・一鍵通關・277 麻將 (minigames/*, mahjong/*)"]
    end

    subgraph Layer5["第 5 層：實體與角色控制器 (src/entities/)"]
        Player["玩家控制器・骨骼網格・IK (Player, Character, BodyMesh, Walker)"]
        Vehicles["汽機車・多車型速克達・無人機 (Vehicles, ScooterVariants, Drone)"]
        Traffic["校園車流・路人・台鐵火車 (Traffic, NPC, Trains)"]
        StoryNPCs["專屬劇情 NPC 與勞大 (Pilot, npcs/*)"]
    end

    subgraph Layer4["第 4 層：世界生成與建築場景 (src/world/)"]
        Map["地圖分塊組裝・CPU 地面挖洞 (MapBuilder, GroundCut)"]
        Kit["室內合批建模工具・互動註冊 (Kit, Interiors)"]
        Zones["校園分區與專屬建築 (zones/*, buildings/*)"]
        Env["鐵道平交道・街道剛體道具・節慶 (Railway, WorldProps, Season, Festive)"]
    end

    subgraph Layer3["第 3 層：渲染與圖形視覺 (src/graphics/)"]
        GpuMem["畫布與靜態幾何生命週期 (GpuMemLifecycle)"]
        SkyPost["日夜天空・後製・排序・準心光暈 (SkySystem, PostFX, RenderSort, AimGlow)"]
        Tex["程序化貼圖生成器與全息圖騰 (Textures, HoloRing)"]
        WasmKernels["Rust WASM 噪聲/法線核心 (wasm/kernels.js)"]
    end

    subgraph Layer2["第 2 層：物理與碰撞檢測 (src/physics/)"]
        RapierWasm["Rapier 3D 物理世界封裝 (Physics)"]
        VehPhys["機車傾角與四輪懸吊動力學 (VehPhysics)"]
        Coll["2D 多邊形射線與高程碰撞 (Collision)"]
    end

    subgraph Layer1["第 1 層：引擎核心與時鐘循環 (src/core/)"]
        Game["頂層裝配中樞 (Game.js)"]
        Loop["固定步長與動態調頻調度器 (GameLoop.js)"]
        Diag["硬體分檔・啟動診斷・效能浮層 (PerfProfile, BootDiag, PerfHud)"]
        InputMenu["輸入映射・觸控轉譯・選單・載具生成 (Input, Controls, KeyHints, MenuManager, VehicleSpawner, ParkedScooters)"]
    end

    Layer1 --> Layer2
    Layer1 --> Layer3
    Layer2 --> Layer4
    Layer3 --> Layer4
    Layer4 --> Layer5
    Layer5 --> Layer6
    Layer6 --> Layer7
```

| 分層 | 路徑 | 核心職責 | 關鍵模組 |
| :--- | :--- | :--- | :--- |
| **1. 引擎核心層** | `src/core/` | 啟動診斷與硬體分檔、RAF 迴圈與固定步長調度、選單管理、輸入與按鍵轉譯、全圖載具生成。 | `Game.js`, `GameLoop.js`, `PerfProfile.js`, `BootDiag.js`, `PerfHud.js`, `MenuManager.js`, `Input.js`, `KeyHints.js`, `VehicleSpawner.js`, `ParkedScooters.js` |
| **2. 物理碰撞層** | `src/physics/` | Rapier 3D WASM 封裝、汽機車懸吊與傾角物理、2D 多邊形／線段牆體與高程碰撞檢測。 | `Physics.js`, `VehPhysics.js`, `Collision.js` |
| **3. 視覺圖形層** | `src/graphics/` | 畫布貼圖與頂點記憶體釋放、日夜天空、後製管線、材質排序、程序化貼圖（Rust WASM 雙軌）。 | `GpuMemLifecycle.js`, `SkySystem.js`, `PostFX.js`, `RenderSort.js`, `Textures.js`, `AimGlow.js`, `HoloRing.js`, `wasm/kernels.js` |
| **4. 世界生成層** | `src/world/` | OSM 地圖 240m 分塊、CPU 地面挖洞、分區（Zone A～H）、可進入校舍與街屋、平交道、節慶佈置。 | `MapBuilder.js`, `GroundCut.js`, `Kit.js`, `Interiors.js`, `Terrain.js`, `Railway.js`, `WorldProps.js`, `Season.js`, `Festive.js`, `Locate.js`, `zones/*`, `buildings/*` |
| **5. 遊戲實體層** | `src/entities/` | 第一／第三人稱玩家控制器、連續蒙皮角色網格與手臂 IK、汽機車與無人機、車流路人、火車與劇情 NPC。 | `Player.js`, `FirstPerson.js`, `Walker.js`, `Character.js`, `BodyMesh.js`, `Armik.js`, `Vehicles.js`, `ScooterVariants.js`, `Drone.js`, `Traffic.js`, `Trains.js`, `Pilot.js`, `npcs/*` |
| **6. 業務系統層** | `src/systems/` | 主線與 5 大支線狀態機、存讀檔與相簿儲存、A* 導航、股市與新聞、打工競賽、SQL 偵探與一鍵通關、277 麻將。 | `MissionSystem.js`, `SaveSystem.js`, `PhotoStore.js`, `AudioSystem.js`, `Navigation.js`, `StockMarket.js`, `News.js`, `AutoSolve.js`, `LaodaInsult.js`, `Outfits.js`, `quests/*`, `minigames/*`, `mahjong/*` |
| **7. 介面互動層** | `src/ui/` | HUD 與小地圖、智慧手機全 App 與 Gemini Nano 對話、後鏡頭拍照模式、電腦桌面、衣櫃與球衣殼層。 | `HUD.js`, `Prompts.js`, `PC.js`, `AutoSolveUI.js`, `PhotoMode.js`, `Wardrobe.js`, `Jersey.js`, `phone/*` |

---

## 三、 依賴原則與拓撲約束 (Dependency Rules)

- **單向調用與同層協作**：高層模組可匯入低層工具，同層模組可橫向引用；頂層裝配統一由 `src/core/Game.js` 實例化並透過建構子或方法參數注入，子模組禁止反向匯入 `Game.js` 單例。
- **明確禁止的反模式**：
  - ❌ `src/physics/` 與 `src/graphics/` 嚴禁匯入 `src/world/`、`src/entities/`、`src/systems/` 或 `src/ui/`。
  - ❌ `src/world/` 嚴禁匯入動態實體控制器（如 `Player.js`）；場景互動一律透過 `interiors.actions` 與 `interiors.updaters` 註冊介面解耦。
  - ❌ 除測試與效能鉤子（`window.game`、`window.__bench` 等）外，業務模組不得在 `window` 掛載隱性可變全域狀態。

---

## 四、 裝置判定、畫質與啟動診斷 (`PerfProfile.js`、`GraphicsConfig.js` & `BootDiag.js`)

### 1. 裝置二分 (`src/core/PerfProfile.js`)
全專案只判定一次裝置類型：觸控優先（`matchMedia('(pointer: coarse)')` / `maxTouchPoints`）為 `mobile`，其餘為 `desktop`（`detectDevice()`，可用 `?device=mobile|desktop` 覆寫，`?texscale=` 另可覆寫貼圖縮放）。不讀取 WebGL `UNMASKED_RENDERER_WEBGL`、不猜 GPU 型號。裝置決定**首次開機預設檔位**（舊存檔的 `'auto'` 或非法值也退回這裡）、設定選單框起來的**建議檔位區間**（`recommended`）、低 FPS 提示的門檻，以及**須重啟遊戲類的基礎資產預算**：

| 裝置 (`device`) | `defaultQuality` | `recommended`（建議區間） | `targetFps` | `texScale` | 圖集上限 (`atlasMaxW × H`) | `anisotropy` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `mobile` | `low` | `xlow` / `low`（手機建議） | `30` | `0.5` | `768 × 1536`（圖集縮放 `0.375`） | `2` |
| `desktop` | `medium` | `xlow` / `low` / `medium` / `high`（電腦建議） | `60` | `1.0` | `2048 × 4096` | `4` |

`ultra`（極致）不在任何裝置的建議區間內，只供玩家手動選用。

> **單一畫質職責邊界**：`PerfProfile` 僅管轄裝置類型、首次預設、貼圖縮放、圖集尺寸、異向過濾與診斷旗標；所有視覺／顯示設定統一由 `src/core/GraphicsConfig.js` 單一持有（見下節）。

### 1-1. 顯示與畫質設定單一規格 (`src/core/GraphicsConfig.js`)
五個畫質檔位 `xlow`（超低）< `low`（低）< `medium`（中）< `high`（高）< `ultra`（極致）只是**原子顯示設定的宣告式預設表**（`PRESETS`），每項設定逐階**不退步**（單元測試把關，#460 修正 #458 `low` 比 `medium` 清楚的倒掛）；遊戲執行期一律讀取解析後的 `game.gfx`。

| 設定鍵 | 生效 | 可選值與語意 | `xlow` / `low` / `medium` / `high` / `ultra` |
| :--- | :--- | :--- | :--- |
| `dprCap` | 即時 | 渲染像素比上限 | `0.75` / `1.0` / `1.15` / `1.4` / `1.6` |
| `dprMin` | 即時 | 動態解析度可降到的下限 | `0.6` / `0.8` / `1.0` / `1.15` / `1.4` |
| `dynRes` | 即時 | 動態解析度：遊玩中依幀時間在 `dprMin`～`dprCap` 間調整像素比；玩家手動拉清晰度倍率或 `?dpr=` 時關閉 | `on` / `on` / `off` / `off` / `off` |
| `shadows` | 即時 | `off`｜`low`（1024、PCF、微小物件不投影）｜`medium`（2048、PCFSoft）｜`high`（4096、PCFSoft、全部投影） | `off` / `off` / `low` / `medium` / `high` |
| `shadowRate` | 即時 | 太陽陰影貼圖更新頻率：`1` 每幀、`2` 隔幀 | `2` / `2` / `2` / `2` / `1` |
| `envLight` | 即時 | `hemi`（只用半球光 ×1.6，不建 PMREM 天空環境貼圖、不跑執行期 `bakeEnv()`）｜`pmrem`（天空 IBL＋`lambertSky` 漫射補償） | `hemi` / `hemi` / `pmrem` / `pmrem` / `pmrem` |
| `postFx` | 即時 | `off`｜`bloom-quarter`（1/4 Bloom＋調色）｜`bloom-half-msaa`（4× MSAA＋1/2 Bloom） | `off` / `off` / `off` / `bloom-quarter` / `bloom-half-msaa` |
| `nightLamps` | 即時 | 夜間跟隨最近路燈的 `PointLight` 數（0–8）。調低只把多的燈熄掉不重編 Shader，超過現有燈池才新增 | `0` / `0` / `2` / `4` / `8` |
| `viewScale` | 即時 | 人車、停放車、植栽繪製距離倍率 | `0.35` / `0.5` / `0.75` / `0.9` / `1.0` |
| `fogScale` | 即時 | 霧濃度倍率 | `2.2` / `1.5` / `1.15` / `1.05` / `1.0` |
| `far` | 即時 | 相機遠平面（m） | `500` / `800` / `1400` / `2000` / `2600` |
| `interiorCullDist` | 即時 | 室內家具剔除距離（m） | `30` / `45` / `70` / `100` / `150` |
| `materialMode` | 須重啟遊戲 | `lambert`（外牆地面 Lambert、不產生法線／粗糙度貼圖）｜`standard` | `lambert` / `lambert` / `standard` / `standard` / `standard` |
| `antialias` | 須重啟遊戲 | WebGL 原生 MSAA | `false` / `false` / `false` / `true` / `true` |
| `atlasScale` | 須重啟遊戲 | 街屋招牌／店面圖集存放比例（`0.5`｜`0.75`｜`1`，`?atlas=`；選單「🪧 招牌貼圖」）。再受裝置 `atlasMaxW` 上限限制（手機 `0.375`）。桌機 `1` 時 15 排街屋圖集約 1,405 MB，`0.75` 約 791 MB，1080p 近距離看不出差別（#471） | `0.75` / `0.75` / `0.75` / `1` / `1` |
| `crowdTier` | 須重啟遊戲 | 人車與世界密度檔（查 `CROWD_SPEC`） | `xlow` / `low` / `medium` / `high` / `ultra` |
| `fill` | 須重啟遊戲 | 補建街區（`tools/block_survey.json` 依街景／衛星補上的示意建物與地面） | 全部 `true` |

- **`CROWD_SPEC[crowdTier]`**：宣告每一檔的天際線建物數（`skyline` 40 / 70 / 180…）、車流數（`traffic` 8 / 14 / 26…）、路人數（`peds` 10 / 18 / 32…）、過年裝飾上限（`festive`）、聖誕布丁人數（`pudding`）、停放車繪製距離（`parkedDist` 115 / 115 / 260…，機車逐台依相機距離判斷）、停放機車換遠距簡化模型的距離（`parkedLod` 35 / 40 / 50 / 不換 / 不換，#471）、`MapBuilder` 世界密度（`world`：`low` / `low` / `medium` / `high` / `high`）與 `lean`（較輕的補建街區、不建遠景補建 LOD、鐵道／火車／路燈較少投影）。數值逐檔不減少。
- **引擎直讀 `game.gfx`（#462）**：所有渲染與建置模組只讀解析後的原子值，沒有任何轉譯層。`PostFX.setQuality(gfx.postFx)`、`SkySystem.setShadowQuality(gfx.shadows)`（`off` / `low` 1024、`medium` 2048、`high` 4096）、`SkySystem.setEnvMode(gfx.envLight)`；太陽陰影 `gfx.shadowRate === 2` 隔幀更新（`shadowMap.autoUpdate` 由 `applyDisplay()` 即時切換）；植栽視距 `700 × gfx.viewScale`、室內家具剔除 `gfx.interiorCullDist`（`Kit.cullFurniture`）；`Game.init` 以 `game.crowdSpec = CROWD_SPEC[gfx.crowdTier]` 決定天際線、車流、路人、過年裝飾、布丁人數、停放機車視距、`MapBuilder` 密度與 `lean` 輕量分支，補建街區過濾讀 `gfx.fill`；`GpuMemLifecycle` 的畫布貼圖異向過濾讀 `PerfProfile.anisotropy`；277 麻將牌桌像素比以 `game.gameLoop.pixelRatio()` 為基準最多細 1.5 倍。
- **解析優先序**（`resolveGraphics`）：`畫質檔位預設 < 玩家自訂細項（settings.gfx）< URL 旗標`（沒有 safeMode 鉗制：玩家選的細部設定一定生效）。
- **URL 實驗參數**：`?dpr=`、`?shadows=`（`off|low|medium|high`，`0/1`）、`?shadowrate=1|2`、`?ibl=`（`hemi|pmrem`，`0/1`）、`?postfx=`（`off|quarter|half`）、`?lamps=`、`?mat=`（`lambert|standard`）、`?fill=0|1`、`?dynres=0|1`，另有 `?aa=`、`?view=`、`?fog=`。
- **執行期熱切換**：`game.applyDisplaySettings(patch, { save })` 合併玩家細項（值為 `null` 表示回到檔位預設）、重新解析並由 `GameLoop.applyDisplay(prev)` 同步更新 `renderer`、`SkySystem`（`setShadowQuality(gfx.shadows)` / `setEnvMode(gfx.envLight)`）、`PostFX`（`setQuality(gfx.postFx)`）、`MapBuilder`（`world.setLampLights`）；回傳仍待重啟遊戲才套用的設定鍵（`reloadPending`，含 `fill`）。`save: false` 供自動化掃描使用，不寫入玩家存檔。`game.setQuality(q)` 切換檔位預設（保留玩家細項）。
- **持久化**：玩家細項只存與檔位預設不同的鍵於 `cycu-shun-settings-v2` 的 `gfx` 欄位；舊存檔沒有 `gfx` 即等同純檔位預設，舊的獨立 `fill` 欄位在載入時丟棄。設定選單點選任一畫質檔位會清除 `gfx`（一鍵還原）。
- **設定記憶（#473）**：沒有「自動」畫質。`settings.quality` 記住玩家上次手動選的檔位（`xlow`～`ultra`），未設定時用裝置的 `defaultQuality`；`loadSettings()` 遇到舊版 `'auto'` 或任何非法值會刪掉 `quality`（即退回裝置預設），並清除遺留的 `autoQ`。新玩家的預設設定不寫入檔位。
- **設定選單**：「🖼 畫質」為 超低／低／中／高／極致 五顆按鈕，依解析後的有效檔位高亮；當前裝置的建議區間以單一色框包住並標「手機建議」（`[超低][低]`）或「電腦建議」（`[超低][低][中][高]`），極致在框外。`#qNote` 只在必要時出現（「目前：X畫質（自訂）」或「材質、抗鋸齒…須重啟遊戲後完全套用」）。下方可展開「⚙ 細部顯示設定」：清晰度倍率、視距、自動調整清晰度、太陽陰影、陰影更新（每幀／隔幀）、環境光反射、後製光暈、夜間路燈光源、材質／抗鋸齒／人車密度／補建街區（標示「（須重啟遊戲）」，全部走 `[data-gfx]` 與 `gfxSet()` 同一條管線）與「還原成畫質檔位預設」。說明文字改為點擊式 `ⓘ`（`.info-i` → 下一列 `.info-pop`，同時只展開一則，觸控可用）：細部設定頂部的總覽說明即時套用與須重啟遊戲的差異（含跨檔位切換時材質／抗鋸齒／人車密度須重啟），每個項目各有一句白話說明（含動態解析度的 `low 0.8x` / `xlow 0.6x` 下限與停用條件）。

### 2. 啟動檢查點與開發者診斷 (`src/core/BootDiag.js`)
為防止行動端在載入階段因記憶體尖峰遭瀏覽器強制重整並陷入無限迴圈，`BootDiag` 將啟動麵包屑持久化於 `localStorage`（金鑰 `yanlinGTA.bootDiag.v1`）：

- **生命週期追蹤**：`begin()` 讀取前次狀態並寫入 `completed: false` $\rightarrow$ 各載入階段呼叫 `checkpoint(step, pct, label)` 記錄耗時 $\rightarrow$ 進入標題畫面呼叫 `complete()` 將 `completed` 標為 `true` 並歸零 `crashCount`（若拋出例外則呼叫 `fail(err)`）。
- **開發者診斷浮層（`?diag=1` / `?diag=halt`）**：
  - 於畫面左下角顯示前次未完成階段、錯誤訊息與本次各階段耗時麵包屑。
  - 阻斷重整迴圈：`?diag=halt` 只要前次未完成載入即在啟動前暫停；`?diag=1` 於連續未完成載入 `>= 2` 次時暫停，等待點擊「▶ 繼續單次載入」才放行。
- **不再有玩家端自動安全模式（#455）**：早期為防 iOS 載入崩潰迴圈，連續 2 次未完成載入或 `webglcontextlost` 會自動壓低貼圖預算並鎖住顯示設定；它會被一般重整、iOS 切背景誤觸，且無聲鎖死「⚙ 細部顯示設定」，在手機記憶體收斂（#390）後已移除（含 `applySafeMode`、`?safemode=`、`tickHealthy`）。舊存檔殘留的 `safeMode` / `contextLost` 欄位在下次 `begin()` 時丟棄；`webglcontextlost` 只記在本次紀錄的 `current.contextLost` 供診斷。

---

## 五、 核心循環、動態調頻與渲染管線 (`GameLoop.js` / `PerfHud.js` / `PostFX.js`)

```mermaid
sequenceDiagram
    autonumber
    participant RAF as requestAnimationFrame
    participant Loop as GameLoop.js
    participant Phys as Rapier 3D (Fixed 60Hz)
    participant Logic as 實體與業務系統
    participant Render as Three.js / PostFX

    RAF->>Loop: 傳入幀間隔 dt
    Loop->>Loop: 累加至 accumulator（上限截斷防卡頓螺旋）
    loop accumulator >= 1/60s
        Loop->>Phys: physics.step(1/60) & vehPhysics.update(1/60)
        Loop->>Loop: accumulator -= 1/60
    end
    Loop->>Logic: 更新角色、車流、任務、相機與室內距離剔除
    Loop->>Loop: dynamicResolution() 調像素比；lowFpsHint() 開放世界持續掉幀時提示一次調低畫質
    alt 電腦桌面 (pc.isOpen) 或全螢幕影片 (videoOpen) 開啟中
        Loop-->>RAF: 略過 3D 渲染（防止打字與影片掉幀）
    else 武嶺翻車影片或 277 麻將桌進行中
        Loop->>Render: 改繪製獨立小 THREE.Scene（主場景燈數不變）
    else 一般遊玩 / 標題背景
        Loop->>Render: 繪製主場景（低畫質直繪 / 中高畫質 PostFX）
    end
```

1. **低 FPS 建議通知（`GameLoop.lowFpsHint`，#473，取代 #463 的自動升降檔）**：
   - **遊玩中畫質檔位不會自己改變**：跨 `low ↔ medium` 等檔位會觸發全場景 `recompile()`、PMREM 烘焙、陰影與後製重建（明顯卡頓），且 `materialMode`、`antialias`、`crowdTier` 本來就要重啟遊戲才套用。起始檔位由 `resolveQuality` 決定：玩家上次選的檔位 → 裝置 `defaultQuality`（`mobile → low`、`desktop → medium`）。不讀 GPU 名稱。
   - **只在開放世界正常遊玩時採樣**（`lowFpsPaused`）：排除非 `play` 狀態、`document.hidden`、電腦（`pc.isOpen`）／影片（`videoOpen`）、手機（`phone.open`）、對話（`hud.inDialog`）、`uiBusy`（過場、麻將、按摩等）、`mahjong.playing`、`zzQuest.film.active`，以及 Gemini Nano 推論中（`Nano.active`，會刻意降頻繪製）。暫停時累計歸零並重新暖機 3 秒。
   - **觸發條件**：目前檔位高於 `xlow`；若 DRS 啟用中（`low` / `xlow`），像素比須已降到 `dprMin` 才開始累計；之後以 3 秒視窗計算，連續 **12 秒**平均低於裝置門檻（`GraphicsConfig.js` `AUTO_TUNING.hintFps`：手機 `20`、電腦 `25`）就發一次 `hud.toast`：「畫面偏卡（18 fps），建議到「設定 → 畫質」調成「低」」。建議目標由 `lowFpsTarget` 決定：在建議區間內就降一階，高於建議區間則直接建議區間最高檔。
   - **防打擾**：每次工作階段最多提示 1 次；任何檔位變更（玩家在設定中改檔位）都讓累計重新開始。效能腳本（`tools/perf/page-hook.js` `freezeQuality`）把它關掉，避免 toast 出現在量測畫面中。

     | 裝置 | 低 FPS 提示 | DRS 降 `0.1` | DRS 升 `0.05` |
     | :--- | :--- | :--- | :--- |
     | `mobile` | 連續 12 秒 `< 20 FPS` | 2 秒視窗 `< 24 FPS` | `>= 29 FPS` 且距上次調整 `>= 6 秒` |
     | `desktop` | 連續 12 秒 `< 25 FPS` | 2 秒視窗 `< 45 FPS` | `>= 57 FPS` 且距上次調整 `>= 6 秒` |

   - **動態解析度（DRS，`dynRes` 開啟的 `xlow` / `low`）**：保留。暖機 3 秒後每 **2 秒**依上表門檻調整像素比（`dprMin`～`dprCap`，`low 0.8x`、`xlow 0.6x` 下限）；玩家手動調「清晰度倍率」或 `?dpr=` 時停用。標題畫面與 benchmark 不啟用（benchmark 以 `dprCap` 量測）。
   - `lowFpsStep` / `lowFpsTarget` / `lowFpsPaused` / `drsStep` / `resolveQuality` 為純函式，`tests/unit/low-fps-hint.test.js` 覆蓋門檻、連續條件、建議目標、暫停條件與 DRS；`tests/unit/quality-settings.test.js` 覆蓋裝置預設、記憶與舊存檔相容；`tests/arch/no-legacy-gfx.test.js` 靜態掃描 `src/`、`tools/` 確保舊畫質符號不再出現。
2. **四級效能監控浮層（`src/core/PerfHud.js`）**：
   - 設定選單可選 `關閉`／`簡易`（僅色標 FPS）／`詳細`（1% 低幀、最慢幀、JS 主執行緒負載 %、Chromium JS Heap、Draw Calls、Triangles）／`開發者`（細分邏輯／物理／繪製耗時、紋理與幾何數、著色器數、實體與剛體數、硬體檔位、座標區域與 GPU 名稱）；網址帶 `?perf` 強制以開發者模式顯示（不改存檔）。關閉時完全不執行量測。
3. **渲染與著色器最佳化契約**：
   - **WebGL 初始化**：停用專案未使用的模版緩衝（`stencil: false`）；非開發環境且未帶 `?diag` 時關閉 `renderer.debug.checkShaderErrors` 避免同步 GPU 往返卡頓。
   - **後製管線（`PostFX.js`）**：`postFx: off`（`low` / `xlow` 預設）直接渲染至畫面，後製模組於首次需要時才動態 `import()`；`bloom-quarter` 關閉 MSAA 並使用 1/4 解析度 Bloom；`bloom-half-msaa` 啟用 4× MSAA 與 1/2 Bloom，色調映射與調色合併為單一 Pass。
   - **隔幀陰影與材質降階**：`shadows: off`（`low` / `xlow` 預設）關閉陰影貼圖；非 `desktop-dgpu` 檔位太陽陰影每兩幀更新一次（額外呼叫 `renderer.render()` 如 `FirstPerson.renderMirrors` 須先保存 `shadowMap.needsUpdate` 並於繪後還原）。`materialMode: lambert`（`low` / `xlow` 預設）外牆與地面改用 `MeshLambertMaterial` 搭配 `lambertSky()` 天空漫射補償（其 Shader 快取鍵含有無 `scene.environment`，切換 `envLight` 會重編），並跳過法線與粗糙度貼圖生成。`Kit.finish` / `finishRow` **合併後**的純色建物面（`paintedMat`）與看板圖集材質也改為 Lambert（`setKitMaterialMode`，同樣接上 `world.lambertSky`；金屬 `metalness > 0.5` 保留 PBR），來源材質維持 Standard 以照常合併。
   - **只更新看得見的世界矩陣（`src/graphics/VisibleMatrices.js`）**：`scene.updateMatrixWorld` 改為不進入 `visible === false` 的子樹（場景約 1.15 萬個節點中約三分之二在隱藏祖先底下：範圍外人車、車輛遠近 LOD、遠處家具與室內），重新顯示的那一幀強制重算整棵子樹；`updateWorldMatrix()` / `getWorldPosition()` 等顯式路徑不變。桌機實測每幀 `1.19 ms → 0.27 ms`。
   - **PMREM 重烘節流（`SkySystem`）**：`envMode: pmrem` 時天空環境貼圖改用較粗的太陽高度／夜晚／夕陽分級（`envKey`）並至少間隔 `8 秒`（`ENV_MIN_GAP`；時鐘每 4 秒走 1 分鐘，天色變化中約半分鐘一次，穩定的白天或夜晚不重烘），時鐘大跳躍（睡覺、benchmark 換段）則立即重烘，避免手機上每幾秒一次的百毫秒掉幀。
   - **重型子系統按需動態分包（`import()`）**：277 麻將 3D 場景與連線（`MahjongScene.js` / `P2P.js` + `trystero`）、資管學堂課程題庫（`LearnCourses.js`）與地圖外林口體育館（`Arena.js`；純座標票區常數抽離至 `ArenaSpec.js`）皆不進入首屏主包，僅於玩家互動觸發時按需 `import()` 載入；體育館首次建置後透過 `PhysWorld.mountStaticWallsAndSurfaces()` 補掛牆體與看台樓板 Rapier 碰撞器，並以 `flushShared()` 釋放場館靜態畫布。
   - **街屋招牌平面依圖集合併、發光強度改由頂點帶（`Kit.js` `finishRow`，#484）**：同一張圖集的**不透明**招牌不再依 `emissiveIntensity` 拆成多個網格與材質；每塊招牌的發光強度寫進頂點屬性 `emi`，合併後材質改為白光 × `1`、不設 `emissiveMap`，`vertexGlow()` 串在材質原有 `onBeforeCompile`（含 `lambertSky`）之後將 `totalEmissiveRadiance` 乘上底色已取樣的 `sampledDiffuseColor.rgb × vEmi`（招牌本來就是用自己的貼圖、同一組 UV 發光，因此不必再讀一次圖集；獨立 program 快取鍵），與原本各自的 `emissiveIntensity` 光量相同。**透明招牌仍依強度分開**（合併成單一網格會改變重疊透明平面的前後繪製順序，較近者先畫會以深度擋掉後方招牌），發光顏色或發光圖不是「招牌本身發白光」者亦照舊分開。全市 `row:planes` 由 356 個網格降為 116 個。
   - **角色剛體部件併入蒙皮身體（`BodyMesh.js` `mergeRigidParts`，#483）**：路人、騎士、劇情 NPC 與主角的純色剛體部件以「直屬父物件為骨、權重 1」烘進蒙皮網格，依投影／小型投影／遠距細節／不投影分成最多四個網格；小型投影部件標 `userData.tinyCaster`，`ShadowFix.tinyCaster()` 據此在非 high 陰影時照舊略過。詳見 [npcs-and-characters.md](npcs-and-characters.md)。
   - **載具近景靜態零件合併（`VehicleMerge.js` `mergeNearParts`，#485）**：每台車 `28m` 內的純色靜態零件依剛體座標系（車身／各車輪）× 材質類別 × 投影合併，顏色、粗糙度、金屬度與自發光改由頂點屬性帶入；原零件留在場景樹、移到不繪製的圖層，遠景模型、`lodCheck()` 防呆與第一人稱照常運作；貼在同一平面、外觀不同的零件不合併以保留原本的深度互搶結果。玩家騎乘的 JAT SL 近景 draw `138 → 30`。詳見 [world-and-entities.md](world-and-entities.md)。
   - **不透明排序與按需資源**：`RenderSort.js` 依 `groupOrder` $\rightarrow$ `renderOrder` $\rightarrow$ shader program $\rightarrow$ 距離排序以減少狀態切換；第一人稱後照鏡 RenderTarget 與 `localClippingEnabled` 僅在坐進車內時啟用；小地圖僅在位移 `> 0.35m`、轉角 `> 0.02 rad`、縮放變更或逾 `50ms` 時重繪。

---

## 六、 畫布貼圖與靜態幾何生命週期 (`GpuMemLifecycle.js`)

為將行動端建置期瞬間峰值與存活 `<canvas>` 記憶體壓在 iOS 安全線（瞬間峰值 `<= 220 MB`、GC 後 `<= 16 MB`）內，全專案貼圖與靜態網格須遵守以下生命週期規則：

1. **統一透過 `canvasTexture` / `scaledCanvas` 建立靜態畫布**：
   - 嚴禁對靜態建築、載具、角色印花或招牌自行呼叫 `document.createElement('canvas')`。`scaledCanvas(w, h)` 會依 `PerfProfile.texScale` 縮小實體畫布並預設好 2D context 縮放，繪圖函式 `draw(g, w, h)` **必須使用傳入的邏輯寬高 `w, h`**（禁止讀取 `cv.width`，否則縮小後只畫到角落）；記憶體耗盡拿不到 context 時自動退回共用 1×1 `blankTexture()`。
   - **程序化地面貼圖低檔位直繪（`src/graphics/Textures.js` `tierSize` / `atTier`）**：`texScale < 1` 時，柏油、鋪面、人行道、草地、泥土、跑道、水面法線與 macro 噪聲直接以縮放後的目標尺寸計算 FBM 噪聲、法線（強度依比例縮放以維持相同起伏）並以畫布變換用全尺寸邏輯座標繪製圖樣，免除全尺寸運算與二次縮放；其餘貼圖仍由 `forTier()` 產生後縮小。`texScale === 1`（`desktop` 與單元測試）維持逐像素一致，`npm run test:wasm` 保持 `0 mismatched`。
   - 需透過 `getImageData` 逐像素計算的貼圖（如 `Textures.js` 法線圖、`Scooters.js` 車體法線圖、`Jersey.js` 滾邊距離場、`Garry.js` 上衣挖空、`Ruizhe.js` 印花標誌）須傳入 `{ willReadFrequently: true }` 避免 GPU 同步讀回卡頓，先以原尺寸計算再縮放或快取，並於繪入／轉完後當場呼叫 `releaseCanvas()` 釋放暫存畫布。
2. **兩階段上傳與釋放**：
   - 街屋與校舍門牌圖集（`finishRow`、`Kit.finish`、`Lixing`、`Sac`）於 `packAtlas()` 內採 **FFDH 跨列與 Guillotine 子空間回填**、WebGL2 `128 px` 對齊高度與 **四邊＋四角像素延伸（`ClampToEdgeWrapping`）** 防 mipmap 滲色，並於迴圈內逐張建妥即當場呼叫 `uploadAndRelease()` 上傳 GPU 與將畫布縮為 `1×1`（不讓多張圖集畫布同時駐留記憶體，壓低建置期 `peakCanvasMB`）；非世界層一次性靜態貼圖（載具、角色、道具、小遊戲與過場貼圖）於設妥貼圖屬性後亦應立即 `uploadAndRelease()`；`buildZones()` 期間由 `releaseAtlasSources(scene, TEX, { minBatch: 80, keepReusable: true, fromChild })` 僅針對新增子樹以固定 `TEX_SLOTS` 批次回收單店一次性招牌，保留標記 `markReusable()` 的跨街共用貼圖（`Kit.js` `T.*` / `YHT.*` / `ROWT.*`）供後續街屋複用，並於 `buildInteriors()` 全部結束後再統一釋放。
   - 進入標題畫面前由 `flushShared(scene)` 將所有共用靜態貼圖一次上傳 GPU 並釋放底層畫布，同時在 Apple WebKit 環境呼叫 `gcNudge()` 觸發垃圾回收。
   - **街屋招牌延後繪製（#486）**：建置街區（`Zones.js` `runZones`，`Game.js` 傳 `deferSigns`）期間開啟 `deferDrawing(true)`（其餘室內建築照舊當場繪製），`canvasTexture()` 只建立畫布、暫不執行 `draw()`（記於 `PENDING`）；`packAtlas()` 只依尺寸排版（版面與 UV 與原本相同），若一張圖集的每張來源都有 `redraw` 配方，整張圖集延後：先以 1 px 的替身貼圖（`userData.standIn`）掛上材質、不配置大畫布。每區建完（`afterZone`）與全部建完時由 `drawPendingCanvases(scene)` 當場補畫「場景中單獨使用」或「沒進延後圖集」的招牌，所以只透過圖集顯示的招牌才會等。進入標題畫面後 `GameLoop` 每幀呼叫 `Kit.stepDeferredAtlas()`：依距離排序（標題畫面以出生點為準、遊玩中以相機為準，以招牌平面網格的世界 AABB 計算水平距離），每幀預算標題 `12 ms`／遊玩 `6 ms`，`80 m` 內的圖集優先且每幀最多 `40 ms`；每張招牌以 `redraw` 重新繪製後依原本的位置與邊緣延伸複製進圖集，整張完成即 `uploadAndRelease()` 並把材質的替身換成正式圖集。出發地（存檔位置，否則舊校門）`80 m` 內的圖集在開機最後的 `near-signs` 階段（`Game.js`，`compile-shaders` 之前）就同步畫完，所以按下開始不必等、身邊也不會出現未畫完的招牌；舊校門一帶街屋最密，這部分約佔招牌工作的三分之二。`?signdefer=all` 連這部分也延後到標題畫面之後（標題畫面更早出現，但太快按下開始時，`MenuManager.startGame` 會先把起點 `80 m` 內未完成的圖集同步畫完，按鈕先顯示「載入街景…」）；Benchmark 開始時一次全部畫完。招牌繪製函式必須只依參數繪製（不得取用地圖亂數），延後與否不影響世界建置的亂數順序。網址帶 `?signdefer=0` 時照舊在建置期間繪製。`tests/unit/sign-defer.test.js` 比對延後與否每張圖集上傳的繪製內容、尺寸與 UV。同一張圖片要畫進多張畫布時（彥霖桌布：`Kit.js` `T.screenOwn`、`Zz.js`）一律用 `src/graphics/SharedImages.js` `whenImage(url, fn)` 共用一個 `Image`，避免開機時兩處同時要求而下載兩次。
   - **動態貼圖標記紅線**：執行期仍會重繪的畫布（螢幕、計分板、動態載入頭像海報）**必須傳入 `{ dynamic: true }` 或呼叫 `markDynamic()`**，且不得用 `k.plane()` 併入街屋圖集。
3. **靜態幾何 CPU 陣列釋放（`markStaticGeometry`）**：
   - `MapBuilder`（`Geo.mesh`）、`Kit.finish()` 與 `finishRow()` 產出的靜態合併網格在首次繪製上傳 WebGL 後，自動將 JS 端頂點 TypedArray 替換為空陣列（保留包圍球與頂點 `count`；網址帶 `?keepgeo` 時保留陣列供 `tools/collision_mesh_check.mjs` 檢查）。
   - **禁止執行期讀取靜態網格頂點**：上傳後嚴禁對世界靜態網格執行 Three.js `Raycaster`、`Box3.setFromObject()` 或二次幾何合併；空間查詢一律改走 `world.collision` 或 `interiors`。
   - 當瀏覽器發生 WebGL context 遺失後還原時，因畫布與頂點陣列已釋放，系統會先自動存檔再重新整理頁面（由 `BootDiag` 接手降階保護）。

---

## 七、 雙 WebAssembly 運算子系統 (Dual WASM)

| 子系統 | 模組路徑 | 核心職責與退回機制 |
| :--- | :--- | :--- |
| **Rapier 3D 物理引擎** | `src/physics/Physics.js`<br>`src/physics/VehPhysics.js` | 採用 `@dimforge/rapier3d-compat` 提供連續碰撞檢測（CCD）、汽機車懸吊與傾角回正力矩、可撞飛街道剛體（三角錐／紙箱）及角色膠囊控制器（`Walker.js`）。若環境不支援 WASM 或帶 `?nophysics`，自動退回 `Collision.js` 2D 多邊形與線段碰撞。 |
| **Rust 圖形計算核心** | `tools/wasm-kernels/`<br>`src/graphics/wasm/kernels.js`<br>`src/graphics/Textures.js` | 以 Rust 編譯之 `kernels.wasm` 加速啟動期程序化地面與立面貼圖生成（FBM 分形噪聲加速約 **18.1×**、高度轉法線貼圖加速約 **2.3×**）。若載入失敗或帶 `?nowasm`，無縫切換至 `Textures.js` 演算法完全一致的純 JS 實作（由 `npm run test:wasm` 驗證逐位元 `0 mismatched`）。 |

---

## 八、 資料儲存與世界持久化 (`SaveSystem.js` & `PhotoStore.js`)

```mermaid
flowchart LR
    subgraph Runtime["遊戲執行期狀態"]
        CoreState["位置・金錢・選票・設定・記事本"]
        Progress["主線 (mv=3)・支線・衣櫃造型・股市・麻將戰績"]
        LearnState["資管學堂 28 章解題進度"]
        BootState["啟動階段麵包屑"]
        AlbumState["相機拍攝與小畫家 JPEG 圖片"]
    end

    subgraph BrowserStorage["瀏覽器本地持久層"]
        SaveLS["localStorage: 'yanlinGTA.save.v1'"]
        LearnLS["localStorage: 'yanlinGTA.learn.v1'"]
        DiagLS["localStorage: 'yanlinGTA.bootDiag.v1'"]
        PhotoIDB["IndexedDB: 'yanlinGTA.photos' (最多 24 張)"]
    end

    CoreState --> SaveLS
    Progress --> SaveLS
    LearnState --> LearnLS
    BootState --> DiagLS
    AlbumState --> PhotoIDB
```

1. **主存檔與結構遷移（`SaveSystem.js`）**：
   - 金鑰為 `yanlinGTA.save.v1`。載入時自動執行範圍校驗與向後相容遷移：包含主線任務版本遷移（`mission.mv = 3`，插入任務六「宿舍拉票」後自動平移舊發表會／結局索引）、衣櫃欄位補齊（`normalizeLook` 相容僅有舊四欄位的存檔）、移除無聯絡人 ID 的舊版預設聊天室紀錄，以及讀檔後由 `Phone.resumePending()` 補送未完成的訊息回覆。
   - 若 `localStorage` 損毀或遭非法竄改，自動回退至預設初始狀態並跳出 HUD 提示，確保不阻斷啟動。
2. **獨立分區存儲**：
   - **資管學堂進度**：獨立存於 `localStorage` 的 `yanlinGTA.learn.v1`，重開新局或重設主存檔不會清空程式課程紀錄。
   - **手機相簿（`PhotoStore.js`）**：因拍攝與小畫家產出的 JPEG Data URL 體積超過 `localStorage` 配額，獨立存入 `IndexedDB`（資料庫 `yanlinGTA.photos`、ObjectStore `kv`、鍵值 `list`，最新在前、上限 `MAX_PHOTOS = 24` 張）；若無痕模式阻擋 IndexedDB，照片仍保留於當次記憶體工作階段中。
