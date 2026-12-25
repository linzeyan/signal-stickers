# Signal 貼圖製作

把圖片、GIF 或整個 Telegram 貼圖包，裁好、轉成 Signal 收的格式，打包成一個 ZIP 的網頁。

- 一次選很多張，或拖進來、貼上，選完就自動轉檔。PNG、JPG、WebP、AVIF、GIF 都可以；HEIC 只有 Safari 打得開。
- 貼上 Telegram 貼圖包的連結，整包一起轉，靜態、動態都可以。原本的 emoji 會寫在檔名裡。
- 每張都能裁切：自由、正方形或原比例。也能把同一個裁切套用到全部，或一次去掉透明邊。
- GIF 和動態貼圖會做成動態貼圖（APNG），最長 3 秒，可以選要哪一段。
- 尺寸、檔案大小自動符合 Signal 的規定，透明背景會保留。一包超過 200 張時，ZIP 裡會分成幾個資料夾。

圖片只在你的裝置上處理，不會上傳。轉 Telegram 貼圖包時，貼圖會經過一支 Cloudflare Worker 轉來，Worker 不保存檔案。

## 放進 Signal

貼圖包要用電腦版的 Signal Desktop 建立，手機版沒有這個功能。

1. 解開 ZIP。
2. 打開 Signal Desktop，選單列選 File，再選 Create/upload sticker pack。
3. 把解開的圖片全部拖進去。
4. 幫每張選一個 emoji。
5. 填名稱和作者，上傳後會拿到分享連結。

上傳後不能修改，要改就得重做一包。轉別人的貼圖包之前，先確認作者同意。

## 開發

```bash
make setup   # 安裝依賴和測試用的瀏覽器
make run     # 開發伺服器
make check   # push 前要過的檢查
```

網頁由 GitHub Actions 部署到 GitHub Pages。讀 Telegram 貼圖包用的 Worker 在 `worker/`，要自己部署：

```bash
mise exec -- wrangler login
make deploy                                  # 印出 Worker 的網址
mise exec -- wrangler secret put BOT_TOKEN   # 貼上 BotFather 給的 token
```

把 Worker 的網址寫進 `.env.production` 的 `VITE_API_URL`，網頁才會顯示轉 Telegram 貼圖包的欄位。網站放在別的網址時，改 `wrangler.jsonc` 的 `ALLOWED_ORIGIN`。

本機要連真的 Telegram 時，把 `BOT_TOKEN=…` 寫進 `.dev.vars`（不進版控），一個終端機跑 `make run-worker`，另一個跑 `make run`。

## 贊助

贊助完全自願，不會解鎖任何功能。除了 Ko-fi，也可以用 [USDT 或 BTC](https://linzeyan.github.io/zh-tw/support/)。

<a href="https://ko-fi.com/C7A32D2NFU"><img height="36" src="https://storage.ko-fi.com/cdn/kofi6.png?v=6" alt="Buy Me a Coffee at ko-fi.com"></a>
