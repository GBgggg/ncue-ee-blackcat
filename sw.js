/* 小黑貓 Service Worker：離線可開 App 外殼
 *
 * 快取策略（改過，請勿改回去）：
 *   - HTML／導覽請求 → 「網路優先」。發布後使用者一開就是新版，
 *     不需要手動 Ctrl+Shift+R。斷線時才退回快取。
 *   - 其他同源靜態資源（圖片、manifest）→ 「快取優先 + 背景更新」，開得快。
 *
 * 為什麼要改：舊版對所有請求都是 `cached || network`（一律快取優先），
 * 結果每次發布後，所有人看到的都還是上一版，而且會一直停在那裡，
 * 因為新版只默默寫進快取、要等下一次開啟才生效。這是刻意修掉的行為。
 */
/* 改了 CORE 就要改版本號，否則 install 時 addAll 的清單不會重跑，
   新加的檔案永遠不會進預快取。 */
const CACHE = 'blackcat-v245';
/* ★★ 推播金鑰的快取。下面 activate 那段會刪掉「不是這一版 CACHE」的
   所有快取，**這個一定要排除掉**——洗掉的話，頁面下次訂閱會帶一把新鑰匙
   上去，Worker 認得是舊的那把於是回 403，症狀是
   「發布新版之後所有人的上課提醒都打不開」，而畫面上只寫著「失敗」。
   名字要跟 publicnew.html 的 PUSH_KEY_CACHE 一致。 */
const AUTH_CACHE = 'blackcat-push-auth';
const AUTH_URL   = 'https://blackcat-push.local/authkey';
/* ★ 從別的 App「分享」進來的那一張圖暫放的地方（2026-11-12）。
   為什麼要暫放：分享是系統對 ./share-target 送一個 POST（表單夾著圖），而 GitHub Pages 只會回靜態檔，
   收不了 POST。所以由這支 service worker 攔下來，把圖放進這個快取，再把人轉去 ./?share=1；
   首頁看到 ?share=1 就來這裡領，**領完整個快取刪掉**（照片不留在裝置的快取裡）。
   ★ 三個名字要跟 publicnew.html 的 SHARE_CACHE／SHARE_IMG_URL／SHARE_TEXT_URL 一字不差，
     對不上的症狀是「分享過來，解題頁是空的」，沒有錯誤。tests/share.mjs 會比。
   ★ 只有 Android 的 Chrome、電腦的 Chrome／Edge 把網站裝成 App 之後才會走到這裡；
     iPhone 的 Safari 沒有這個功能（分享選單裡不會出現小黑貓），iPhone 走解題頁那顆「貼上」。 */
const SHARE_CACHE    = 'blackcat-share';
const SHARE_IMG_URL  = 'https://blackcat-share.local/image';
const SHARE_TEXT_URL = 'https://blackcat-share.local/text';
const SHARE_MAX      = 25 * 1024 * 1024;   // 超過就不收（手機原圖多半 3～8 MB；頁面那邊還會再縮到長邊 1024）
/* ★ 每一個會發布出去的頁面都要在這裡。漏掉不會報錯——
   只有離線、或 service worker 已經接管的時候點過去才會白畫面，
   而且只有把網站裝成 App 的人遇得到。
   `tests/mainsmoke.mjs` 會拿發布腳本的 git add 清單來比對這一行。 */
/* ★ 2026-12-11 晚：拿掉 './'。它跟 './index.html' 是同一份 2MB 的檔案，換版時被抓兩次；
     './' 沒預存也沒關係：第一次開會等網路（剛換版本來就該拿新的），離線時退回 './index.html'（見 fetch 那段）。 */
