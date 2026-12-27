---
name: verify
description: 端到端確認 Multivac 42 的改動真的可用：CI 檢查、本機瀏覽器操作、部署後的正式站。修改 .vitepress/、scripts/ 或套件之後、宣稱完成或開 PR 之前使用；合併到 main 之後、或從 Pensieve 發布文章之後，也要用它確認上線。
---

# 驗證 Multivac 42

依改動範圍選步驟，最後回報每一步的實際結果。沒跑的步驟要明說，不要用「應該沒問題」代替。

| 改動                               | 要跑的步驟 |
| ---------------------------------- | ---------- |
| 只有專案文件（README、`.claude/`） | 不需要驗證 |
| 主題、設定、`scripts/`、套件       | 1、2       |
| 已合併到 main                      | 3          |
| 從 Pensieve 發布文章               | 3          |

文章在 `~/pensieve` 編輯，由 CI 發布過來。這裡的 `docs/` 有錯也要回 Pensieve 改，不要直接修。

## 1. CI 檢查

```bash
npm ci
node scripts/validate-filenames.js
npx markdownlint-cli2 'docs/**/*.md' --config .markdownlint.yml
npm run docs:build
```

建置最後要出現 `Build output verified: N articles`。它會逐篇核對頁面、`.md` 版本、`llms.txt` 與 sitemap，少一項就失敗。改到內容目錄或草稿判斷時，確認 N 與改動前一致。

## 2. 在瀏覽器實際操作

先完成第 1 步，再於背景啟動，用完要停掉：

```bash
npm run docs:preview -- --port 4173
```

開 `http://localhost:4173`，至少做完：

1. 首頁、文章列表、標籤、歸檔都有內容，標籤點下去會篩選
2. 從列表點進一篇文章，再用站內連結換到另一篇，標題與內容都有更新。站內換頁與直接開網址走不同程式，兩種都要試
3. 文章頁的目錄、圖片、上下篇、相關文章、分享按鈕正常；改到系列功能時看 phpBB Restore 系列
4. 搜尋中文詞（例如「越南」）有結果。第一次打開搜尋框要等一兩秒載入索引，太快輸入會誤以為搜不到
5. 切換深淺色，文字與程式碼區塊看得清楚
6. 改到版面時，用手機寬度（390px）再看一次
7. console 沒有新的錯誤。本機沒有 Vercel 的流量統計，`/_vercel/insights/script.js` 載入失敗可以忽略

## 3. 確認正式站

```bash
git fetch origin
gh api 'repos/{owner}/{repo}/deployments?environment=Production&per_page=1' --jq '.[0].sha'
gh api 'repos/{owner}/{repo}/commits/main/status' --jq '.state'
node .claude/skills/verify/check-production.mjs
```

1. 第二行要等於 `git rev-parse origin/main`，第三行要是 `success`
2. 腳本要全部 PASS。它拿 `origin/main` 的文章清單比對線上，並打開 sitemap 的每一頁
3. 發布或修改特定文章時，把路徑傳給腳本，會多查標題、圖片、canonical 與 `.md` 版本。沒傳就查最新一篇：

   ```bash
   node .claude/skills/verify/check-production.mjs /articles/2026-11-16-phpbb-restore-part-06-first-outage
   ```

4. 用瀏覽器打開 https://multivac42.com ，確認這次的改動看得到

Pensieve 的 CI 成功不等於文章上線。文章有錯時，是 Vercel 建置失敗，Pensieve 那邊仍是綠燈。