const CORE = ['./index.html', './logomain.jpg', './manifest.json',
              './logoncueee.jpg',           // 彰師電子的 logo（ncue.html 用）
              /* 2026-12-02 五個子站各自一張（Antigravity 設計、GB 定案的霓虹線稿版）。錯題本、電路、文書三頁的 favicon 與頁首用。 */
              './logomd.jpg', './logospice.jpg', './logodoc.jpg',
              './logomain.webp', './logoncueee.webp', './logomd.webp', './logospice.webp', './logodoc.webp',   // 去背版，頁面上用的（2026-12-02）
              './ncue.html',            // 彰師電子（獨立頁）
              './blackcatspice.html',   // 電路模擬器（獨立頁）
              './blackcatmd.html',      // 錯題本（獨立頁；2026-10-07 以前是筆記編輯器）
              './blackcatdoc.html',     // 文書小黑貓（外殼）。編輯器本體 doc/ 約 20MB，不進 CORE，用到才抓
              './blackcatdoc.webmanifest', // 文書小黑貓裝成 App 用的 manifest（2026-10-14）
              /* ★ 大廳（2026-10-16）：五頁的 <head> 都載這兩支（交棒接手、角落的黑貓）。
                 不進 CORE 的話離線時每一頁都少一支 script——不會壞，但貓不見了，也沒有人知道為什麼。
                 ★ 夜街、洞、下墜、貓的圖（lobby/*.webp，合計約 1.5MB；大廳只先抓其中約 400KB）**刻意不進**：
                   大廳只在「從外面打開首頁」時出現，而 lobby.js 抓不到背景圖會自己放棄、直接進站。
                   第一次看過之後它們走下面「同源靜態資源快取優先」那條路留著，跟單字庫同一個判斷。
                 ★ 即時 3D 的貓（lobby/lobby3d.js、lobby/cat.glb、vendor/three/，合計約 1.4MB）也不進：
                   3D 是加分，離線抓不到時 lobby.js 就留在序列圖貓，不會壞。 */
              './lobby/lobby.js', './lobby/lobby.css',
              /* ★ 電路小黑貓的麵包板接線圖（2026-11-30，合計約 120KB）。按「麵包板」才用 import() 抓，
                 但不進 CORE 的話，離線時第一次按就是一行「載入失敗」——電路圖畫得出來、麵包板出不來。 */
              './bb/bb-core.js', './bb/bb-view.js',
              /* ★ 城市背景（2026-11-25）：主站與彰師電子的 <head> 載它（背景圖層、電梯、牆上的分頁）。
                 不進 CORE 的話離線時分頁列會退回原本的位置——不會壞，但跟線上長得不一樣。
                 ★ 背景圖（lobby/city/*.webp，夜／日 × 電腦／手機約 7MB，每個人只用其中一套約 2MB）**刻意不進**：
                   沒抓到時舊的畫布天際線照畫，city.js 等天空那層到了才接手。 */
              './lobby/city.js',
              /* ★ Tailwind 的樣式（2026-11-12 起是事先算好的檔案，由 tools/mktw.mjs 產生）。
                 主站與彰師電子的排版全靠它：不進 CORE 的話，離線打開就是一整頁沒排版的字。
                 以前掛 cdn.tailwindcss.com 的時候離線本來就是這樣，搬進來之後才進得了 CORE。 */
              './tw.css',
              /* ★ 自己 host 的第三方函式庫（原本掛在 unpkg／cdnjs 上）。
                 搬進來的理由是資安不是效能：`unpkg.com/lucide@latest`
                 那種浮動版本等於「上游下一次發布的程式碼會自動在使用者的
                 瀏覽器上、以我們的來源執行」，而它拿得到的是 Firebase 的
                 登入狀態與整個私人區。詳見 publicnew.html 那段註解。

                 ★ 同源之後才進得了 CORE——原本這裡寫著「跨來源不能加，
                 addAll 會整批失敗」，那個限制隨著搬家一起消失了，
                 順便把「離線時筆記不排版」那個舊代價也解掉一半。
                 lucide 是每一頁的圖示，marked 與 DOMPurify 是筆記頁
                 沒有就不能用的東西（DOMPurify 缺席時它會拒絕渲染）。

                 ★ KaTeX **刻意不進**：js 加 20 個 woff2 字型約 570KB，
                 而多數人開筆記頁不是為了寫公式。它走下面「同源靜態資源
                 快取優先」那條路，用過一次就留著。這跟單字庫 1.8MB
                 不進 CORE 是同一個判斷：不是「翻到才需要」的東西才預先抓。
                 tests/latex.mjs 有一條在釘這件事。 */
              './vendor/lucide.min.js',
              /* ⚠️ 2026-10-07：marked 與 DOMPurify 從 CORE 拿掉了。它們是以前筆記頁
                 （Markdown）沒有就不能用的東西；筆記頁改成錯題本之後沒有任何一頁載它們，
                 留在 CORE 只是叫每一個裝成 App 的人白抓 56KB。檔案還在 vendor/。
                 ★ 錯題本匯出要用的 html-to-image 與 gnwrite.js **也不進**：按「匯出」才載，
                   走下面「同源靜態資源快取優先」那條路（跟 KaTeX 同一個判斷）。 */
              /* ⚠️ 2026-09-01：ts-fsrs（每日測驗的排程器）從 CORE 拿掉了。
                 每日測驗那三天用的是 FSRS，09-01 退回五階 Leitner，
                 主站的 <script> 也一起拿掉了，所以再放進 CORE 只是叫每一個
                 裝成 App 的人白抓 71KB。
                 ★ 檔案本人還留在 public/vendor/，要換回去的話這一行跟主站
                   <head> 那一行一起加回來。 */
              /* 筆記那張紙（亮／夜兩張，共約 35KB）。跟背景畫同一個理由要進 CORE：
                 它不是「翻到才需要」的內容，是紙本身。少了它筆記還是有橫線
                 （CSS 漸層接得住），但頁首與紙紋會不見——而那看起來很像
                 「這一版把紙改壞了」，沒有人會知道那只是圖沒進快取。 */
              './notepaper-ruled.svg', './notepaper-grid.svg', './notepaper-dot.svg', './notepaper-blank.svg',   // 紙（2026-12-03 改向量；舊的 notepaper*.webp 不再用）
              /* ⚠️ 2026-08-28：這裡原本寫著「筆記那頁的三支排版函式庫不能加進來，
                 addAll 對跨來源網址會整批失敗」，而且刻意不寫出它們的名字。
                 **那段話現在整段都不成立了**，留著會讓下一輪的自己以為
                 lucide／marked／DOMPurify 還掛在別人的網域上：

                   1. 2026-08-14 那一輪已經把它們全部搬進 ./vendor/ 自己 host，
                      同源之後「跨來源會整批失敗」這條限制就消失了。
                      三支裡有兩支（marked、DOMPurify）就在上面的 CORE 裡。
                   2. 唯一沒進來的是 KaTeX，理由**不是**跨來源，是體積
                      （js 加 20 個 woff2 字型約 570KB，而多數人開筆記頁不是為了寫公式）。
                      理由寫在上面 vendor 那一段。
                   3. 也不必再避開它的名字：`tests/latex.mjs` 早就改成
                      **剖析 CORE 陣列本身**再判斷，不再是「這個檔案裡不准出現那個名字」。
                      （會改就是因為註解裡的說明文字被誤傷過。）

                 唯一還活著的那半句是**降級路徑不能拿掉**：KaTeX 不在 CORE，
                 所以離線第一次開筆記頁時算式仍然只有純文字備援，
                 `tests/latex.mjs` 那整套「沒有 KaTeX 也要活著」就是在釘這件事。 */
              /* ★ 2026-10-03：這裡原本還有四張背景畫（亮／夜 × 橫／直，共約 1.6 MB），
                 當時的理由是「它們是每一頁的底，離線時不能空一拍」。
                 改成 Apple 風（白瓷 · 午夜）之後底是純色，主站不再引用那四張圖，
                 所以整組移出 CORE——留著等於每個裝成 App 的人白下載 1.6 MB。
                 圖檔本身還在 public/ 裡（舊版查得回來），只是不發布、不預快取。 */
              ];
/* ★ 內建單字庫（./data/vocab/*.json，約 3.8MB）**故意不放進 CORE**：
   放進去等於每個人安裝時都先下載整套，而多數人只會翻其中幾個資料夾。
   它走下面「靜態資源快取優先」那條路——開過的資料夾自然會留在快取裡，
   之後離線也打得開；沒開過的就沒有，這是想要的行為。

   ★ 內建題庫（./data/quiz/*.json）是同一個判斷，2026-09-17 之後更明顯：
   那天從 1 科 51KB 變成 67 科約 6.9MB（隔一輪砍掉兩科，剩 65 科）。放進 CORE 的話，每個人第一次開站
   都要先扛下 67 科，而其中他大概只會點開一兩科。
   ⚠️ 索引檔（./data/quiz/index.json，約 10KB）也沒有特別預快取。它一進
   「測驗」分頁就會被抓，抓完就照同一條路留在快取裡；真要預快取的是它，
   不是那 67 份題目，但那 10KB 省不出什麼，多一個進 CORE 的檔案反而多一個
   「改了忘記換版本號」的機會。 */
const PUSH_API = 'https://blackcat-quote.cctsai03.workers.dev';

const MUST = ['./index.html'];
function fillRest() {
  return caches.open(CACHE).then((c) =>
    Promise.allSettled(CORE.filter((u) => !MUST.includes(u)).map((u) => c.add(new Request(u, { cache: 'reload' })))))
    .catch(() => {});
}   // 安裝時一定要抓到的（離線開站就靠它）

self.addEventListener('install', (e) => {
  e.waitUntil(
    /* ★ 2026-10-22：每個檔案都用 cache:'reload' 抓（跳過瀏覽器自己的 HTTP 快取）。
       GitHub Pages 每個檔案送 max-age=600：發布前後十分鐘內開過網站的話，普通的 addAll 會從 HTTP 快取拿到**舊的** lobby.js，
       存進新版的快取裡，之後「先給快取」就一直是舊的，要等到下一次改版（使用者發布大廳第四版後看到的還是舊的店內轉場）。
       HTML 那段早就是 cache:'reload'，這裡漏了。 */
    /* ★★ 2026-12-11 晚（GB 的 iPhone Safari 卡在 11/19 的 v201 整整三週，AG #75 追到）：
       以前是一次 addAll 整份 CORE（約 30 個檔、8MB），**全有全無**——手機上只要一個檔超時、
       或抓到一半切走 App，新版 service worker 就裝不起來，舊的那一版一直留著，之後每一次發布都一樣裝不起來。
       現在只有首頁本身（MUST）必須成功；其餘一個一個抓，抓不到的跳過，等用到時 fetch 那段會補進快取。 */
    /* ★ 2026-12-12（AG #77）：install 只等首頁，其餘搬到 activate 之後在背景補（fillRest）。
       GB 實測卡在 v201 的 iPhone：等 ~15 秒才換得過來，因為 install 要等剩下 27 檔約 6MB 抓完；
       這段時間重新整理會打斷安裝。現在一秒內就接手、清掉舊快取。 */
    caches.open(CACHE).then((c) => c.addAll(MUST.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // AUTH_CACHE 不是版本化的快取，是一把金鑰，絕對不能跟著清（見上面）
      .then((keys) => Promise.all(
        /* SHARE_CACHE 也不清：新版剛好在「圖放進去」跟「首頁來領」中間接手的話，圖會不見（見上面） */
        keys.filter((k) => k !== CACHE && k !== AUTH_CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      /* 不 return：activate 的 waitUntil 會擋住所有 fetch，補快取不能擋在那裡。被系統提早收掉也沒關係，用到時 fetch 那段會補。 */
      .then(() => { fillRest(); })
  );
});

/* ==========================================================
 * 上課提醒：收到推播
 *
 * 伺服器送的是「無酬載」推播（只是喚醒訊號），內容要回頭跟 Worker 拿。
 * 這樣就不必實作 Web Push 的酬載加密，少掉一大塊容易出錯的密碼學。
 *
 * 注意：瀏覽器規定收到推播「一定」要顯示通知，否則會懲罰（甚至撤銷權限），
 * 所以就算拿不到內容也要顯示一則保底通知。
 * ========================================================== */
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let note = { title: '上課提醒 🐾', body: '快到上課時間了', tag: 'class-reminder' };
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        /* ★ 要帶 authKey，否則 Worker 會回 403 而這裡只會走到保底文案——
           「通知會響但永遠只寫『快到上課時間了』」，沒有錯誤訊息。
           金鑰是頁面產生並存進 AUTH_CACHE 的，SW 讀不到 localStorage，
           所以兩邊約好用 Cache API。 */
        let authKey = '';
        try {
          const hit = await (await caches.open(AUTH_CACHE)).match(AUTH_URL);
          if (hit) authKey = (await hit.text()).trim();
        } catch (e) { /* 拿不到就讓 Worker 去判斷，保底文案還在 */ }
        const r = await fetch(`${PUSH_API}/push/pending`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint, authKey }),
        });
        const j = await r.json();
        if (j && j.note && j.note.title) note = j.note;
      }
    } catch (err) {
      // 取不到內容就用保底文案，不能不顯示
    }
    await self.registration.showNotification(note.title, {
      body: note.body || '',
      icon: './logomain.jpg',
      badge: './logomain.jpg',
      tag: note.tag || 'class-reminder',
      renotify: true,
      data: { url: './' },
    });
  })());
});

// 點通知就把 App 帶到前景（已開著就聚焦，沒開就開新的）
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) return c.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow('./');
  })());
});

// 導覽請求，或明確要 HTML 的請求
/* HTML 等網路最多等多久，超過就先給快取那份（理由見 fetch 裡 isHTML 那段）。
   2 秒：沒改版時 no-cache 的那一問通常幾百毫秒就回來，不會被這條切掉。 */
const HTML_WAIT = 2000;

const isHTML = (req) =>
  req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');

const putInCache = (req, res) => {
  if (res && res.status === 200) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
};

/* 收下分享進來的東西，回一個轉址。★ 不管成功失敗都要轉回首頁：
   這裡丟例外的話，使用者看到的是瀏覽器的錯誤頁，而且人已經離開原本那個 App 了。 */
async function takeShare(req) {
  try {
    const form = await req.formData();
    const file = form.getAll('image').find((f) => f && typeof f !== 'string'
      && f.size > 0 && f.size <= SHARE_MAX && String(f.type).startsWith('image/'));
    const text = ['title', 'text', 'url'].map((k) => form.get(k))
      .filter((v) => typeof v === 'string' && v.trim()).join('\n').slice(0, 1000);
    await caches.delete(SHARE_CACHE);            // 上一次沒領走的先丟掉，不然會領到舊的那張
    const c = await caches.open(SHARE_CACHE);
    if (file) await c.put(SHARE_IMG_URL, new Response(file, { headers: { 'Content-Type': file.type } }));
    if (text) await c.put(SHARE_TEXT_URL, new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
  } catch (e) { /* 領不到東西時首頁會自己說「沒有收到圖片」 */ }
  return Response.redirect('./?share=1', 303);
}

/* POST 只攔 share-target，別的 POST 不碰（放給瀏覽器自己處理）。
   ★ 寫成外面的一支而不是直接寫在下面的 fetch 裡：tests/lobby.mjs 用「fetch 裡第一個回應」的位置
     釘住「影片在任何回應之前就放行」，這裡插一個回應進去會讓那條檢查量錯地方。 */
function sharePost(e) {
  const u = new URL(e.request.url);
  if (u.origin === location.origin && u.pathname.endsWith('/share-target')) e.respondWith(takeShare(e.request));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST') return sharePost(e);
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 只處理同源資源。跨源（Firebase／報價 Worker／字典 API）一律走網路。
  if (url.origin !== location.origin) return;
  /* ★ 影片（大廳的下墜隧道 lobby/fall-*.mp4；2026-10-17 起的舊轉場也是）不經過這裡，讓瀏覽器自己抓（2026-10-17）：
     影片是分段（Range）要的，回 206；Safari 對 Service Worker 轉手的分段回應很挑，播不起來就會退回備用畫面。 */
  if (url.pathname.endsWith('.mp4')) return;

  if (isHTML(req)) {
    // 網路優先，且用 cache:'reload' 繞過瀏覽器自己的 HTTP 快取。
    // 少了這個還是會拿到舊版：GitHub Pages 對 HTML 送 max-age=600，
    // 光是 fetch(req) 會被瀏覽器用 10 分鐘內的舊副本擋下來。
    /* ★ 2026-10-09 資安（隱私）：存快取時**拿掉網址後面的 ?…#…**，一個頁面只留一份。
       原本是用完整網址當鑰匙：開過的每一個 blackcatspice.html?c=<整個電路>、blackcatmd.html?nb=<本子 id>
       都各留一份，換下一個人用同一台電腦就看得到你開過哪些電路、哪幾本。頁面內容本來就跟網址參數無關。 */
    const htmlKey = url.origin + url.pathname;
    /* ★★ 開站變快（2026-11-19，iPhone 回報開站很久）：兩處改動，「發布後一開就是新版」的原則不變。
       一、`cache:'reload'` → `cache:'no-cache'`。
           reload ＝ 不管有沒有改，每次都把整份 HTML 重新下載一遍（主站與彰師電子各約 1.8MB，
           壓縮後也有 560KB）。no-cache ＝ 先問 GitHub Pages「這份跟我手上那份一樣嗎」（帶 ETag），
           沒改就回 304、只傳幾百個位元組，瀏覽器直接用自己 HTTP 快取裡那份；有改才下載新的。
           兩者都繞過 max-age=600 那十分鐘（上面那段的理由），所以發布後一樣馬上拿到新版。
       二、網路等 HTML_WAIT 毫秒還沒回來、而快取裡有一份 → 先給快取那份讓頁面開起來，
           網路那份照樣在背景下載完寫進快取（waitUntil 撐著 service worker 不被收掉），下一次開就是新的。
           ★ 代價：網路很慢的那一次，看到的可能是上一版；下一次開就會是新版。
             以前的行為是「網路多慢就等多慢」，訊號差的時候整個白畫面等十幾秒。
           ★ 快取裡沒有（第一次來、或剛換版 activate 把舊快取清掉）就照舊一路等網路。 */
    /* ★★ 2026-12-11 晚：存快取不再擋在「回給頁面」前面（AG #75）。
       11/19 那版是 `await put(copy)` 之後才 `return res`：put 要讀完整份 2MB 才算完，
       所以 net 要等整份下載＋寫進磁碟才 resolve，手機上幾乎一定超過 HTML_WAIT → 永遠先給快取那份（舊版）；
       而在 Safari 上 clone 出來的兩股，一股（res）沒人讀、另一股（copy）寫快取，可能互卡住，
       寫不進去又被 catch 吞掉 → 快取裡的舊版永遠蓋不掉。這就是 iPhone 卡在 11/19 的那一半原因（另一半見 install）。
       現在：拿到回應的標頭就交給頁面（net 只等標頭），寫快取另外跑，用 waitUntil 撐到寫完。
       快取那份先回的話，網路那份的 res 沒人要了，把那一股取消掉，別讓它拖住 copy。 */
    let putDone = Promise.resolve();
    const net = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          putDone = caches.open(CACHE).then((c) => c.put(htmlKey, copy)).catch(() => { /* 存不進去就算了 */ });
        }
        return res;
      });
    e.waitUntil(net.then(() => putDone).catch(() => {}));
    e.respondWith((async () => {
      const cached = await caches.match(htmlKey);
      if (!cached) return net.catch(() => caches.match('./index.html'));
      const late = new Promise((r) => setTimeout(() => r(null), HTML_WAIT));
      const res = await Promise.race([net.catch(() => null), late]);
      if (res) return res;
      net.then((r) => { try { if (r && r.body && r.body.cancel) r.body.cancel(); } catch (err) {} }).catch(() => {});
      return cached;
    })());
    return;
  }

  // 靜態資源：快取優先，同時在背景抓新版寫回快取
  e.respondWith(
    caches.match(req).then((cached) => {
      /* 背景那一問用 no-cache（2026-12-11 晚）：不然發布後十分鐘內會被 GitHub Pages 的 max-age=600 擋下來，
         拿到舊的 lobby3d.js／cat.glb 又寫回快取。no-cache 沒改的話只回 304，很省。 */
      const network = fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => putInCache(req, res)).catch(() => cached);
      return cached || network;
    })
  );
});
