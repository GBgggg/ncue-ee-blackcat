/* ==========================================================
 * 大廳：夜街的路面上五個發光的大洞＝五個小黑貓（2026-10-22 第四版）
 *
 * 從外面打開首頁時，先出現一條 Blender 算好的夜街，鏡頭從高處往下看：路面裂開五個發光的洞，
 * 每個洞後緣立一塊電子看板（字是這裡畫上去的）。地上坐著一隻黑貓。
 * 點一個洞：貓跑過去跳進去，畫面跟著衝進洞裡，接著是所有產品共用的「下墜隧道」（循環影片），
 * 貓在畫面中間一起往下掉，掉到那個產品載好為止：
 *   - 小黑貓：貓從隧道底掉出去，揭開首頁，接著貓從主頁上方掉下來（Companion 的出場）。
 *   - 其他產品：換頁交棒，新的那一頁接著掉；載好時貓旁邊裂開一道次元裂縫，貓被吸進去，再揭開那一頁。
 *
 * 為什麼這樣做（細節在 架構.md「大廳」各節）：
 *   - **背景與隧道是預先算好的圖與影片，不在網頁裡跑 3D 場景。** 網頁只負責疊起來動。
 *     大廳存在的理由是「等的時候有東西看」，不能反過來讓大廳自己先等一個 3D 引擎。
 *   - **隧道影片裡沒有貓**，貓是疊上去的：載入多久影片就循環多久，抵達時貓要掉出去還是鑽進裂縫由這裡決定。
 *   - **貓是兩層：序列圖（一定有）＋即時 3D（載得到才換上）。** 走位全部在這支，
 *     3D 那支（lobby3d.js）只是「讀格子在哪、在播什麼，畫一隻 3D 貓蓋上去」。見下面 want3d()。
 *   - **這支是普通 script，五頁共用，放在 <head>。** 不能放進主站的 module：
 *     module 要等 Firebase 那幾個 await 才跑，大廳早就該出現了；而錯題本、電路、
 *     文書三頁根本沒有那個 module。也因此碰不到主站的任何狀態，不會踩暫時性死區。
 *   - **換頁是「交棒」。** 選了別的產品：貓掉進隧道之後，把「誰、哪一種畫面」寫進
 *     sessionStorage 再換頁；新的那一頁一讀到就立刻畫出同一條隧道、同一隻在掉的貓，
 *     等自己載好才揭開。兩頁的畫面是同一個，看起來就是沒換過頁。
 *
 * ⚠️ 洞那張表（SIGNS）是主站 buildLogoMenu() 那張 items 的影子：
 *   站名、網址、桌機限定要跟它一致。tests/lobby.mjs 會比對，漏改的症狀是
 *   「選單叫 A、看板叫 B」或「跳進去 404」，畫面上不會報錯。
 * ========================================================== */
(function () {
    'use strict';
    var D = document, W = window, H = D.documentElement;
    if (W.top !== W.self) return;   // 被套進 iframe（文書小黑貓的編輯器、測試頁）就什麼都不做

    var me = D.currentScript;
    /* 這一頁是哪一個產品。主站與彰師電子共用一份原始碼，靠 <html data-product> 分；
       另外三頁在 <script data-page> 上寫自己的名字。 */
    var PAGE = (me && me.getAttribute('data-page')) || H.getAttribute('data-product') || '';

    var HAND_KEY = 'blackcat-lobby-handoff';   // sessionStorage：換頁時交棒
    var CAT_KEY  = 'eeblackcat-lobbycat';      // localStorage：'stay'（預設）或 'away'
    var DIR = 'lobby/';

    /* [key, 站名, 網址, 桌機限定, 霓虹色]。前四欄跟主站 logo 選單一致（見檔頭）。 */
    var SIGNS = [
        ['cat',   '小黑貓',         './',                 false, '#fcee0a'],
        ['ncue',  '彰師電子小黑貓', 'ncue.html',          false, '#ff2a6d'],
        ['md',    '錯題本小黑貓',   'blackcatmd.html',    false, '#00f0ff'],
        ['spice', '電路小黑貓',     'blackcatspice.html', false, '#39ff14'],   // 2026-12-02 起手機只能看、不再擋
        ['doc',   '文書小黑貓',     'blackcatdoc.html',   true,  '#ff9a3c']
    ];
    /* 貓可以留下來的產品：只有小黑貓（2026-10-16 深夜起彰師電子也不留），而且只在「主頁」分頁（見 onHome）。
       其他頁是整個畫面拿來工作的（寫字、拉線、排版），角落多一隻會動的東西只會擋路。 */
    var HOMES = { cat: 1 };
    /* 主站切分頁時 applyTab() 會在 <html> 寫 data-cur-tab；沒寫過（還沒切過）就是主頁。
       ⚠️ 不是 data-tab：主站很多地方在找 [data-tab]（分頁按鈕），<html> 帶著它就會被當成按鈕（見 applyTab 的註解）。 */
    function onHome() { return (H.getAttribute('data-cur-tab') || 'home') === 'home'; }

    /* ---- 場景座標：從 Blender 的攝影機投影出來的（素材/大廳/scripts/lb_holes2.py 的 project()；怎麼重算見 素材/大廳/README.md）----
       背景圖用 object-fit: cover 鋪滿畫面，所以這裡存的是「在原圖上的比例位置」（0～1），執行時再換算成螢幕座標。
       改了 Blender 的攝影機或洞的位置，這張表要跟著重算。
       洞：c＝洞口中心；l、r＝左右緣；n、f＝靠鏡頭那一邊與遠的那一邊（按鈕的橢圓就是這四點框出來的）；
           h＝在洞口前緣站一隻貓時「序列圖一格（0.8m）」佔圖高的比例（照透視，遠的洞貓比較小）；
           t＝字的錨點（洞中心正上方 1m，字的底邊中間放這裡）。
       貓：[x, y, 高]——x、y 是一開始坐的地方（腳底中間），高同上。
       ★ 照實際大小的話貓只剩一小點（一格 0.8m 見方、寫實版的貓坐著只佔三分之一），所以格子再放大 ENL 倍。 */
    var ENL = 3.2;   // 2.4 時街上的貓只有 48px 高（720p），黑貓在暗的路面上幾乎看不到
    var SCENE = {
        /* tilt：鏡頭在圖的第 0、0.1、…、1 高度往下看幾度（畫面中線；CamWide／CamTall 的 view_frame 算的，改了鏡頭要重算）。
           3D 貓照這個轉（lobby3d.js 的 data-tilt），不然鏡頭從高處往下看、貓卻像從側面拍的。 */
        wide: { src: 'street-wide.webp', w: 1920, h: 1080,
                tilt: [-1.3, 4.8, 11.9, 19.9, 28.7, 38, 47.3, 56.1, 64.1, 71.2, 77.3],
                cat: [0.5139, 0.8091, 0.0838],
                holes: {
                cat: { c: [0.2925, 0.6075], l: [0.18, 0.6075], r: [0.405, 0.6075], n: [0.2925, 0.71], f: [0.2925, 0.505], t: [0.2822, 0.5105], h: 0.0725 },
                ncue: { c: [0.7225, 0.585], l: [0.615, 0.585], r: [0.83, 0.585], n: [0.7225, 0.69], f: [0.7225, 0.48], t: [0.7328, 0.4855], h: 0.0725 },
                doc: { c: [0.5025, 0.4125], l: [0.43, 0.4125], r: [0.575, 0.4125], n: [0.5025, 0.47], f: [0.5025, 0.355], t: [0.5025, 0.3376], h: 0.0578 },
                md: { c: [0.3275, 0.3], l: [0.265, 0.3], r: [0.39, 0.3], n: [0.3275, 0.345], f: [0.3275, 0.255], t: [0.3218, 0.2312], h: 0.0484 },
                spice: { c: [0.6775, 0.2975], l: [0.61, 0.2975], r: [0.745, 0.2975], n: [0.6775, 0.345], f: [0.6775, 0.25], t: [0.6832, 0.2262], h: 0.0484 } } },
        tall: { src: 'street-tall.webp', w: 1080, h: 1920,
                tilt: [31.6, 36.8, 42.4, 48.3, 54.6, 61, 67.4, 73.7, 79.6, 85.2, 89.6],
                cat: [0.5259, 0.851, 0.0496],
                holes: {
                cat: { c: [0.33, 0.707], l: [0.16, 0.707], r: [0.5, 0.707], n: [0.33, 0.797], f: [0.33, 0.617], t: [0.3176, 0.6726], h: 0.0474 },
                ncue: { c: [0.684, 0.529], l: [0.535, 0.529], r: [0.833, 0.529], n: [0.684, 0.609], f: [0.684, 0.449], t: [0.6949, 0.4805], h: 0.0428 },
                md: { c: [0.347, 0.3985], l: [0.222, 0.3985], r: [0.472, 0.3985], n: [0.347, 0.453], f: [0.347, 0.344], t: [0.3379, 0.3605], h: 0.039 },
                spice: { c: [0.646, 0.2735], l: [0.528, 0.2735], r: [0.764, 0.2735], n: [0.646, 0.324], f: [0.646, 0.223], t: [0.6536, 0.2287], h: 0.0359 },
                doc: { c: [0.4305, 0.174], l: [0.326, 0.174], r: [0.535, 0.174], n: [0.4305, 0.215], f: [0.4305, 0.133], t: [0.4268, 0.1307], h: 0.0332 } } }
    };
    /* 貓的序列圖：cat-<動作>.webp，一張橫條，每格正方形。[格數, 一輪幾秒] */
    /* ★ 2026-10-16 晚：坐著、東張西望、理毛、走路、側躺這五個是**從真貓影片做的動態捕捉**
         （維基共享資源上 CC0／公有領域的影片，用 SuperAnimal 姿勢辨識抓出每一格的關節，
          再把骨頭角度套到 Blender 的骨架上；流程見 素材/大廳/README.md）。
         影片是每秒 12 格，坐著、東張西望、側躺這種慢的動作隔一格取一格（每秒 6 格）。 */
    var CAT = {
        idle:    [24, 4.00],   // 坐著：呼吸、轉頭、尾巴甩、眨眼（轉頭的時機取自動態捕捉）
        look:    [20, 3.33],   // 坐著東張西望、抬頭（轉頭的時機取自動態捕捉）
        groom:   [31, 2.58],   // 抬右前掌、低頭舔、放下
        walk:    [11, 0.92],   // 走路的一步循環（照 Muybridge 1887 側面連拍量的角度與腳步順序）
        stand:   [8,  0.67],   // 坐 → 站（倒著播就是站 → 坐）
        lie:     [15, 2.50],   // 趴著（前臂平放）、轉頭、尾巴拍地
        liedown: [8,  0.67],   // 坐 → 趴（倒著播就是起來）
        sleep:   [8,  2.88],   // 趴著睡
        /* 2026-10-22 第三版：跳分成跳上、跳下，各自從真貓影片動態捕捉（素材/大廳/scripts/cat2_jump3.py）。
           跳上：蹲 → 前腳先收起來 → 蹬 → 身體往上斜、前腳往前上伸 → 前臂水平搭上去。
           跳下：在邊上往前傾、低頭 → 前腳伸出邊緣 → 後腳往後蹬直 → 身體往下斜 → 前腳先著地。 */
        jumpup:  [8,  0.54],
        jumpdown:[8,  0.54],
        hang:    [8,  0.81],   // 前腳抓著，後腳踢
        land:    [6,  0.36],   // 跳一下（摸牠的時候）
        /* 2026-10-16 第二輪加的待機動作（都從坐姿開始、回到坐姿）。 */
        tilt:    [16, 1.33],   // 歪頭（好奇）
        wash:    [24, 2.00],   // 舔掌、用前掌從耳後抹到臉上
        scratch: [18, 1.50],   // 後腳抓耳朵
        stretch: [30, 2.50],   // 伸懶腰：前腳往前伸、胸口壓低、屁股翹高
        loafdown:[8,  0.67],   // 坐 → 趴成麵包（倒著播就是起來）
        loaf:    [24, 4.00],   // 麵包：前腳收在胸口下，慢慢呼吸
        /* 2026-11-25：照 GB 拍的兩段影片加的待機動作（素材/大廳/scripts/cat2_yawn.py），都從坐姿開始、回到坐姿。 */
        yawn:    [40, 3.33],   // 打哈欠（2026-11-26 第二版，真的嘴：口腔、牙齒、會捲的舌頭）：張一半→張到最大、頭往後仰、閉眼、耳朵往後→闔上→最後舌尖伸出來舔一下
        meerkat: [40, 3.33],   // 後腳站起來張望：上半身立直、前腳收在胸前、尾巴平貼地上撐著，頭往兩邊看
        /* 2026-10-17：主頁的貓從畫面外跑進來、跑去方框邊邊用（Blender 的 nat_run，跟轉場影片裡衝進店的是同一套）。 */
        run:     [8,  0.33],   // 奔跑的一個循環（每秒 3 步，一步往前 0.42m）
        /* 2026-10-22：跳進洞之後在下墜隧道裡、以及從主頁上方掉下來時用。四腳張開、尾巴往上當舵、耳朵往後貼，輕輕划動。 */
        fall:    [8,  0.67]
    };
    /* ★ 2026-11-26 GB：「黑貓每個動作都做太快」。動作檔是照真貓影片的速度做的，但貓在畫面上只有幾十 px，
         同樣的速度看起來像快轉（小東西動得快，眼睛會覺得急）。除了跳、落地、跑、掉、掛這幾個要跟位移
         （拋物線、重力）對上的，全部放慢成 1.45 倍時間。直接改這張表：序列圖的 --dur、等動作做完的計時、
         走路的速度（WALK.px 是用 CAT.walk[1] 算的，腳步跟位移一起變慢，不會滑步）都跟著變；
         3D 貓的動作檔長度沒變，所以 setSprite 另外把同一個倍數寫進 data-spd 給 lobby3d.js。 */
    var SLOW = 1.45, SLOWED = {};
    Object.keys(CAT).forEach(function (n) {
        if (/^(jumpup|jumpdown|land|run|fall|hang)$/.test(n)) return;
        CAT[n] = [CAT[n][0], CAT[n][1] * SLOW]; SLOWED[n] = SLOW;
    });
    /* 2026-11-30：只有 3D 貓會做的 8 個動作（Antigravity 做的 v2.2 cat.glb：招手、喵叫、吐舌、踩奶、
       嚇一跳、扭屁股、翻肚皮、揮爪）。數字是動作檔的秒數，跟 glb 一樣（tests/lobby.mjs 會比）。
       ★ 不放進 CAT：CAT 的每一項都要有 cat-<名字>.webp 序列圖，這 8 個沒有。
         所以只在 3D 貓真的蓋在格子上（is3d）的時候才抽得到；序列圖模式完全不會輪到它們。
       ★ 一樣放慢 1.45 倍（GB：「每個動作都做太快」）；嚇一跳是反射動作，慢了就不像嚇到，不放慢。 */
    var CAT3 = { wave: 2.5, meow: 2, blep: 3, knead: 2.667, startle: 2.333, wiggle: 2.5, roll: 3.5, bat: 2 };
    Object.keys(CAT3).forEach(function (n) {
        if (n === 'startle') return;
        CAT3[n] = CAT3[n] * SLOW; SLOWED[n] = SLOW;
    });
    /* 各品種的動作邏輯（2026-12-02 GB：「不同大小或品種貓有不同的運動邏輯…也不是所有的貓科動物動作都一樣」）。
       數字是 AG #37 的 species_motion_spec.json（照真貓影片：兔猻、獵豹、布偶、緬因、暹羅），欄位：
         ws／rs 畫面上走路／跑步一個動作循環往前走幾公尺（AG #39 量著地的肉球 hand.L/R＋toe.L/R、已乘上畫面大小）
         cr    匍匐的步幅是走路的幾倍（走路動作疊趴姿後腳縮短，約 0.49）
         pd／ph 撲的距離範圍與弧高（公尺）  paw 跳下最後一格前腳尖低於落點幾格  hopR 能跳到多遠的方框（倍數）
         gallop 獵豹衝刺改播 cat_gallop，數字是播放時間倍數
         cad   走路步頻倍數（<1 腿長或身體重，一步比較慢）   run  跑步速度倍數
         wait 坐著發呆時間倍數    roll 趴著時翻肚皮的機率   nap 趴著時睡著的機率
         w     各動作被抽到的權重倍數（0＝這種貓不做，例如獵豹不揣手、不踩奶）
         extra 只有這種貓會做的動作：[名字, 權重, 動作檔秒數]（兔猻把尾巴捲到前腳邊取暖）
       ★ 只在 3D 貓上場時套用：序列圖只有黑貓一種，套了會變成「黑貓走路忽快忽慢」。
       ★ 不滑步的條件：每播完一個動作循環，往前走的距離＝那一個循環裡肉球踩地往後推的距離（ws／rs）。
         步頻只改播放速度：px × cad、播放時間 ÷ cad，一個循環走的距離不變。
       ★ 2026-12-03 GB：「走動的動作重新測量位移距離，跳躍距離也重新計算」。以前走路照 Blender 腳本寫的 0.14m、
         跑步 0.42m——那是單腳往後蹬的距離，沒除以著地時間的比例；量出來真的是 0.227m、1.28m，所以以前腳一直往後滑。 */
    var BREED = {
        black:     { ws: 0.227, cr: 0.49, rs: 1.280, pd: [0.70, 1.01], ph: 0.225, paw: 0.105, hopR: 1.00 },
        white:     { ws: 0.222, cr: 0.49, rs: 1.254, pd: [0.69, 0.99], ph: 0.231, paw: 0.103, hopR: 1.02,
                     cad: 1.02, wait: 1.05, w: { groom: 1.6, wash: 1.5, tilt: 1.3, stretch: 1.2, scratch: 0.7 } },
        yellow:    { ws: 0.227, cr: 0.49, rs: 1.280, pd: [0.68, 0.98], ph: 0.219, paw: 0.105, hopR: 0.98,
                     cad: 0.98, run: 0.98, wait: 1.05, roll: 0.45, nap: 0.55, w: { wave: 1.5, knead: 1.4, stretch: 1.3, blep: 1.3 } },
        orange:    { ws: 0.241, cr: 0.49, rs: 1.357, pd: [0.60, 0.86], ph: 0.181, paw: 0.112, hopR: 0.82,
                     cad: 0.90, run: 0.86, wait: 1.28, roll: 0.58, nap: 0.72, w: { loaf: 1.8, knead: 2.0, lie: 1.6, yawn: 1.6, blep: 1.5, walk: 0.8, crawl: 0.65 } },
        calico:    { ws: 0.222, cr: 0.49, rs: 1.254, pd: [0.72, 1.04], ph: 0.244, paw: 0.103, hopR: 1.08,
                     cad: 1.06, run: 1.08, wait: 0.90, roll: 0.32, nap: 0.45, w: { bat: 1.6, crawl: 1.35, meerkat: 1.35, tilt: 1.4, look: 1.2 } },
        ragdoll:   { ws: 0.254, cr: 0.49, rs: 1.434, pd: [0.55, 0.79], ph: 0.150, paw: 0.118, hopR: 0.72,
                     cad: 0.85, run: 0.80, wait: 1.32, roll: 0.78, nap: 0.78, w: { lie: 2.2, loaf: 1.7, yawn: 1.5, knead: 1.5, groom: 1.3, crawl: 0.35, scratch: 0.5, meerkat: 0.5, bat: 0.55 } },
        siamese:   { ws: 0.229, cr: 0.51, rs: 1.290, pd: [0.86, 1.24], ph: 0.288, paw: 0.107, hopR: 1.22,
                     cad: 1.14, run: 1.18, wait: 0.72, roll: 0.25, nap: 0.35, w: { meow: 3.0, tilt: 2.0, look: 1.5, bat: 1.7, wave: 1.5, walk: 1.4, crawl: 1.4, meerkat: 1.4, loaf: 0.55, lie: 0.65 } },
        mainecoon: { ws: 0.291, cr: 0.51, rs: 1.640, pd: [0.79, 1.14], ph: 0.200, paw: 0.138, hopR: 0.92,
                     cad: 0.82, run: 0.92, wait: 1.15, roll: 0.45, nap: 0.55, w: { stretch: 1.9, walk: 1.4, wave: 1.6, bat: 1.5, groom: 1.3, look: 1.2, crawl: 0.75 } },
        cheetah:   { ws: 0.484, cr: 0.48, rs: 2.130, pd: [1.38, 1.99], ph: 0.275, paw: 0.167, hopR: 1.35, gallop: 0.72,
                     cad: 0.72, run: 1.45, wait: 1.10, roll: 0.08, nap: 0.40, w: { loaf: 0, knead: 0, blep: 0.15, wave: 0.25, bat: 0.35, walk: 1.6, look: 1.5, stretch: 1.4, crawl: 1.2, lie: 1.2, groom: 0.7, meerkat: 0.4 } },
        pallas:    { ws: 0.241, cr: 0.48, rs: 1.350, pd: [0.48, 0.69], ph: 0.131, paw: 0.132, hopR: 0.62,
                     cad: 0.84, run: 0.70, wait: 1.35, roll: 0.18, nap: 0.45, w: { look: 1.35, meerkat: 1.5, crawl: 1.45, loaf: 1.5, blep: 1.3, yawn: 1.2, walk: 0.85, wave: 0.4, bat: 0.4, scratch: 0.6, knead: 0.5 },
                     extra: [['tailwarm', 22, 3.04]] }
    };
    function breedOf(k) { return BREED[k] || BREED.black; }
    Object.keys(BREED).forEach(function (k) { (BREED[k].extra || []).forEach(function (e) { SLOWED[e[0]] = SLOW; }); });   // 跟 CAT3 一樣放慢 1.45 倍
    function durOf(n) {
        if (CAT[n]) return CAT[n][1];
        if (CAT3[n]) return CAT3[n];
        var ex = (breedOf(curCat()).extra || []).filter(function (e) { return e[0] === n; })[0];
        return ex ? ex[2] * SLOW : 1;
    }
    /* 大廳一開就要用到的三個先抓，其他等角落那隻貓要用時才抓（全部約 1.3MB，不該讓每個進站的人都扛）。 */
    var preloaded = {};
    function preload(names) {
        if (C3) return;   // 3D 貓上場之後序列圖就用不到了
        names.forEach(function (n) {
            if (preloaded[n]) return;
            preloaded[n] = new Image(); preloaded[n].src = DIR + 'cat-' + n + '.webp';
        });
    }

    var reduce = !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var touch  = !!(W.matchMedia && W.matchMedia('(pointer: coarse) and (hover: none)').matches);

    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function within(p, ms) { return Promise.race([p, wait(ms)]); }
    function catStays() { try { return localStorage.getItem(CAT_KEY) !== 'away'; } catch (e) { return true; } }
    function signOf(k) { for (var i = 0; i < SIGNS.length; i++) if (SIGNS[i][0] === k) return SIGNS[i]; return null; }

    /* ---- 即時 3D 的貓（2026-10-16 晚）----
       lobby3d.js 是 module，用插 <script type="module"> 的方式載（不寫 import()：
       那是語法，不認得它的舊瀏覽器會連這整支都解析失敗，序列圖貓也跟著沒了）。
       載好之後牠會「跟著」一個序列圖格子：大廳的 .lb-cat，或角落的 #bcCat。
       ★ 只在小黑貓、彰師電子這兩頁載（HOMES）：錯題本、電路、文書三頁的貓掉一下就鑽進次元裂縫，
         為了那兩秒多抓 1.2MB、還跟那一頁自己的載入搶頻寬，不划算——那裡就用序列圖。
       ★ 減少動態、省電模式、沒有 module 支援：不載，序列圖照舊。 */
    var C3 = null, c3want = null, c3started = false;
    /* 這個格子現在是不是真的由 3D 貓在畫（lobby3d.js follow 時加 is3d）。只有 3D 才有的動作要先問這個。 */
    function is3d(e) { return !!(C3 && e && e.classList && e.classList.contains('is3d')); }
    function want3d(e, z) {
        c3want = e ? { e: e, z: z } : null;
        if (!C3) return;
        if (e) C3.follow(e, z); else C3.detach();
    }
    /* 現在用哪一隻（2026-12-02）：主站在設定裡換了會寫 localStorage 的 blackcat-cat，並發 blackcat:cat。
       ★ 序列圖只有黑貓：3D 載不起來（沒有 WebGL2、省電、減少動態）時，不管選哪隻都畫黑貓。 */
    function curCat() { try { return localStorage.getItem('blackcat-cat') || 'black'; } catch (e) { return 'black'; } }
    function load3d() {
        /* 錯題本、電路、文書三頁原本不載 3D（見上面）。但選了別隻貓的人，
           掉進那幾頁的那一下要是黑色序列圖就穿幫了（GB：「掉落的那一隻也要換」），所以那時候也載。 */
        var here = HOMES[PAGE] || (mode === 'arrive' && curCat() !== 'black');
        if (c3started) return;
        if (!here || reduce || H.classList.contains('fx-lite')) { c3settle(); return; }
        c3started = true;
        try {
            var sc = D.createElement('script');
            if (!('noModule' in sc)) { c3settle(); return; }   // 不認得 module 的瀏覽器
            W.addEventListener('blackcat:3d', function () {
                W.__blackcat3d.init(curCat()).then(function (c) {
                    C3 = c;
                    if (c3want && c3want.e.isConnected && !H.classList.contains('fx-lite')) C3.follow(c3want.e, c3want.z);
                    c3settle();
                }, function () { c3settle(); /* 沒有 WebGL2、檔案抓不到：留在序列圖 */ });
            }, { once: true });
            sc.onerror = function () { c3settle(); };
            sc.type = 'module';
            sc.src = DIR + 'lobby3d.js';
            D.head.appendChild(sc);
        } catch (e) { c3settle(); /* 3D 是加分，出任何事都不能拖垮大廳 */ }
    }

    /* 在設定裡換貓：已經有 3D 貓的話，載好新的那隻再把舊的收掉（中間不會空一格）。
       ★ 連按好幾隻時只認最後一隻：載回來的不是現在要的就直接丟掉。 */
    W.addEventListener('blackcat:cat', function () {
        if (!C3 || !W.__blackcat3d) return;
        var want = curCat();
        if (C3.kind === want || (!C3.kind && want === 'black')) return;
        W.__blackcat3d.init(want).then(function (c) {
            if (curCat() !== want || !C3) { c.destroy(); return; }
            var old = C3; C3 = c;
            old.destroy();
            if (c3want && c3want.e.isConnected && !H.classList.contains('fx-lite')) C3.follow(c3want.e, c3want.z);
        }, function () {});
    });

    /* ---- 等 3D 貓的時候：貓咪繞著 logo 跑（2026-12-02，GB 第 5、6 點）----
       大廳要等選到的那隻 3D 貓載好才出現（不然前一兩秒是黑貓序列圖，再「變身」成別隻）；
       下墜進錯題本／電路／文書、而且選的不是黑貓時，也先等 3D 貓再開始掉。等的這段用這個轉圈畫面。
       ★ 貓的剪影跟主站開站畫面（#splash）是同一組路徑（從影片描出來的十格，見 publicnew.html 那段長註解），
         tests/cats.mjs 比對兩邊一字不差。類別名換成 lbs-*：主站同一頁就有 #splash，不能共用 .cat／.cf。
       ★ 最多等 SPIN_MAX：3D 抓不到也不能讓人卡在轉圈畫面。 */
    var SPIN_MAX = 10000;
    var SPIN_SVG = '<svg class="lbs-svg" viewBox="0 0 326 326" width="326" height="326" aria-hidden="true"> <g class="lbs-cat"> <path class="lbs-cf" d="M199.1 35.8L198.9 34.2L195.4 32.2L190 26.6L189.3 24.9L189.8 24.2L194.6 25.8L196.9 24.9L198.2 23.5L198.3 19L196.6 15.2L196.7 12.6L196.1 11.8L194.8 11.2L192.8 11.5L190.1 12.8L186.9 13L180.4 11.8L177.1 12.8L153.2 9.5L150.5 9.8L148.5 9.1L141.7 9.8L139.2 10.4L132 15.4L126.8 18.2L123.8 21.1L124.5 23.7L125.8 24.1L134.6 20.5L139.8 17.2L142 16.4L140.8 19.4L138 21.8L135.4 22.9L130.4 29.6L130.1 31.5L130.9 33L132.6 33.3L134.5 32.4L133.8 34.7L134.1 35.6L137.5 34.8L139.6 32.2L141.7 30.5L144.6 29.5L151.1 25.7L153.5 25L156.2 24.8L164.6 25.8L171.5 27.6L175.1 28L176.7 30.5L177.7 31.1L181 31.4L181.2 29.5L181.6 29.1L184.9 31.5L194 36.7L197.8 37.7L198.5 37.4Z"/> <path class="lbs-cf" d="M124 19.7L124.6 21.8L125.8 22.3L130.9 20.9L143.3 15.3L142.9 18.1L138.1 20.5L136 24.8L133.8 27.6L133.6 28.9L134.9 30.2L134.6 31.8L135 32.3L138.8 31.5L142.2 28.3L149.1 27.3L154.6 24.8L156.9 24.4L163.3 25L166.9 26.1L168.3 26.9L169.4 29.2L172.8 29.4L174.8 28.4L177.3 28.7L182.8 31.2L186.7 31.9L187 30.9L186.2 28L187.3 25L188.2 24.8L195.3 26L197.4 24.9L198.1 22.3L197.5 18.7L196.4 16.9L195.8 17L195.2 16.2L195 13L193.6 12L191.6 12.1L188.5 13.6L185.8 13.8L182 12.4L179.7 12.2L176.7 12.7L166.9 10.2L161.7 9.7L153.4 8L139.9 9.6L132.2 14.2L126.8 16.9L124.5 18.6Z"/> <path class="lbs-cf" d="M123.5 17.8L124 20L124.8 20.8L130.1 20.4L134.7 19.3L144.5 14.9L144.9 17.7L142.4 17.7L141.1 18.9L140.8 24.1L138.4 28L139 30.3L140.3 30.8L144.4 30.2L146.1 26L153.8 25.2L158.5 22.5L161.1 22.9L161.8 24.2L164.1 24.5L165.5 25.4L163.8 28.9L161.9 31.5L161.6 32.4L162.1 32.7L166.1 32.4L171.1 27.5L172.4 26.8L173.6 27.4L176.6 31.8L180.2 32.4L179.9 28.4L184.1 24.8L187.2 24.3L194.2 25.7L196.5 24.6L197.2 22.5L196.7 18.4L195.6 16.5L194.9 16.5L194.2 15.5L194.1 12.7L193.1 11.7L190.9 11.6L187.9 13.1L184.6 13.4L180.3 11.9L176 11.7L167.3 8.5L161.4 7.8L158.7 6.9L146.2 7.8L140.5 10L133.6 13.6L125.9 15.8L124.1 16.9Z"/> <path class="lbs-cf" d="M123.1 16.7L123.4 18.6L124.2 19.4L132.3 20.4L137.2 19.5L146 15.4L147.7 19.1L145.8 20.1L145.5 21.5L147.4 26.8L148.6 28.4L152.5 28.1L153 24.4L159.4 21.5L159.9 21.7L160.1 23.4L163 23.1L165.4 24.1L165.6 25L164.4 27.8L161.5 28.7L160.3 29.8L160.4 31.8L161.8 32.7L166.2 32.6L168.3 30.4L171.1 30.3L174.4 26.3L179 25.8L185.1 22.6L193.9 23.7L195.5 22.7L196.1 20.4L195.6 16.9L194.5 14.8L193.8 15L193.1 14L193 11.2L192 10.2L189.7 10.1L186.1 11.8L181.3 11.8L175.6 10.3L172.4 8L164.1 5.4L158.3 5.5L155.7 6.2L152.6 5.8L150.8 7.1L146.3 8.7L135.7 13.8L131.6 15L125.7 15L123.6 15.8Z"/> <path class="lbs-cf" d="M122.9 16.7L123.3 18.6L124 19.4L133 21.5L139.2 20L146.9 16.4L148.8 19.1L151.9 21.5L152.2 23.3L151 25.6L151.8 27.3L158.7 31.1L165 31.4L166.7 30.5L171.9 29.8L172.9 28.4L173.8 24.4L179.3 24.8L182.8 22.3L185.7 21.1L191.9 22.3L193.2 22.2L194.9 21.2L195.6 18.6L195.1 15.4L193.2 12.6L193.1 9.8L192.4 8.9L189.7 8.7L186.3 10.4L180 10.9L175.5 9.6L173.4 7.2L166.8 4.4L155.5 4.7L151.4 6.5L144.1 11L136.4 15L132 16.1L127.3 15.2L125.1 15.2L123.4 15.8Z"/> <path class="lbs-cf" d="M123.2 18.1L123.5 19.5L124.4 20.4L129.2 22.3L133.8 23.1L138.7 22.2L147.3 17.9L149.8 20.9L154.7 23.8L156.9 29L158.7 29.7L163.7 32.8L167.2 33L170.4 30.3L171.6 28.4L172.8 29.8L176 30.1L177.1 29.8L178.4 28.3L178.6 25.4L180.7 24.7L185.5 20.5L192.3 21.4L194.2 20.8L195 19.9L195.5 17.4L195 14.2L193.1 11.3L193.3 8.7L192.3 7.7L190 7.7L186.6 9.3L179.1 10.4L175.5 9.4L172.2 6.6L167.1 4.5L157.9 4.6L152.2 7L147.1 10.9L136.4 16.9L131.9 17.6L126.9 16.2L125 16.2L123.7 16.7Z"/> <path class="lbs-cf" d="M195.9 17.6L195.2 14.1L193.9 12L193.2 12.8L192.6 12.1L192.3 9L191.2 8L188.9 7.9L185.9 9.5L179.1 10.7L175.5 10L172.6 8L167 5.8L158.8 5.8L150.9 8.8L147.8 11.6L142.6 15.1L137.1 18.1L132 18.9L127.4 17.4L125.1 17.3L123.8 17.8L123.3 18.9L124.2 21.3L128.9 23.5L133.3 24.5L138.9 23.5L146.9 19.6L149.4 22.8L153.3 25.4L153.4 31L154.2 32.1L155.3 32.5L158.6 32.2L158.1 30.8L159.3 28.2L160.4 29.6L162.6 30.9L167.9 31.1L167.8 30.6L165.5 28.5L165.1 25.6L165.6 24.3L168.4 24.9L168.7 22.3L169.3 21.8L170.3 22.3L171 23.8L171.1 26.6L172.3 28.2L171.3 29.1L171.9 30.2L176.2 30.4L177.2 29.2L178.3 26.3L180.9 28.7L184.6 29.4L184.9 27.7L183.3 23.9L184.5 21.9L186.5 20.5L192.7 21.6L194.3 21.2L195.4 20.1Z"/> <path class="lbs-cf" d="M196.9 18.3L196.2 14.7L195 12.8L194.2 13.3L193.5 12.5L193.3 9.5L191.8 8.4L189.8 8.5L186.5 10.1L181.4 10.8L179.6 10.4L175.1 10.6L166.2 8L161.7 7.9L155.8 8.6L151 10.2L141.6 16.6L136.5 19.2L131.6 20.1L127.4 18.7L125.1 18.5L123.7 19L123.1 20.1L123.6 22L124.3 22.8L128.6 24.8L133 25.7L138.8 24.6L145.6 21.4L147 24.9L146.3 26.6L144.5 28.6L144.3 29.7L144.7 31.1L145.8 31.9L149.8 31.4L155.1 28.4L157.2 29.6L160.8 29.5L163.1 24.3L164.1 23.9L173.1 25.4L179 28.9L179.9 30.2L183 30.7L184.3 29.8L187.1 31.5L190.7 32.3L191.2 32L191.2 31.1L189.7 27.7L188.6 26.4L185.6 24.2L185.4 23.1L186.6 21.5L187.5 21.1L190 21.6L192.3 22.7L195.5 21.8L196.5 20.6Z"/> <path class="lbs-cf" d="M197.7 17.3L196.2 13.8L195.8 13.6L195.3 14.4L194.5 13.4L194.3 10.3L192.8 9.4L191 9.5L187.4 11.1L179.3 11L176.6 11.6L165.8 10.1L156.4 9.9L151.8 10.5L146.2 12.7L134.2 19.2L131.3 19.9L124.5 19.8L123.4 20.6L123 21.9L123.5 23.4L124.4 24.1L128.5 25.2L132.3 25.4L136 24.7L142.2 22.2L141.7 23.6L138 27.2L138.6 31.4L139.2 32.2L145 31.1L148.9 29.5L148.5 31.9L152 31.6L159.5 26.3L166.5 26.2L175.5 27.2L181.3 30L185.2 31.1L186.5 32.3L189 33L191.9 35.4L195.3 36.2L196.2 34.8L195.9 33L194.6 32L192.1 28.7L189.8 27.6L187.6 25.6L187.3 23.9L187.7 22.6L188.5 22.2L193.1 23.7L196.3 23.1L197.7 21.2Z"/> <path class="lbs-cf" d="M198.6 18.4L198.2 17.1L196.5 14.3L196.4 11.5L194.9 10.4L193.1 10.5L189.5 12.1L185.2 12.3L180.2 11.5L177 12.4L167.5 11.2L152.8 10.1L146.5 10.9L144.2 11.7L133.5 18.1L125.4 20.2L123.8 21.3L123.3 22.5L123.8 24.1L124.6 24.8L130.1 24.3L133.7 23.4L141.1 19.8L140.1 21.5L135.9 25.1L132.3 33.5L132.4 34.1L135.8 33.3L140 30.7L141.5 31.8L145.4 31.2L151.1 28.5L154 26.1L156.8 25.3L164.6 25.9L172.2 27.7L179.5 28.6L184.4 31.6L186.6 33.4L190.9 34L193.2 35.6L196.7 36.5L197.5 35.6L197.3 33.6L193.5 29.2L189.2 25.7L188.7 24.1L189.5 23.3L194.1 25L196.7 24.4L198.5 22.2Z"/> </g> </svg>';
    var spinEl = null;
    function showSpin() {
        if (spinEl || !D.body) return;
        spinEl = el('div', 'lbs');
        spinEl.id = 'lbSpin';
        spinEl.setAttribute('role', 'status');
        spinEl.setAttribute('aria-label', '載入中');
        var st = el('div', 'lbs-stage', spinEl);
        var logo = el('img', 'lbs-logo', st);
        logo.alt = ''; logo.src = DIR + (PAGE === 'ncue' ? '../logoncueee.webp' : '../logomain.webp');
        var orb = el('div', 'lbs-orbit', st);
        orb.innerHTML = SPIN_SVG;
        D.body.appendChild(spinEl);
        H.classList.add('lb-wait');
    }
    function hideSpin() {
        H.classList.remove('lb-wait');
        if (!spinEl) return;
        var e = spinEl; spinEl = null;
        e.classList.add('out');
        setTimeout(function () { if (e.parentNode) e.parentNode.removeChild(e); }, 400);
    }
    /* 3D 貓「有結果了」（載好、或確定不載／載不起來）。 */
    var c3settle, c3settled = new Promise(function (r) { c3settle = r; });
    function waitReady(extra) {
        return Promise.race([
            Promise.all([c3settled].concat(extra || [])),
            new Promise(function (r) { setTimeout(r, SPIN_MAX); })
        ]);
    }

    /* ---- 這一頁「載好了」是什麼時候 ----
       主站與彰師電子：載入畫面收掉的那一刻（hideSplash 會發 blackcat:ready）。
       那是「登入跑完、首頁資料有回音」，比 load 事件更接近使用者說的「內容載好」。
       其他三頁沒有那套，用 load。 */
    var readyP = new Promise(function (res) {
        if (PAGE === 'cat' || PAGE === 'ncue') {
            if (W.__blackcatReady) res();
            else W.addEventListener('blackcat:ready', function () { res(); }, { once: true });
        } else if (D.readyState === 'complete') res();
        else W.addEventListener('load', function () { res(); }, { once: true });
    });

    /* ---- 這次要不要出現 ---- */
    function readHand() {
        try {
            var raw = sessionStorage.getItem(HAND_KEY);
            if (!raw) return null;
            sessionStorage.removeItem(HAND_KEY);   // 只能用一次：重新整理不該再演一遍
            var h = JSON.parse(raw);
            return (h && Date.now() - h.at < 20000) ? h : null;
        } catch (e) { return null; }
    }
    /* 「只有首頁出現」的意思是：**從外面**打開首頁。
       站內走回首頁（logo 選單點小黑貓）、重新整理（手機下拉刷新）、上一頁，
       都不是「進站」，每次都演一遍只會擋路。 */
    function wantLobby() {
        var q;
        try { q = new URLSearchParams(location.search); } catch (e) { return false; }
        if (q.has('lobby')) return true;          // 測試用：強制出現
        if (q.has('nolobby')) return false;
        var keys = []; q.forEach(function (v, k) { keys.push(k); });
        /* 網址帶了別的參數或 #，代表是某個流程跳回來的（Google 登入走 #、通知帶參數），
           那個流程要的是首頁本身。只放行 nosky（關背景天際線的除錯參數）。 */
        if (keys.some(function (k) { return k !== 'nosky'; })) return false;
        if (location.hash && location.hash !== '#') return false;
        try {
            var nav = performance.getEntriesByType('navigation')[0];
            if (nav && (nav.type === 'reload' || nav.type === 'back_forward')) return false;
        } catch (e) {}
        try {
            if (D.referrer) {
                var ref = new URL(D.referrer);
                if (ref.origin === location.origin) return false;
                /* Google 登入的第一條路（整頁跳去 firebaseapp 再跳回來）網址是乾淨的，
                   只能從「從哪裡來」認出它。 */
                /* ★ 只認登入那兩個主機。寫成 google.com 整個網域的話，從 Google 搜尋點進來的人
                     也會被當成「登入跳回來」，第一次來的人反而看不到大廳（tests/lobby.mjs 第一條）。 */
                if (ref.hostname === 'accounts.google.com' || /\.firebaseapp\.com$/.test(ref.hostname)) return false;
            }
        } catch (e) {}
        return true;
    }

    /* ---- 整站要先登入（2026-12-02，GB：「要先登入才能使用，登出返回登入大廳」）----
       這支比 Firebase 早跑，不知道誰登入了，只能讀主站寫的一格：`blackcat-authed`（'1' 已登入）。
       ★ 這一格只是「要不要擋」的提示，不是安全界線：資料本來就由 firestore.rules 擋。
         所以它過期了也不會漏資料，最多是「已登入卻被送回大廳一次」或反過來——主站一跑完登入就會改正它。
       ★ 自動化測試（navigator.webdriver）不擋，否則每一支開頁面的測試都會被送回大廳；
         要測擋人那一段的加 ?gate。 */
    var AUTH_KEY = 'blackcat-authed';
    function authed() { try { return localStorage.getItem(AUTH_KEY) === '1'; } catch (e) { return true; } }
    var gateOn = (function () {
        try { if (new URLSearchParams(location.search).has('gate')) return true; } catch (e) {}
        return !(W.navigator && W.navigator.webdriver);
    })();
    /* 主站以外的三頁（錯題本、電路、文書）：沒登入就送回主站的大廳。
       ★ 用 replace：上一頁不該回到一頁進不去的地方，按了又被送回來。 */
    var MAIN_URL = PAGE === 'ncue' ? 'ncue.html' : './';
    /* ★ 例外（2026-12-02 GB：「分享連結開放唯讀」）：電路小黑貓帶 ?c= 的分享連結，沒登入也能看、能按模擬。
         模擬器本來就分得清訪客（存檔路徑 PU() 對訪客是 null、AI 講解要登入的 token），
         所以這裡只是不送走，再在上面掛一條「登入才能存檔、用 AI 講解」的提示。
         理由：同學把電路傳給別校的人，對方第一眼看到的是登入牆的話，多半就關掉了。 */
    var shareView = PAGE === 'spice' && (function () { try { return new URLSearchParams(location.search).has('c'); } catch (e) { return false; } })();
    if (gateOn && !authed() && shareView) {
        var showShareBar = function () {
            if (!D.body || D.getElementById('lbShareBar')) return;
            var bar = el('div', 'lb-sharebar');
            bar.id = 'lbShareBar';
            bar.setAttribute('role', 'status');
            var t = el('span', '', bar);
            t.textContent = '這是別人分享的電路：沒登入也能看、能跑模擬。要存檔或用 AI 講解，請先登入。';
            var b = el('button', 'lb-sharebar-btn', bar); b.type = 'button'; b.textContent = '登入';
            b.addEventListener('click', function () {
                try { sessionStorage.setItem('blackcat-return', location.pathname.split('/').pop() + location.search + location.hash); } catch (e) {}
                location.href = MAIN_URL + '?lobby';
            });
            var x = el('button', 'lb-sharebar-x', bar); x.type = 'button'; x.setAttribute('aria-label', '關閉'); x.textContent = '×';
            x.addEventListener('click', function () { bar.remove(); });
            D.body.appendChild(bar);
        };
        try { if (D.body) showShareBar(); else D.addEventListener('DOMContentLoaded', showShareBar); } catch (e) {}
    } else if (gateOn && !authed() && PAGE && PAGE !== 'cat' && PAGE !== 'ncue') {
        /* ★ 記住原本要去哪：同學傳來的電路分享連結（blackcatspice.html?c=…）被送回大廳之後，
             登入完要能回到那個電路，不然連結裡的電路就丟了（主站 noteGate 讀這一格）。 */
        try { sessionStorage.setItem('blackcat-return', location.pathname.split('/').pop() + location.search + location.hash); } catch (e) {}
        try { location.replace(MAIN_URL + '?lobby'); } catch (e) {}
        return;
    }

    var hand = readHand();
    var mode = 'none';
    var gated = false;   // 這一次大廳是因為「還沒登入」才出現的
    if (hand && hand.to === PAGE && signOf(PAGE)) mode = 'arrive';
    else if (PAGE === 'cat' && wantLobby()) mode = 'lobby';
    /* 主站（小黑貓、彰師電子）沒登入：一律停在大廳，連重新整理、從站內連回來也一樣。
       ★ 彰師電子也走這條：兩個產品共用同一個登入，大廳就是入口。 */
    if (mode === 'none' && gateOn && !authed() && (PAGE === 'cat' || PAGE === 'ncue')) { mode = 'lobby'; gated = true; }

    /* ---- 已登入的老用戶跳過大廳，直接回上次那個子站（2026-12-02 GB）----
       每次從外面打開都要在大廳跳一次洞，過場大約 5 秒。登入過、而且有「上次」的人直接送過去；
       想回大廳從左上 logo 選單的「大廳」（./?lobby）。
       ★ 不跳的情況：沒登入（要在大廳登入）、網址帶 ?lobby（明說要大廳）、從沒選過（第一次來先看大廳）、
         上次是電腦限定的子站而現在是觸控裝置（送過去只會看到「用電腦開」）。
       ★ 「上次」記在 localStorage 的 blackcat-last：跳洞時記一次，每一頁正常打開時也記一次。 */
    var LAST_KEY = 'blackcat-last';
    function remember(k) { try { localStorage.setItem(LAST_KEY, k); } catch (e) {} }
    var forceLobby = (function () { try { return new URLSearchParams(location.search).has('lobby'); } catch (e) { return false; } })();
    if (mode === 'lobby' && !gated && !forceLobby && (!gateOn || authed())) {
        var last = null;
        try { last = localStorage.getItem(LAST_KEY); } catch (e) {}
        var sg = null;
        for (var si = 0; si < SIGNS.length; si++) if (SIGNS[si][0] === last) sg = SIGNS[si];
        if (sg && !(sg[3] && touch)) {
            mode = 'none';
            if (sg[0] !== PAGE) { try { location.replace(sg[2]); } catch (e) {} return; }
        }
    }
    if (mode !== 'lobby' && PAGE) remember(PAGE);

    /* ======================================================
     * 大廳本體
     * ====================================================== */
    var root, half, scene, hud, catEl, bgImg, lay, picked = false, done = false;
    var signEls = {};

    function pickLayout() { return W.innerWidth >= W.innerHeight ? 'wide' : 'tall'; }

    function whenBody(fn) {
        if (D.body) return fn();
        var mo = new MutationObserver(function () { if (D.body) { mo.disconnect(); fn(); } });
        mo.observe(H, { childList: true });
    }

    function el(tag, cls, parent) {
        var e = D.createElement(tag);
        if (cls) e.className = cls;
        if (parent) parent.appendChild(e);
        return e;
    }

    var spriteSeq = 0;
    /* 2026-11-26：主頁那隻貓的新動作沒有自己的序列圖，3D 貓是現場拼出來的（lobby3d.js 的 CLIP／POSE）；
       萬一 3D 沒上場（不支援 WebGL2），序列圖就借這幾張。data-sprite 還是寫原本的名字，3D 那邊才認得。 */
    var ALIAS = { crawl: 'walk', crouch: 'loaf', pounce: 'jumpdown', held: 'hang' };
    function setSprite(e, name, once, reverse, spd) {
        var src = ALIAS[name] || name, a = CAT[src], img = src;
        if (!a && CAT3[src]) { img = 'idle'; a = [CAT.idle[0], CAT3[src]]; }   // 只有 3D 的動作：底下的序列圖墊坐姿
        if (!a) { img = 'idle'; a = [CAT.idle[0], durOf(src)]; }               // 品種專屬的動作（BREED.extra）：一樣墊坐姿
        spd = spd || 1;     // 播放時間的倍數（>1 是慢一點）；3D 貓也照這個速度播
        e.style.backgroundImage = 'url(' + DIR + 'cat-' + img + '.webp)';
        e.style.setProperty('--frames', a[0]);
        e.style.setProperty('--dur', (a[1] * spd).toFixed(3) + 's');
        var sp3 = spd * (SLOWED[src] || 1);   // 3D 的動作檔是原速，要乘上 SLOW 才跟序列圖、計時對得上
        e.dataset.spd = sp3 === 1 ? '' : sp3.toFixed(3);
        e.classList.toggle('once', !!once);
        e.classList.toggle('rev', !!reverse);
        e.classList.toggle('hang', src === 'hang');
        /* 給 3D 貓看的：現在播哪個、播一次還是循環、倒著播嗎；t 每次都不同，
           同一個動作重播（例如連摸兩下）3D 那邊也認得出「要從頭來」。 */
        e.dataset.sprite = name;
        e.dataset.once = once ? '1' : '';
        e.dataset.rev = reverse ? '1' : '';
        e.dataset.t = String(++spriteSeq);
        e.dataset.face = '';   // 換動作就回到那個動作預設的朝向（runTo／jumpIn 會再蓋掉）
        /* 換了序列圖要從第一格重來：把動畫拿掉、讓瀏覽器量一次版面、再放回去。 */
        e.style.animationName = 'none';
        void e.offsetWidth;
        e.style.animationName = '';
    }

    /* 收掉整個大廳（不管成功或放棄都走這裡），把畫面還給底下那一頁。 */
    function finish() {
        if (done) return;
        done = true;
        hideSpin();
        if (root && root.parentNode) root.parentNode.removeChild(root);
        if (c3want && c3want.e === catEl) want3d(null);
        H.classList.remove('lobby-on', 'lobby-built');
        H.style.removeProperty('--lb-bg');
        W.removeEventListener('resize', layout);
    }

    /* 放棄大廳（背景圖抓不到、卡太久）：直接把畫面還給底下那一頁，貓照常出來。 */
    function abort() {
        finish();
        if (HOMES[PAGE]) readyP.then(function () { Companion.spawn(false); });
    }
    /* 保險絲：選了之後不管哪裡卡住，最多 30 秒一定把畫面還給使用者。
       永遠停在一條街上比看到還沒載完的頁面更糟。
       ★ 只在「選了之後」才點：還沒選的時候使用者想在街上看多久都可以。 */
    function arm() { setTimeout(function () { if (!done) abort(); }, 30000); }

    function start() {
        load3d();
        lay = pickLayout();
        /* 交棒過來的那一頁一開始就是隧道裡（下墜影片的第一格），不是街上。 */
        H.style.setProperty('--lb-bg', bgUrl(mode === 'arrive' ? fallPoster(hand && hand.lay) : DIR + SCENE[lay].src));
        H.classList.add('lobby-on');
        whenBody(build);
    }

    function build() {
        root = el('div');
        root.id = 'lobby';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', '選一個洞跳下去');
        half = el('div', 'lb-half', root);
        scene = el('div', 'lb-scene', half);

        bgImg = el('img', 'lb-bg', scene);
        bgImg.alt = '';
        bgImg.decoding = 'async';
        /* 背景圖抓不到（離線又沒進過快取）就直接放棄大廳：一條黑漆漆、只有字的街比沒有大廳更像壞掉。
           ★ 交棒過來的那一頁不看街景（直接是隧道），所以不用等它。 */
        if (mode !== 'arrive') { bgImg.onerror = abort; bgImg.src = DIR + SCENE[lay].src; }

        var rainCv = mode !== 'arrive' ? el('canvas', 'lb-rain', scene) : null;   // 雨（rainStart，layout 之後才開始）
        if (mode !== 'arrive') noiseTile();

        if (mode !== 'arrive') SIGNS.forEach(function (s) {
            var k = s[0], off = s[3] && touch;
            /* 洞：一顆橢圓的按鈕蓋在路面的洞口上；字：浮在洞口正上方的全息投影（2026-10-22 第五版，拿掉了看板）。
               兩個都點得到，hover／focus 時一起亮。 */
            /* 訊號干擾只在洞口裡面：.lb-gz 就是洞口那塊橢圓，裡面有掃描線、跟蹤帶、雜訊顆粒（.lb-gn）和六條切片
               （切片的背景是同一張圖、對齊到原位；s0／s1 是 RGB 分離的洋紅與青）。 */
            var gz = el('div', 'lb-gz', scene), gs = [];
            for (var gi = 0; gi < 6; gi++) gs.push(el('div', 'lb-slice s' + gi, gz));
            el('div', 'lb-gn', gz);
            var hole = el('button', 'lb-hole' + (s[3] ? ' desk-only' : ''), scene);
            hole.type = 'button';
            hole.dataset.k = k;
            hole.style.setProperty('--c', s[4]);
            hole.setAttribute('aria-label', '跳進' + s[1]);
            var board = el('div', 'lb-label' + (s[3] ? ' desk-only' : ''), scene);
            board.style.setProperty('--c', s[4]);
            board.setAttribute('aria-hidden', 'true');
            var nm = el('span', 'lb-name', board); nm.textContent = s[1]; nm.dataset.t = s[1];
            if (s[3]) el('span', 'lb-off', board).textContent = '用電腦開';
            if (off) { hole.disabled = true; hole.setAttribute('aria-disabled', 'true'); }
            var go = function () { pick(k); };
            hole.addEventListener('click', go);
            if (!off) board.addEventListener('click', go);
            var hot = function (on) { hole.classList.toggle('hot', on); board.classList.toggle('hot', on); };
            [hole, board].forEach(function (e) {
                e.addEventListener('pointerenter', function () { hot(true); if (k !== PAGE) prefetch(s[2]); });
                e.addEventListener('pointerleave', function () { hot(false); });
            });
            hole.addEventListener('focus', function () { hot(true); });
            hole.addEventListener('blur', function () { hot(false); });
            signEls[k] = { hole: hole, board: board, gz: gz, gs: gs };
        });

        if (mode === 'lobby') glitch();   // 洞的訊號干擾

        catEl = el('div', 'lb-cat', scene);
        preload(['idle', 'run', 'jumpdown', 'fall']);
        if (mode !== 'arrive') { var pi = new Image(); pi.src = fallPoster(); }   // 下墜第一格先抓起來
        /* 影片也先抓（2026-11-16）：以前等到點了洞才開始抓，貓跑過去＋跳進去只有一秒半到兩秒半，
           網路慢的時候隧道一開始是不會動的那張圖。街景出來 1.5 秒後就開始（讓街景和貓先下載完）。
           減少動態的人不會看到隧道、開了省流量的人別替他先花：這兩種不抓。 */
        if (mode === 'lobby' && !reduce) {
            probeAv1();
            var nv = W.navigator;
            if (!(nv && nv.connection && nv.connection.saveData)) setTimeout(function () { if (!done && !picked) { fallVideo(); memPreload(); } }, 1500);
        }
        setSprite(catEl, mode === 'arrive' ? 'fall' : 'idle');
        /* 下墜進來（arrive）原本只用序列圖；選了別隻貓的人也要用 3D，不然掉下來的是黑貓（2026-12-02）。 */
        if (mode !== 'arrive' || curCat() !== 'black') want3d(catEl, 2147483002);   // 比整個大廳（2147483001）高一層
        if (mode === 'lobby' && !reduce) streetLife();

        hud = el('div', 'lb-hud', root);
        hud.textContent = mode === 'arrive' ? '下墜中' : '選一個洞跳下去';
        if (mode === 'lobby') buildActs();

        D.body.appendChild(root);
        H.classList.add('lobby-built');
        layout();
        W.addEventListener('resize', layout);
        if (rainCv && !reduce) rainStart(rainCv);

        /* ★ 不主動把焦點放到洞上：開站時的程式聚焦在 Chrome 會被當成鍵盤焦點，第一個洞一進來就套著一圈虛線框。 */
        if (mode === 'arrive') {
            /* 選的不是黑貓：等那隻 3D 貓到了再開始掉（等的時候轉圈）。黑貓用序列圖，不用等。 */
            if (curCat() !== 'black' && c3started) { showSpin(); waitReady().then(function () { hideSpin(); arrive(PAGE); }); }
            else arrive(PAGE);
        } else if (mode === 'lobby') {
            /* 大廳：街景圖跟 3D 貓都到了才露臉（GB：「載入大廳時使用貓咪轉圈圈」）。 */
            var bgP = new Promise(function (r) { if (bgImg.complete && bgImg.naturalWidth) r(); else { bgImg.addEventListener('load', r, { once: true }); bgImg.addEventListener('error', r, { once: true }); } });
            showSpin();
            waitReady([bgP]).then(hideSpin);
        }
    }

    /* 訊號干擾（只在洞口裡面，2026-10-22 第二版）：
       一直都有：細掃描線、一條慢慢往下捲的「跟蹤帶」（像錄影帶）、雜訊顆粒——都只在洞口的橢圓裡（.lb-gz 就是洞口，遮罩邊緣在洞緣以內）。
       不時：
         · 大閃：每 1.4～3.4 秒挑一個洞，約 0.3 秒內換四次切片（每次位置、粗細、錯開量都不同），洋紅與青兩條同一位置往反方向錯開＝RGB 分離。
         · 小閃：中間穿插一條細切片閃 70ms，比較常出現、很輕。
       錯開量照洞的寬度算（遠的洞小、近的洞大），不會因為螢幕大小而顯得太猛或看不到。
       上面的浮字不跟著閃（干擾只在洞裡）。減少動態、省電模式都不閃（每次輪到時才檢查，中途切換也跟得上）。 */
    function glitchBurst(o, steps, small) {
        var w = o.gz.offsetWidth || 100, n = 0;
        (function step() {
            if (done || n++ >= steps) {
                o.gz.classList.remove('glitching', 'tiny');
                o.gs.forEach(function (e) { e.style.clipPath = ''; e.style.transform = ''; });
                return;
            }
            var y0 = 8 + Math.random() * 74;
            o.gs.forEach(function (e, i) {
                if (small && i > 0) { e.style.clipPath = 'inset(100% 0 0 0)'; return; }
                // s0／s1 是同一條帶子的洋紅、青兩份（RGB 分離），其他各自隨機
                var y = i < 2 ? y0 : 6 + Math.random() * 82, h = small ? 1 + Math.random() * 2.5 : (i < 2 ? 2 + Math.random() * 7 : 0.8 + Math.random() * 5);
                var dx = (small ? 0.015 : 0.02 + Math.random() * 0.07) * w * (i === 1 ? 1 : i === 0 ? -1 : (Math.random() < 0.5 ? -1 : 1));
                e.style.clipPath = 'inset(' + y.toFixed(1) + '% 0 ' + Math.max(0, 100 - y - h).toFixed(1) + '% 0)';
                e.style.transform = 'translateX(' + dx.toFixed(1) + 'px)';
            });
            o.gz.classList.add('glitching');
            o.gz.classList.toggle('tiny', !!small);
            setTimeout(step, small ? 70 : 55 + Math.random() * 40);
        })();
    }
    function glitch() {
        setTimeout(function () {
            if (done || picked || !root) return;
            if (!reduce && !H.classList.contains('fx-lite')) {
                var ks = Object.keys(signEls), o = signEls[ks[Math.floor(Math.random() * ks.length)]];
                if (o && o.gz && !o.gz.classList.contains('glitching')) {
                    if (Math.random() < 0.45) glitchBurst(o, 4 + Math.floor(Math.random() * 2), false);
                    else glitchBurst(o, 1, true);
                }
            }
            glitch();
        }, 700 + Math.random() * 1500);
    }

    /* 雜訊顆粒：一張 96px 的灰階雜訊，產生一次、存成 #lobby 的 --lb-noise，洞裡的 .lb-gn 拿來鋪。 */
    function noiseTile() {
        try {
            var c = D.createElement('canvas'); c.width = c.height = 96;
            var x = c.getContext && c.getContext('2d'); if (!x) return;
            var im = x.createImageData(96, 96), p = im.data;
            for (var q = 0; q < p.length; q += 4) { var v = Math.random() * 255; p[q] = p[q + 1] = p[q + 2] = v; p[q + 3] = 255; }
            x.putImageData(im, 0, 0);
            root.style.setProperty('--lb-noise', 'url(' + c.toDataURL() + ')');
        } catch (e) {}
    }

    /* ---- 雨（2026-10-22 第二版：用 canvas 一滴一滴畫，取代兩層斜線）----
       第一版是兩層固定間距的斜線往下流，一眼就看得出是同一張花紋在重複。這一版每一滴是真的「在空中某個高度往下掉」：
       ★ 透視：鏡頭從高處往下看，垂直往下掉的東西在畫面上會朝同一個點（天底點 V）收過去，不是平行往下。
         V 用場景表算：每個洞的 c（洞中心）與 t（洞中心正上方 1m）連成一條「垂直線」，五條線的交點就是 V（最小平方）。
         同一條線上，高度 h 的點投影在 V + (g − V)·Hc/(Hc − h)，Hc 是「鏡頭的等效高度」，也從 t 量出來。
       ★ 遠近：雨滴越高（越靠近鏡頭）越粗、越亮、拖得越長；落地時在柏油上濺出一圈漣漪，
         漣漪是被透視壓扁的橢圓（扁的比例取洞口的長寬比，洞是圓的），大小照當地「一公尺幾 px」。
       ★ 掉進洞裡的雨不會在地面濺漣漪。
       省電、減少動態：不畫（每 30 格檢查一次，中途切換也跟得上）。掉進洞之後（.falling）也停。 */
    function rainGeo() {
        var S = SCENE[lay], m = mapper(), hs = [];
        Object.keys(S.holes).forEach(function (k) {
            var p = S.holes[k], c = m.p(p.c), t = m.p(p.t), l = m.p(p.l), r = m.p(p.r), n = m.p(p.n), f = m.p(p.f);
            hs.push({ c: c, u: [t[0] - c[0], t[1] - c[1]], rx: (r[0] - l[0]) / 2, ry: (n[1] - f[1]) / 2,
                      ppm: p.h * m.ih / 0.8, asp: (n[1] - f[1]) / Math.max(1, r[0] - l[0]) });
        });
        // 天底點：Σ(I − d dᵀ) V = Σ(I − d dᵀ) c
        var a = 0, b = 0, d = 0, ex = 0, ey = 0;
        hs.forEach(function (h) {
            var L = Math.hypot(h.u[0], h.u[1]) || 1, dx = h.u[0] / L, dy = h.u[1] / L;
            var m00 = 1 - dx * dx, m01 = -dx * dy, m11 = 1 - dy * dy;
            a += m00; b += m01; d += m11; ex += m00 * h.c[0] + m01 * h.c[1]; ey += m01 * h.c[0] + m11 * h.c[1];
        });
        var det = a * d - b * b, V;
        if (Math.abs(det) > 1e-6) V = [(d * ex - b * ey) / det, (a * ey - b * ex) / det];
        if (!V || !isFinite(V[0]) || V[1] < W.innerHeight * 0.3) V = [W.innerWidth / 2, W.innerHeight * 6];   // 線幾乎平行：當成很遠
        hs.forEach(function (h) {
            var cv = Math.hypot(h.c[0] - V[0], h.c[1] - V[1]) || 1, k = Math.hypot(h.u[0], h.u[1]) / cv;   // t = V + (c − V)(1 + k)
            h.Hc = Math.max(2.5, (1 + k) / k);   // 1 + k = Hc / (Hc − 1)
        });
        hs.sort(function (p, q) { return p.c[1] - q.c[1]; });
        // 依畫面高度在洞與洞之間內插（超出範圍就用最近那個洞的值）
        function at(y, key) {
            if (y <= hs[0].c[1]) return hs[0][key];
            for (var i = 1; i < hs.length; i++) if (y <= hs[i].c[1]) {
                var u = (y - hs[i - 1].c[1]) / (hs[i].c[1] - hs[i - 1].c[1] || 1);
                return hs[i - 1][key] + (hs[i][key] - hs[i - 1][key]) * u;
            }
            var z = hs[hs.length - 1], y0 = hs[hs.length - 2] || z;
            // 比最近的洞還靠近鏡頭：ppm 照趨勢外插（越近越大），其他維持
            if (key === 'ppm' && z.c[1] > y0.c[1]) return z.ppm * Math.min(2.2, 1 + (y - z.c[1]) / (z.c[1] - y0.c[1] || 1) * (z.ppm / y0.ppm - 1));
            return z[key];
        }
        function inHole(x, y) {
            for (var i = 0; i < hs.length; i++) {
                var h = hs[i], qx = (x - h.c[0]) / h.rx, qy = (y - h.c[1]) / h.ry;
                if (qx * qx + qy * qy < 0.9) return true;
            }
            return false;
        }
        return { V: V, at: at, inHole: inHole };
    }
    function rainStart(cv) {
        var ctx = cv && cv.getContext && cv.getContext('2d');
        if (!ctx || !W.requestAnimationFrame) return;
        var G = null, drops = [], rips = [], dpr = 1, vw = 0, vh = 0, frame = 0, off = false, last = 0;
        var WIND = 0.7, SPEED = 8.5, SHUTTER = 0.03;   // 風 m/s、雨滴終端速度 m/s、「快門」秒數（拖影長度）
        function fit() {
            dpr = Math.min(1.5, W.devicePixelRatio || 1); vw = W.innerWidth; vh = W.innerHeight;
            cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
            cv.style.width = vw + 'px'; cv.style.height = vh + 'px';
            G = rainGeo();
            var want = Math.round(Math.max(110, Math.min(380, vw * vh / 5200)) * (touch ? 0.6 : 1));
            while (drops.length < want) drops.push(spawn({}, true));
            drops.length = want;
        }
        function spawn(o, anyH) {
            o.gx = -vw * 0.1 + Math.random() * vw * 1.2; o.gy = Math.random() * vh * 1.05;
            var Hc = G.at(o.gy, 'Hc');
            o.top = Math.min(7, Hc * 0.72);
            o.h = anyH ? Math.random() * o.top : o.top * (0.75 + Math.random() * 0.25);
            o.v = SPEED * (0.85 + Math.random() * 0.3);
            o.tint = Math.random();
            return o;
        }
        // 高度 h 的那一點投影到螢幕上：沿著「往天底點的那條線」放大
        function proj(gx, gy, h, Hc) {
            var s = Hc / Math.max(0.4, Hc - h), V = G.V;
            return [V[0] + (gx - V[0]) * s, V[1] + (gy - V[1]) * s, s];
        }
        function splash(x, y) {
            if (G.inHole(x, y) || rips.length > 90) return;
            var ppm = G.at(y, 'ppm');
            rips.push({ x: x, y: y, t: 0, R: ppm * (0.06 + Math.random() * 0.05), asp: G.at(y, 'asp'), two: Math.random() < 0.35 });
        }
        function tick(now) {
            if (done || !cv.isConnected) return;
            W.requestAnimationFrame(tick);
            if ((frame++ % 30) === 0) {
                var o2 = reduce || H.classList.contains('fx-lite') || (root && root.classList.contains('falling'));
                if (o2 !== off) { off = o2; ctx.clearRect(0, 0, cv.width, cv.height); }
                if (W.innerWidth !== vw || W.innerHeight !== vh) fit();
            }
            if (off) { last = 0; return; }
            var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, vw, vh);
            ctx.lineCap = 'round';
            for (var i = 0; i < drops.length; i++) {
                var o = drops[i];
                o.h -= o.v * dt;
                var ppm = G.at(o.gy, 'ppm'), wx = WIND * ppm;   // 風：落地點跟著往右飄
                if (o.h <= 0) { if (Math.random() < 0.55) splash(o.gx, o.gy); spawn(o, false); continue; }
                var Hc = G.at(o.gy, 'Hc');
                var gx = o.gx + wx * (o.h / o.v);
                var a = proj(gx, o.gy, o.h, Hc), b = proj(gx + wx * SHUTTER, o.gy, Math.min(o.top, o.h + o.v * SHUTTER), Hc);
                if (a[0] < -20 || a[0] > vw + 20 || a[1] < -40 || b[1] > vh + 40) continue;
                var near = (a[2] - 1);   // 0＝貼地、越大越靠近鏡頭
                var al = Math.min(0.42, 0.10 + near * 0.35);
                ctx.lineWidth = Math.min(2.4, 0.55 + near * 1.6 + ppm * 0.004);
                ctx.strokeStyle = o.tint < 0.1 ? 'rgba(120,235,255,' + al + ')' : o.tint < 0.17 ? 'rgba(255,120,190,' + (al * 0.9) + ')' : 'rgba(200,222,255,' + al + ')';
                ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(a[0], a[1]); ctx.stroke();
            }
            // 漣漪：0.5 秒內擴大、變淡；開頭 60ms 有一點亮的水花
            for (var j = rips.length - 1; j >= 0; j--) {
                var r = rips[j]; r.t += dt;
                var u = r.t / 0.5;
                if (u >= 1) { rips.splice(j, 1); continue; }
                var e = 1 - Math.pow(1 - u, 2.2), rr = r.R * (0.15 + e);
                ctx.lineWidth = 0.8;
                ctx.strokeStyle = 'rgba(190,215,255,' + (0.22 * (1 - u)) + ')';
                ctx.beginPath(); ctx.ellipse(r.x, r.y, rr, rr * r.asp, 0, 0, Math.PI * 2); ctx.stroke();
                if (r.two && u > 0.2) {
                    ctx.strokeStyle = 'rgba(190,215,255,' + (0.14 * (1 - u)) + ')';
                    var r2 = r.R * (u - 0.2) * 0.9;
                    ctx.beginPath(); ctx.ellipse(r.x, r.y, r2, r2 * r.asp, 0, 0, Math.PI * 2); ctx.stroke();
                }
                if (r.t < 0.06) {
                    ctx.fillStyle = 'rgba(235,245,255,' + (0.5 * (1 - r.t / 0.06)) + ')';
                    ctx.beginPath(); ctx.ellipse(r.x, r.y - r.R * 0.12, r.R * 0.14, r.R * 0.14 * Math.max(0.5, r.asp), 0, 0, Math.PI * 2); ctx.fill();
                }
            }
        }
        fit();
        W.requestAnimationFrame(tick);
    }

    /* 使用者還在挑的時候，街上的貓不要一直同一個動作：坐一下、東張西望、舔舔爪子。 */
    function streetLife() {
        setTimeout(function () { preload(['look', 'groom']); }, 2500);
        var seq = ['look', 'idle', 'groom', 'idle'], k = 0, wait = 6500;
        /* 3D 貓在的話，坐著的空檔偶爾跟你打招呼：招手、喵一聲、吐舌頭、揮爪（都從坐姿開始、回到坐姿）。 */
        var HI = ['wave', 'meow', 'blep', 'bat'];
        (function next() {
            setTimeout(function () {
                if (picked || done || !catEl || catEl.parentNode !== scene) return;
                var n = seq[k++ % seq.length];
                if (n === 'idle' && is3d(catEl) && Math.random() < 0.6) {
                    n = HI[Math.floor(Math.random() * HI.length)];
                    setSprite(catEl, n, true);
                    wait = CAT3[n] * 1000 + 2500;
                } else {
                    setSprite(catEl, n);
                    wait = k % 2 ? CAT.look[1] * 2000 : 6500;
                }
                next();
            }, wait);
        })();
    }

    /* 背景是 cover：短邊貼齊、長邊裁掉兩端。把圖上的比例座標換成螢幕座標。 */
    function mapper() {
        var S = SCENE[lay], vw = W.innerWidth, vh = W.innerHeight;
        var s = Math.max(vw / S.w, vh / S.h);
        var ox = (vw - S.w * s) / 2, oy = (vh - S.h * s) / 2;
        return { s: s, x: function (n) { return ox + n * S.w * s; }, y: function (n) { return oy + n * S.h * s; }, ih: S.h * s,
                 p: function (q) { return [ox + q[0] * S.w * s, oy + q[1] * S.h * s]; } };
    }

    /* 2026-10-22：跑向洞口時照「實際要去的方向」轉身，不是固定側身。
       回傳 3D 貓的朝向（度）：0＝朝鏡頭（往畫面下方跑），90＝往右，180＝背對鏡頭（往畫面上方跑）。 */
    function headingTo(dx, dy) { return (Math.atan2(dx, dy) * 180 / Math.PI).toFixed(1); }

    /* 貓腳下那一點，鏡頭往下看幾度（SCENE.<lay>.tilt 內插）。 */
    function tiltAt(y) {
        var T = SCENE[lay].tilt, m = mapper(), v = Math.max(0, Math.min(1, (y - m.y(0)) / m.ih)) * 10, i = Math.min(9, Math.floor(v));
        return (T[i] + (T[i + 1] - T[i]) * (v - i)).toFixed(1);
    }
    var catAt = null;   // 大廳裡的貓：{x, y, size}（腳底中間、格子邊長，px）；跑去洞口時由 runTo 改寫
    function placeCat(x, y, size) {
        catAt = { x: x, y: y, size: size };
        if (mode === 'lobby' && !(root && root.classList.contains('falling'))) catEl.dataset.tilt = tiltAt(y);
        catEl.style.setProperty('--size', size + 'px');
        catEl.style.left = (x - size / 2) + 'px';
        catEl.style.top = (y - size) + 'px';
    }

    function layout() {
        if (!root || done) return;
        var nl = pickLayout();
        if (nl !== lay && mode !== 'arrive' && !picked) {   // 手機轉向：換一張圖
            lay = nl;
            bgImg.src = DIR + SCENE[lay].src;
            H.style.setProperty('--lb-bg', bgUrl(DIR + SCENE[lay].src));
        }
        var m = mapper(), S = SCENE[lay];
        SIGNS.forEach(function (s) {
            var o = signEls[s[0]], p = S.holes[s[0]];
            if (!o || !p) return;
            var l = m.p(p.l), r = m.p(p.r), f = m.p(p.f), n = m.p(p.n);
            o.hole.style.left = l[0] + 'px'; o.hole.style.width = (r[0] - l[0]) + 'px';
            o.hole.style.top = f[1] + 'px'; o.hole.style.height = (n[1] - f[1]) + 'px';
            /* 干擾範圍＝洞口本身（稍微內縮），遮罩在洞緣以內就淡掉——干擾只在洞裡，不跑到柏油上（GB 2026-10-22）。
               切片背景用整張圖的大小、往回移到這塊的位置，平常完全對齊原圖。 */
            var gw = (r[0] - l[0]) * 0.96, gh = (n[1] - f[1]) * 0.96, gx = l[0] + (r[0] - l[0]) * 0.02, gy = f[1] + (n[1] - f[1]) * 0.02;
            var gz = o.gz.style;
            gz.left = gx + 'px'; gz.top = gy + 'px'; gz.width = gw + 'px'; gz.height = gh + 'px';
            gz.setProperty('--bgs', (S.w * m.s) + 'px ' + (S.h * m.s) + 'px');
            gz.setProperty('--bgp', (m.x(0) - gx) + 'px ' + (m.y(0) - gy) + 'px');
            /* 字：底邊中間對齊錨點 t（洞中心正上方 1m）；直版鏡頭幾乎朝下，1m 高投影出來還在洞口裡，
               所以底邊最低只到洞的遠緣 f（字永遠在洞的上方、不蓋住洞）。字級跟洞一樣寬（遠的洞字小），但不小於 13px。 */
            var t = m.p(p.t), w = r[0] - l[0];
            o.board.style.left = t[0] + 'px'; o.board.style.top = Math.min(t[1], f[1] - w * 0.04) + 'px';
            o.board.style.fontSize = Math.max(13, Math.min(w * 0.24, (w * 1.2) / s[1].length)) + 'px';
        });
        if (catEl && catEl.parentNode === scene && !picked) {
            var c = S.cat;
            placeCat(m.x(c[0]), m.y(c[1]), c[2] * ENL * m.ih);
        }
        if (fallOn) fallLayout();
    }

    var prefetched = {};
    function prefetch(href) {
        if (prefetched[href]) return;
        prefetched[href] = 1;
        try { var l = D.createElement('link'); l.rel = 'prefetch'; l.href = href; D.head.appendChild(l); } catch (e) {}
    }

    /* ---- 大廳的登入與設定（2026-12-02）----
       右上角兩顆：登入／登出、設定。沒登入時洞是鎖住的，畫面中間多一顆大的「登入」。
       ★ 真正的登入視窗是主站的（#adminModal），這裡只發事件請主站打開；
         主站還沒跑起來就先記著（W.__lbWantLogin），主站起來時看到會補開。
       ★ 設定要先登入：設定頁裡的東西（貓咪、暱稱、通知）都是帳號的。 */
    var actsEl = null, loginBig = null;
    function buildActs() {
        actsEl = el('div', 'lb-acts', root);
        var b1 = el('button', 'lb-act lb-act-auth', actsEl); b1.type = 'button';
        var b2 = el('button', 'lb-act lb-act-set', actsEl); b2.type = 'button'; b2.textContent = '設定';
        b1.addEventListener('click', function () { if (authed()) W.dispatchEvent(new Event('blackcat:logout-request')); else askLogin(); });
        b2.addEventListener('click', function () {
            if (!authed()) { askLogin(); return; }
            W.__lbGoto = 'settings';
            W.dispatchEvent(new CustomEvent('blackcat:goto', { detail: { tab: 'settings' } }));
            if (PAGE === 'cat' || PAGE === 'ncue') fadeOut();
        });
        loginBig = el('button', 'lb-login', root); loginBig.type = 'button';
        loginBig.textContent = '登入';
        loginBig.addEventListener('click', askLogin);
        paintAuth();
    }
    function paintAuth() {
        var on = !gateOn || authed();
        if (actsEl) actsEl.querySelector('.lb-act-auth').textContent = on ? '登出' : '登入';
        if (loginBig) loginBig.hidden = on;
        if (root) root.classList.toggle('lb-locked', !on);
        if (hud && !picked && mode === 'lobby') hud.textContent = on ? '選一個洞跳下去' : '先登入，才能跳下去';
    }
    function askLogin() {
        W.__lbWantLogin = true;
        W.dispatchEvent(new Event('blackcat:login-request'));
    }
    W.addEventListener('blackcat:auth', function () { paintAuth(); });

    /* ---- 點了一個洞（2026-10-22，取代「鏡頭飛進店裡」）----
       貓跑到洞口、跳進去；畫面往洞裡衝下去，接著是所有產品共用的下墜隧道（影片循環，載多久掉多久），貓在畫面中間一起掉。
       選小黑貓：這一頁載好就從隧道底掉出去、揭開首頁，貓再從主頁上方掉下來（Companion.enter）。
       選別的：掉一下就換頁（交棒），新的那一頁一開始就是同一條隧道、同一隻貓；載好時貓旁邊裂開一道次元裂縫，貓被吸進去，再揭開那一頁。 */
    function pick(k) {
        if (picked || done) return;
        if (gateOn && !authed()) { askLogin(); return; }
        remember(k);
        var s = signOf(k);
        if (!s || (s[3] && touch)) return;
        picked = true;
        root.classList.add('picked');
        signEls[k].hole.classList.add('chosen'); signEls[k].board.classList.add('chosen');
        arm();
        if (k !== PAGE) prefetch(s[2]);
        if (reduce) {   // 減少動態：不跑、不掉，選了就走
            if (k === PAGE) within(readyP, 20000).then(function () { fadeOut(); });
            else go(s);
            return;
        }
        hud.textContent = '跳';
        fallVideo();   // 先開始抓影片
        var p = SCENE[lay].holes[k], m = mapper();
        var n = m.p(p.n), c = m.p(p.c), hs = p.h * ENL * m.ih;
        runTo(n[0], n[1] - hs * 0.04, hs).then(function () {
            return jumpIn(c[0], c[1], hs);
        }).then(function () {
            return dive(c[0], c[1], s[4]);
        }).then(function () {
            fallStart();
            if (k === PAGE) Promise.all([within(readyP, 20000), wait(1600)]).then(function () { dropOut(); });
            else wait(900).then(function () { go(s); });
        });
    }

    /* 交棒：記下要去哪、換頁。新的那一頁在 arrive() 接手，直接從隧道開始。 */
    function go(s) {
        /* ft：隧道影片播到第幾秒。新的那一頁從「這一秒＋換頁花掉的時間」接著播，不從頭開始（從頭開始會頓一下，像掉的速度變了）。 */
        var ft = fallEl && isFinite(fallEl.currentTime) ? fallEl.currentTime : 0;
        try { sessionStorage.setItem(HAND_KEY, JSON.stringify({ to: s[0], at: Date.now(), lay: lay, av1: fallUsesAv1, ft: ft })); } catch (e) {}
        location.href = s[2];
    }

    /* 跑到洞口：位置與格子大小一起內插（越遠的洞貓越小，照透視）。 */
    function frames(dur, step) {
        return new Promise(function (res) {
            var t0 = 0;
            function f(now) {
                if (done) return res();
                if (!t0) t0 = now;
                var u = Math.min(1, (now - t0) / (dur * 1000));
                step(u);
                if (u < 1) requestAnimationFrame(f); else res();
            }
            requestAnimationFrame(f);
        });
    }
    function runTo(x, y, size) {
        var a = catAt, dx = x - a.x, dist = Math.hypot(dx, y - a.y);
        catEl.style.transform = dx < 0 ? 'scaleX(-1)' : '';
        setSprite(catEl, 'run');
        if (dist > 1) catEl.dataset.face = headingTo(dx, y - a.y);
        var dur = Math.max(0.45, Math.min(1.6, dist / ((a.size + size) * 1.1)));
        return frames(dur, function (u) {
            placeCat(a.x + dx * u, a.y + (y - a.y) * u, a.size + (size - a.size) * u);
        });
    }
    /* 跳進洞：往洞中間拋物線，越掉越小（掉進去了），最後縮到看不見。3D 貓讀的是格子大小，所以也跟著縮。 */
    function jumpIn(x, y, size) {
        var a = { x: catAt.x, y: catAt.y, size: catAt.size };
        var face = catEl.dataset.face;
        setSprite(catEl, 'jumpdown', true);   // 往下跳進洞
        /* 跳的時候維持跑來的方向（洞口中心幾乎都在前緣的正後方），不要半空中突然轉成側身 */
        if (face) catEl.dataset.face = face;
        return frames(0.5, function (u) {
            var k = u < 0.45 ? 1 : 1 - (u - 0.45) / 0.55;
            placeCat(a.x + (x - a.x) * u, a.y + (y - a.y) * u - size * 0.55 * 4 * u * (1 - u) + size * 0.25 * u * u,
                     Math.max(1, a.size * (0.15 + 0.85 * k)));
        });
    }
    /* 往洞裡衝：整個街景以洞口為中心放大、變暗，洞的顏色蓋上來。 */
    function dive(x, y, color) {
        if (c3want && c3want.e === catEl) want3d(null);
        catEl.style.visibility = 'hidden';
        half.style.transformOrigin = x.toFixed(0) + 'px ' + y.toFixed(0) + 'px';
        var a = half.animate([{ transform: 'scale(1)', filter: 'brightness(1) blur(0)' }, { transform: 'scale(7)', filter: 'brightness(0.35) blur(4px)' }],
            { duration: 620, easing: 'cubic-bezier(0.55, 0, 0.9, 0.6)', fill: 'forwards' });
        var glow = el('div', 'lb-glow', root);
        glow.style.setProperty('--c', color);
        glow.style.setProperty('--gx', x.toFixed(0) + 'px'); glow.style.setProperty('--gy', y.toFixed(0) + 'px');
        var g = glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 620, easing: 'cubic-bezier(0.55, 0, 1, 0.45)', fill: 'forwards' });
        return Promise.all([a.finished, g.finished]).catch(function () {}).then(function () { root.dataset.glow = '1'; });
    }

    /* ---- 下墜隧道：一支所有產品共用的循環影片（Blender 算的，素材/大廳/scripts/fall.py）＋畫面中間的貓 ----
       ★ 影片裡沒有貓：貓是 cat-fall 序列圖（或 3D 貓）疊上去的，抵達時要掉出去還是鑽進裂縫由這裡決定。
       ★ 影片抓不到或播不起來：留著第一格的圖（poster），一樣是隧道，只是不會動。 */
    var fallEl = null, fallOn = false;
    /* 影片有兩種編碼（2026-11-16），畫面一樣、只差檔案大小：
         fall-<lay>.av1.mp4  AV1，約 240～280KB。比較新的壓法，同樣的畫質只要三分之一的檔案。
         fall-<lay>.mp4      H.264，約 760KB。每一台都播得動，當備援。
       ★ 不能只問「會不會播」（canPlayType）：舊手機沒有 AV1 的硬體解碼，瀏覽器會說「會」然後用 CPU 硬算，隧道一格一格跳。
         所以再問一次 mediaCapabilities「播起來順不順」（smooth），兩個都說好才用 AV1；問不到、還沒回答，一律 H.264。
       ★ 交棒過來的那一頁不重問（問是非同步的，那一頁一開始就要播）：前一頁把用了哪一支寫在交棒的 av1 裡，照用，
         剛好也是瀏覽器才抓過的同一個檔。
       ★ AV1 那支抓不到或解不動（error 事件）就當場換回 H.264，不留一片不會動的隧道。 */
    var AV1_TYPE = 'video/mp4; codecs="av01.0.05M.08"';
    var fallAv1 = false, fallUsesAv1 = false;
    function probeAv1() {
        try {
            var t = D.createElement('video'), mc = W.navigator && W.navigator.mediaCapabilities;
            if (!t.canPlayType || !t.canPlayType(AV1_TYPE) || !mc || !mc.decodingInfo) return;
            mc.decodingInfo({ type: 'file', video: { contentType: AV1_TYPE, width: 1280, height: 720, bitrate: 300000, framerate: 24 } })
                .then(function (r) { fallAv1 = !!(r && r.supported && r.smooth); }, function () {});
        } catch (e) {}
    }
    /* 影片的內容每 FALL_LOOP 秒重複一次（48 格接成 4 輪＝8 秒，見 素材/大廳/轉檔.py）。
       接著播的時候只跳到「第一輪裡的同一格」：畫面一模一樣，但解碼器只要從開頭往後算最多 47 格，
       不用算到 191 格（整支只有開頭一格是完整的圖，後面每一格都要靠前面的算出來）。 */
    var FALL_LOOP = 2;
    function fallSrc(l, av1) { return DIR + 'fall-' + (l || lay) + (av1 ? '.av1' : '') + '.mp4'; }
    /* 2026-11-30：--lb-bg 一定要寫絕對網址。url() 放在 CSS 變數裡時，相對路徑是照「用到 var() 的那張樣式表」
       （/lobby/lobby.css）去解析的，'lobby/street-wide.webp' 會變成 /lobby/lobby/street-wide.webp → 404
       （訊號干擾的 .lb-slice 切片整個載不到）。用 <a> 讓瀏覽器照目前頁面換成絕對網址，舊瀏覽器也支援。 */
    function bgUrl(p) { var a = D.createElement('a'); a.href = p; return 'url("' + a.href + '")'; }
    function fallPoster(l) { return DIR + 'fall-' + (l || lay) + '.webp'; }
    function fallVideo(l) {
        if (fallEl) return fallEl;
        var v = D.createElement('video');
        v.className = 'lb-fall';
        v.muted = true; v.defaultMuted = true; v.playsInline = true; v.loop = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('loop', ''); v.setAttribute('aria-hidden', 'true');
        v.preload = 'auto';
        v.poster = fallPoster(l);
        /* poster 還沒畫出來之前影片是黑的（手機實測下墜一開始黑一下）：底下再鋪同一張圖 */
        v.style.background = '#07060c url(' + fallPoster(l) + ') center / cover no-repeat';
        fallUsesAv1 = mode === 'arrive' ? !!(hand && hand.av1) : fallAv1;
        if (fallUsesAv1) v.addEventListener('error', function () {
            if (!fallUsesAv1) return;
            fallUsesAv1 = false; fallAv1 = false;
            v.src = fallSrc(l, false);
            try { v.load(); if (fallOn) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } } catch (e) {}
        });
        v.src = fallSrc(l, fallUsesAv1);
        try { v.load(); } catch (e) {}
        fallEl = v;
        return v;
    }
    /* 隧道上面疊的兩樣東西（2026-11-17，GB 給了一段參考影片：開場一片白、碎片旋轉著湧進來；一張張發光的照片從旁邊飛過去）。
       都是網頁畫的，不在影片裡：影片是 2 秒一輪的循環，放不進「只演一次的開場」；照片每次的位置、大小也才會不一樣。
       · 開場白光（.lb-flash）：整片白，從右上往左下收掉，底下的隧道同時從放大、歪著的樣子轉正（.lb-fall.swirl）。
         只在「這一頁點了洞」時演：交棒過來的那一頁前一頁已經演過，再白一次像閃了兩下。
       · 回憶照片（.lb-mem 裡的 .lb-photo）：白框、發光、往上飛（我們在往下掉）。只放兩側，中間留給貓。
         每張的大小、速度、歪的角度、顏色都是亂數；越大的越近、飛得越快。
       ★ 省電模式不放（減少動態的人根本不會進隧道）。照片是 7 個 div 的 transform 動畫，不佔版面計算。 */
    var MEM_TONES = ['#ffd23f', '#ff2a6d', '#00d8ff', '#4ade80', '#ff9f43'];
    /* 照片裡是站上各功能的截圖（2026-11-17，GB：「換成真的圖」）：測驗、電路模擬器、手機版測驗、單字庫、自學課程。
       ★ 截圖是從正式站截的，**裁掉了最上面那一排**（右上角有登入的帳號）；課表、計劃、理財是個人資料，沒有放。
         換圖時守同一條：公開的站上不能出現任何人的帳號、課表、帳目。
       一張 320×240 或 240×320、2～7KB，五張合計 23KB；跟影片一起先抓。 */
    var MEM_PICS = [['mem-1', '4 / 3'], ['mem-2', '4 / 3'], ['mem-3', '3 / 4'], ['mem-4', '3 / 4'], ['mem-5', '4 / 3']];
    function memPreload() { MEM_PICS.forEach(function (m) { var i = new Image(); i.src = DIR + m[0] + '.webp'; }); }
    function fallFx(v) {
        if (reduce || H.classList.contains('fx-lite')) return;
        if (mode === 'lobby') {
            var fl = el('div', 'lb-flash'); root.insertBefore(fl, root.firstChild);   // 放最前面：跟貓同一層（z-index 2），後面才插進來的貓會在它上面
            v.classList.add('swirl');
            /* 演完才拿掉（animationend），不用固定的秒數：隧道剛開始那一下常常卡，固定秒數會在還沒演之前就把它拿掉。3 秒是保險。 */
            var flOff = function () { if (fl.parentNode) fl.parentNode.removeChild(fl); };
            fl.addEventListener('animationend', flOff); setTimeout(flOff, 3000);
            v.addEventListener('animationend', function () { v.classList.remove('swirl'); }, { once: true });
        }
        var vw = W.innerWidth, vh = W.innerHeight, vmin = Math.min(vw, vh);
        var mem = el('div', 'lb-mem', root);
        mem.style.setProperty('--y0', Math.round(vh * 1.12) + 'px');
        for (var i = 0; i < 7; i++) {
            var p = el('div', 'lb-photo', mem), near = Math.random();          // near 越大越近
            var pic = MEM_PICS[i % MEM_PICS.length];
            var w = vmin * (0.09 + 0.13 * near) * (pic[1] === '3 / 4' ? 0.8 : 1);
            var x = (i % 2 ? 0.66 + Math.random() * 0.26 : 0.04 + Math.random() * 0.24) * vw - w / 2;
            var dur = (1.7 - 0.9 * near + Math.random() * 0.25) * 0.66;   // ×0.66：GB「速度再快一點」，跟隧道一起加快 1.5 倍
            p.style.setProperty('--w', w.toFixed(0) + 'px');
            p.style.setProperty('--ar', pic[1]);
            p.style.backgroundImage = 'url(' + DIR + pic[0] + '.webp)';
            p.style.setProperty('--x', x.toFixed(0) + 'px');
            p.style.setProperty('--r', ((Math.random() * 2 - 1) * 16).toFixed(1) + 'deg');
            p.style.setProperty('--c', MEM_TONES[i % MEM_TONES.length]);
            p.style.setProperty('--y1', Math.round(-w * 2.2) + 'px');
            p.style.setProperty('--d', dur.toFixed(2) + 's');
            p.style.setProperty('--dl', (-Math.random() * dur - i * 0.23).toFixed(2) + 's');
            p.style.opacity = (0.72 + 0.26 * near).toFixed(2);
        }
    }
    /* 貓在隧道裡：很小、在畫面正中間（使用者畫的參考：遠遠的一隻在翻滾往下掉）。
       格子裡的貓只佔格子的三分之一左右，所以格子取短邊的兩成，貓本身大約是短邊的 7%。 */
    function fallLayout() {
        var vw = W.innerWidth, vh = W.innerHeight, size = Math.min(vw, vh) * 0.2;
        catEl.style.transform = '';
        placeCat(vw / 2, vh * 0.36 + size * 0.42, size);   // 0.46 時貓跟花瓣帶同高，看起來像站在花瓣上
    }
    function fallStart(l) {
        var v = fallVideo(l);
        root.insertBefore(v, half.nextSibling);
        /* 往洞裡衝時蓋上來的那層顏色，等影片淡進來就收掉 */
        Array.prototype.forEach.call(root.querySelectorAll('.lb-glow'), function (g) {
            var a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, fill: 'forwards' });
            a.finished.catch(function () {}).then(function () { if (g.parentNode) g.parentNode.removeChild(g); });
        });
        root.classList.add('falling');
        fallFx(v);
        if (catEl) catEl.dataset.tilt = '';   // 隧道裡回到 8°（下墜的動作是照那個角度做的）
        /* 貓搬出會被放大的街景那一層，放到隧道上面、畫面中間 */
        root.insertBefore(catEl, hud);
        catEl.style.visibility = '';
        fallOn = true; fallLayout();
        setSprite(catEl, 'fall');
        catEl.classList.add('bob');
        hud.textContent = '下墜中';
        /* 隧道裡的 3D 貓（2026-11-17）：3D 已經載好的話接上去，由牠自己在立體空間裡翻滾（lobby3d.js 的 drawTumble，看 data-tumble）；
           格子上 CSS 的平面旋轉在 .bob.is3d 時關掉（lobby.css），不然兩邊各轉各的。
           ★ 只在「這一頁的大廳點了洞」而且 3D 當下已經在（C3）才接：交棒過來的那一頁一開始就在隧道裡，3D 還沒載到，
             掉到一半從序列圖跳成 3D 會閃一下，那裡就整段用序列圖。
           ★ 沒接上的（3D 沒載到、省電模式、錯題本那幾頁）照舊是序列圖＋CSS 旋轉，什麼都不用退。 */
        if (C3 && mode === 'lobby' && !H.classList.contains('fx-lite')) { catEl.dataset.tumble = '1'; want3d(catEl, 2147483002); }
        /* 交棒過來的那一頁：前一頁最後就是隧道，這裡直接接上，不淡入（淡入的那 0.27 秒是黑的） */
        if (mode === 'arrive' && hand && hand.ft != null) {
            var seek = function () {
                var d = v.duration;
                if (!(d > 0) || !isFinite(d)) return;
                try { v.currentTime = (hand.ft + Math.max(0, Date.now() - (hand.at || Date.now())) / 1000) % Math.min(d, FALL_LOOP); } catch (e) {}
            };
            if (v.readyState >= 1) seek(); else v.addEventListener('loadedmetadata', seek, { once: true });
        }
        if (mode === 'arrive') v.classList.add('on');
        else requestAnimationFrame(function () { v.classList.add('on'); });
        try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }

    /* 新的那一頁接手：直接是隧道、貓在中間掉，等自己載好。 */
    function arrive(k) {
        picked = true;
        arm();
        root.classList.add('picked');
        fallStart(hand && hand.lay);
        var fuse = PAGE === 'doc' ? 12000 : 20000;   // 文書的編輯器第一次要抓十幾 MB，別讓人一直掉
        Promise.all([within(readyP, fuse), wait(reduce ? 0 : 900)]).then(function () {
            if (reduce) { fadeOut(); return; }
            if (HOMES[k]) dropOut(); else rift().then(reveal);
        });
    }

    /* 小黑貓：貓從隧道底掉出畫面，隧道亮一下、淡掉，後面就是首頁；貓接著從首頁上方掉下來。 */
    function dropOut() {
        if (done) return;
        catEl.classList.remove('bob');
        var size = catAt ? catAt.size : 200;
        var a = catEl.animate([{ translate: '0 0' }, { translate: '0 ' + (W.innerHeight + size) + 'px' }],
            { duration: 420, easing: 'cubic-bezier(0.5, 0, 1, 0.5)', fill: 'forwards' });
        a.finished.catch(function () {}).then(function () { if (c3want && c3want.e === catEl) want3d(null); reveal(); });
    }

    /* 次元裂縫（不是小黑貓的那幾頁：貓不留在那裡）：貓旁邊裂開一道發光的縫，貓被吸進去、縫闔上，再揭開那一頁。
       2026-10-22 第二版（GB：精緻一點）：
         · 形狀每次都不一樣：中線是隨機彎折的折線，寬度中間寬、兩端尖（sin 的 0.8 次方），左右緣各自再抖。
         · 縫裡面是另一個空間：深紫到黑的漸層＋會轉的星點與螺旋（只畫在縫的形狀裡，clipPath）。
         · 邊緣四層：外圈模糊的洋紅光、錯開的青與洋紅兩條（RGB 分離）、中間一條白芯。
         · 邊緣伸出幾條細細的電弧，每 90ms 重長一次（取代第一版整塊抖動）。
         · 周圍的光點被吸進去；開的時候先是一條亮線從中間往上下劃開，再撐開；闔上時先壓回一條線、閃一下才消失。 */
    function riftPath(w0) {
        var N = 15, sp = [], L = [], R = [], x = 50;
        for (var i = 0; i <= N; i++) {
            var t = i / N, y = 4 + t * 192;
            x += (Math.random() - 0.5) * 9; x += (50 - x) * 0.25;
            var hw = w0 * Math.pow(Math.sin(Math.PI * t), 0.8) * (0.75 + Math.random() * 0.4);
            sp.push([x, y]);
            L.push([x - hw - Math.random() * 1.8, y + (Math.random() - 0.5) * 3]);
            R.push([x + hw + Math.random() * 1.8, y + (Math.random() - 0.5) * 3]);
        }
        L[0] = R[0] = sp[0]; L[N] = R[N] = sp[N];
        var d = 'M' + L.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L')
              + ' L' + R.slice().reverse().map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L') + ' Z';
        return { d: d, L: L, R: R };
    }
    function riftArcs(sh) {
        var out = '';
        for (var i = 0; i < 6; i++) {
            var side = Math.random() < 0.5 ? sh.L : sh.R, sg = side === sh.L ? -1 : 1;
            var p = side[2 + Math.floor(Math.random() * (side.length - 4))], x = p[0], y = p[1], d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
            for (var k = 0, n = 2 + Math.floor(Math.random() * 3); k < n; k++) {
                x += sg * (3 + Math.random() * 7); y += (Math.random() - 0.5) * 14;
                d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
            }
            out += '<path d="' + d + '"/>';
        }
        return out;
    }
    function rift() {
        if (done) return Promise.resolve();
        catEl.classList.remove('bob');
        var a = catAt || { x: W.innerWidth / 2, y: W.innerHeight * 0.7, size: 200 };
        var cx = a.x + a.size * 0.2, cy = a.y - a.size * 0.42;
        var r = el('div', 'lb-rift', root);
        r.style.left = cx + 'px'; r.style.top = cy + 'px';
        r.style.setProperty('--w', (a.size * 0.75) + 'px'); r.style.setProperty('--h', (a.size * 1.3) + 'px');
        var sh = riftPath(22), stars = '';
        for (var i = 0; i < 46; i++) {
            stars += '<circle cx="' + (Math.random() * 100).toFixed(1) + '" cy="' + (Math.random() * 200).toFixed(1) + '" r="' + (0.3 + Math.random() * 0.9).toFixed(2)
                   + '" fill="' + (Math.random() < 0.2 ? '#7ff6ff' : Math.random() < 0.25 ? '#ff8fc0' : '#fff') + '" opacity="' + (0.35 + Math.random() * 0.65).toFixed(2) + '"/>';
        }
        var spiral = '';
        for (var s = 0; s < 3; s++) {
            var d = '', a0 = s * 2.09;
            for (var q = 0; q <= 40; q++) { var th = a0 + q * 0.28, rr = 2 + q * 1.6; d += (q ? ' L' : 'M') + (50 + Math.cos(th) * rr).toFixed(1) + ' ' + (100 + Math.sin(th) * rr * 1.6).toFixed(1); }
            spiral += '<path d="' + d + '"/>';
        }
        r.innerHTML = '<div class="lb-rift-halo"></div>'
            + '<svg viewBox="0 0 100 200" preserveAspectRatio="none" aria-hidden="true"><defs>'
            + '<clipPath id="lbRiftC"><path d="' + sh.d + '"/></clipPath>'
            + '<radialGradient id="lbRiftV" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#000"/><stop offset=".55" stop-color="#0d0220"/><stop offset=".85" stop-color="#2a0a4e"/><stop offset="1" stop-color="#5a1a7a"/></radialGradient>'
            + '<filter id="lbRiftB" x="-50%" y="-20%" width="200%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>'
            + '<g clip-path="url(#lbRiftC)"><rect width="100" height="200" fill="url(#lbRiftV)"/>'
            + '<g class="lb-rift-sky">' + stars + '<g class="lb-rift-sp" fill="none" stroke="#9a7bff" stroke-width=".6" opacity=".35">' + spiral + '</g></g></g>'
            + '<path d="' + sh.d + '" fill="none" stroke="#ff2a6d" stroke-width="5" opacity=".7" filter="url(#lbRiftB)"/>'
            + '<path d="' + sh.d + '" fill="none" stroke="#00f0ff" stroke-width="1.8" transform="translate(-0.9 0)" opacity=".9"/>'
            + '<path d="' + sh.d + '" fill="none" stroke="#ff2a6d" stroke-width="1.8" transform="translate(0.9 0)" opacity=".9"/>'
            + '<path d="' + sh.d + '" fill="none" stroke="#fff" stroke-width=".8"/>'
            + '<g class="lb-rift-arc" fill="none" stroke="#bff8ff" stroke-width=".6" stroke-linejoin="round">' + riftArcs(sh) + '</g></svg>';
        root.insertBefore(r, catEl);
        var arcG = r.querySelector && r.querySelector('.lb-rift-arc');
        var lite = H.classList.contains('fx-lite');
        var arcT = arcG && !lite ? setInterval(function () { if (done || !r.isConnected) return clearInterval(arcT); arcG.innerHTML = riftArcs(sh); }, 90) : 0;
        // 光點被吸進去：從四周往縫的中心飛，越近越快、最後縮成一點
        var motes = 0;
        function mote() {
            if (done || !r.isConnected || lite) return;
            var p = el('i', 'lb-mote', r), ang = Math.random() * Math.PI * 2, R0 = a.size * (0.45 + Math.random() * 0.45);
            // 隧道是白的：光點用青、洋紅、紫（白的會看不見）
            p.style.color = ['#00d8ff', '#ff2a6d', '#9a7bff'][Math.floor(Math.random() * 3)];
            var x0 = Math.cos(ang) * R0, y0 = Math.sin(ang) * R0 * 1.3;
            var m = p.animate([{ transform: 'translate(' + x0 + 'px,' + y0 + 'px) scale(1)', opacity: 0 },
                               { transform: 'translate(' + (x0 * 0.6) + 'px,' + (y0 * 0.6) + 'px) scale(1)', opacity: 1, offset: 0.3 },
                               { transform: 'translate(0px,0px) scale(0.2)', opacity: 0 }],
                { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(0.55, 0, 0.9, 0.6)', fill: 'forwards' });
            m.finished.catch(function () {}).then(function () { if (p.parentNode) p.parentNode.removeChild(p); });
            if (++motes < 34) setTimeout(mote, 28 + Math.random() * 30);
        }
        // 開：先是一條亮線往上下劃開，再撐開（稍微超過一點再回來）
        var open = r.animate([
            { scale: '0.04 0', opacity: 0, filter: 'brightness(3)' },
            { scale: '0.04 1', opacity: 1, filter: 'brightness(3)', offset: 0.4 },
            { scale: '1.08 1.02', opacity: 1, filter: 'brightness(1.3)', offset: 0.8 },
            { scale: '1 1', opacity: 1, filter: 'brightness(1)' }
        ], { duration: 460, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' });
        setTimeout(mote, 180);
        return open.finished.catch(function () {}).then(function () {
            setSprite(catEl, 'jumpup', true);   // 往旁邊的裂縫撲進去（往上一點）
            var dx = cx - a.x, dy = cy + a.size * 0.42 - a.y;
            var s = catEl.animate([
                { translate: '0 0', scale: '1', rotate: '0deg', filter: 'none', opacity: 1 },
                { translate: (dx * 0.6) + 'px ' + (dy * 0.6 - a.size * 0.15) + 'px', scale: '0.7', rotate: '-12deg', filter: 'hue-rotate(40deg) brightness(1.4)', opacity: 1, offset: 0.55 },
                { translate: dx + 'px ' + dy + 'px', scale: '0.05 0.4', rotate: '-25deg', filter: 'hue-rotate(90deg) brightness(3) blur(2px)', opacity: 0 }
            ], { duration: 520, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' });
            // 貓進去的那一下，縫被撐一下
            r.animate([{ scale: '1 1' }, { scale: '1.12 1.03', offset: 0.85 }, { scale: '1 1' }], { duration: 520, easing: 'ease-in-out' });
            return s.finished.catch(function () {});
        }).then(function () {
            var c = r.animate([
                { scale: '1 1', opacity: 1, filter: 'brightness(1)' },
                { scale: '0.04 1', opacity: 1, filter: 'brightness(2.5)', offset: 0.55 },
                { scale: '0.04 0', opacity: 0, filter: 'brightness(4)' }
            ], { duration: 300, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' });
            return c.finished.catch(function () {}).then(function () { if (arcT) clearInterval(arcT); });
        });
    }

    /* 揭開：大廳（隧道）淡掉，後面就是那個產品。 */
    function reveal() {
        if (done) return;
        root.classList.add('opening');
        if (hud) hud.style.opacity = '0';
        var spawnCat = HOMES[PAGE] && catStays();
        if (reduce) { fadeOut(); return; }
        var b = root.animate([{ opacity: 1, filter: 'brightness(1)' }, { opacity: 1, filter: 'brightness(1.8)', offset: 0.25 }, { opacity: 0, filter: 'brightness(1)' }],
            { duration: 520, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
        b.finished.catch(function () {}).then(function () {
            finish();
            if (spawnCat) Companion.spawn(true);
        });
    }

    function fadeOut() {
        root.classList.add('fade');
        setTimeout(function () { finish(); if (HOMES[PAGE] && catStays()) Companion.spawn(); }, 300);
    }

    /* ======================================================
     * 留在畫面上的那隻（只有小黑貓、而且只在「主頁」分頁；設定裡可以關）
     *
     * ★ 2026-10-16 深夜起：彰師電子不留貓（HOMES），切到其他分頁時藏起來（onHome()，看 <html data-cur-tab>）。
     * ★ 不只是「大廳之後」才有：直接打開小黑貓、或站內換頁回來，牠也在。
     * ★ 2026-10-17 改成「會跳的貓」（使用者要的）：
     *   - 地板只有兩種：畫面最底下一條，以及主頁上每個方框的頂邊（課表大卡、課表的每一格、今日提示列、時鐘、任務卡，見 PLAT_SEL）。
     *   - 每次出現（進站、從別的分頁切回主頁）都從畫面左邊跑進來，跳上課表那張大卡。
     *   - 自己會在方框上散步、走到方框邊邊跳到別的方框，或跳下地板（hopAct）。
     *   - 捲動時方框跟著動，站在上面的貓也跟著動。方框快被捲到頁首底下時，牠先跳到畫面裡別的方框（沒有就跳下地板）；
     *     方框往下捲過地板線時，牠順勢留在底部那條地板上；捲動停下來時如果在地板上，多半會跳回畫面中間的方框（afterScroll）。
     * ★ 位置全部用 JS 算（position: fixed＋transform），每一格讀「腳下那個方框」現在在螢幕的哪裡。
     *   只有在動的時候（走、跳、捲動後 0.3 秒內）才跑 requestAnimationFrame，坐著不動時不吃電。
     * ★ 3D 貓（lobby3d.js）照舊只讀這個格子的位置與動作，不用改。
     * ====================================================== */
    var Companion = (function () {
        var btn = null, timer = 0, bubbleT = 0, raf = 0, endT = 0, lastT = 0, scrollT = 0, watchT = 0, ro = null, mo = null, shown = false;
        var SIZE = 128;  // 一格 0.8m 見方，寫實版的貓坐著只佔三分之一：128px 的格子裡貓大約 45px 高（格子其他地方是透明的）
        var DROP_G = 2600;   // 從上方掉下來的重力加速度（px／秒²）：從畫面頂掉到 600px 處約 0.68 秒
        var FEET = SIZE * 0.025;
        var PAW_DROP = 0.14;   // 跳下最後一格前腳尖在格子地面以下幾格（0.112m ÷ 0.8m）   // 腳底在格子底往上 2.5%（跟 lobby3d.js 的 GROUND 同一個數，不然 3D 貓會浮在方框上或陷進去）
        /* 走路速度要跟腳步對上，不然腳會在地上滑：Blender 裡一步（一個循環）往前 0.14m（cat2_natural.py 的 WALK.stride），
           一格 0.8m＝SIZE px，一個循環 CAT.walk[1] 秒。 */
        var WALK = { name: 'walk', spd: 1, px: SIZE / 0.8 * 0.14 / CAT.walk[1] };
        /* 跑：一步往前 0.42m（cat2_idle2.py 的 RUN.stride），換算方式跟走路一樣，腳才不會在地上滑（約 200px／秒）。
           萬一 CAT.run 被拿掉，退回把走路加快 2.5 倍播。 */
        var RUN = CAT.run ? { name: 'run', spd: 1, px: SIZE / 0.8 * 0.42 / CAT.run[1] } : { name: 'walk', spd: 0.4, px: WALK.px / 0.4 * 1.6 };
        /* 跑步一圈真的推 1.28m，原速播（0.33 秒一圈）會到 600px／秒、一下就跑出畫面：放慢成 1.85 倍時間播，
           位移照著一起慢，一樣不滑步（約 330px／秒）。 */
        var RUN_SPD = 1.85;
        var GPX = 1850 * SIZE / 128;   // 跳躍用的重力（px／秒²）：11.56 m/s² 換成這一格的大小
        /* 匍匐前進：走路的動作檔放慢到 0.55 倍（腳一步一步蹭），往前的速度跟著打折，腳才不會在地上滑。 */
        var CRAWL = { name: 'crawl', spd: 1 / 0.55, px: WALK.px * 0.55 };
        /* 現在這隻的品種係數（見 BREED）；不是 3D 貓就當黑貓。 */
        function br() { return is3d(btn) ? breedOf(curCat()) : SPRITE; }
        /* 序列圖模式（沒有 3D 的瀏覽器）：序列圖是 Blender 照舊步幅算的，照舊的數字走才不滑。 */
        var SPRITE = { sprite: true };
        function gait(g) {
            var b = br(), m = SIZE / 0.8, cad = b.cad || 1;
            if (b.sprite) return g;
            if (g === RUN && b.gallop)       // 獵豹：旋轉飛奔，一圈 2.13m、1.0417s 的動作檔播成 0.75s
                return { name: 'gallop', spd: b.gallop, px: m * b.rs / (1.0417 * b.gallop) };
            if (g === RUN) {
                var r = b.run || 1;
                return { name: g.name, spd: RUN_SPD / r, px: m * (b.rs || 1.28) / (CAT.run[1] * RUN_SPD) * r };
            }
            var ws = (b.ws || 0.227) * (g === CRAWL ? (b.cr || 0.49) : 1);
            var cyc = CAT.walk[1] * g.spd;                  // 這個步態播一個循環要幾秒（匍匐是走路放慢）
            return { name: g.name, spd: g.spd / cad, px: m * ws / cyc * cad };
        }
        var EDGE = 28;   // 貓的中心離方框左右邊至少這麼遠（側身走路時身體約 60px 長，再近就半隻懸空）
        /* 哪些東西算「方框」。只認主頁上的：別的分頁、別的子分頁藏起來時寬高是 0，自然不算。
           ⚠️ 主頁改版（換 id、課表不再是 <table>）時這張表要跟著改，漏了不會報錯，只會「貓不上那個框」。 */
        var PLAT_SEL = '#page-home [id^="home-sub-"] > div, #page-home [id^="home-sub-"] > section, #scheduleNowNext, ' +
                       '#scheduleTable th, #scheduleTable td, #missionList > *, #home-user-hero .shrink-0';
        var WALL_ONLY = true;
        var LINES = ['喵', '喵～', '呼嚕呼嚕', '(=^･ω･^=)', '今天也要加油喵', '摸夠了沒'];

        /* 貓現在站在哪：cur＝腳下的方框（null＝底部地板）；rx＝在方框上的位置（離方框左邊幾 px），地板上就是螢幕 x。 */
        var state = 'sit', flip = 1, cur = null, rx = 0, air = null, mv = null, lastX = 0, lastY = 0;
        /* 被手指（滑鼠）提起來的時候：grab.lifted；放手就自由落體掉回牆上。 */
        var grab = null, dragged = false, HANG_PAW = 0.46;
        function held() { return !!(grab && grab.lifted); }

        function bottom() {
            var dock = D.getElementById('navDock');
            var base = 12;
            if (dock && H.classList.contains('nav-bottom') && !H.classList.contains('kb-open')) {
                var r = dock.getBoundingClientRect();
                /* ★ 2026-11-25：有城市背景時底部那條是一面女兒牆（lobby/city.js），#navDock 的上緣＝牆頂，
                   貓要踩在牆頂上（往下 3px 是壓頂的上面），不是浮在分頁列上面 8px。 */
                var lift = H.classList.contains('city-wall') ? -3 : 8;
                /* ★ 2026-11-26：牆頂多了一條「頂面」（city.js 的 #cityLedge，有厚度的那一片水泥），貓踩在頂面的中間偏前。 */
                var lg = D.getElementById('cityLedge'), lh = lg && lg.offsetHeight;
                if (lh) lift = lh * 0.5;   // 頂面深度的正中間（2026-11-26 從 0.55 改：配合下面 wallTilt 的鏡頭角度，影子剛好落在頂面裡）
                if (r.height) base = Math.max(base, W.innerHeight - r.top + lift);
            }
            return base;
        }
        function floorY() { return W.innerHeight - bottom(); }
        /* 牆頂那條頂面是用什麼角度看的（2026-11-26 GB：「牆面跟黑貓位置和拍攝視角不協調」）。
           頂面在畫面上有 lh px 高；女兒牆的壓頂大約 25cm 深（LEDGE_D），一公尺是 SIZE/0.8 px，
           所以鏡頭往下看的角度 = asin(lh ÷ 深度的 px)，手機（14px）約 20°、電腦（16px）約 24°。
           以前 3D 貓固定用 8°（序列圖的角度）：頂面看起來是從上往下看，貓卻幾乎是正側面，腳像踩在一條線上、跟地面對不起來。
           讀不到頂面（沒有城市背景）就不寫，lobby3d.js 回到 8°。 */
        var LEDGE_D = 0.25;
        function wallTilt() {
            if (!H.classList.contains('city-wall')) return '';
            var lg = D.getElementById('cityLedge'), lh = lg && lg.offsetHeight;
            if (!lh) return '';
            var k = Math.max(0.1, Math.min(0.6, lh / (SIZE / 0.8 * LEDGE_D)));
            return (Math.asin(k) * 180 / Math.PI).toFixed(1);
        }
        /* 方框頂邊要在這條線以下，貓才不會被黏在上面的頁首蓋住。
           坐著的 3D 貓（含耳朵）約半格高；只留 0.42 格的時候頭頂會被頁首切掉（測試頁上看到的），所以留 0.6 格。 */
        function topY() {
            var h = D.querySelector('header'), b = 0;
            if (h) { var r = h.getBoundingClientRect(); if (r.height && r.bottom > 0) b = r.bottom; }
            return b + SIZE * 0.6;
        }
        /* 右下角原本是「回到頂端」：有城市背景的時候那顆按鈕拿掉了（2026-11-26），整面牆都能走。 */
        function clampFloor(x) { return Math.max(44, Math.min(W.innerWidth - (H.classList.contains('city-wall') ? 44 : 96), x)); }
        /* 方框在螢幕上看得到的那一段；課表在手機上是橫向捲動的，被裁掉的部分不算。a～b 是貓的中心可以站的範圍。 */
        function view(el) {
            var r = el.getBoundingClientRect();
            if (!r.width || !r.height) return null;
            var a = Math.max(r.left, 0), b = Math.min(r.right, W.innerWidth);
            var clip = el.closest && el.closest('.schedule-scroll');
            if (clip) { var c = clip.getBoundingClientRect(); a = Math.max(a, c.left); b = Math.min(b, c.right); }
            return { el: el, r: r, top: r.top, a: a + EDGE, b: b - EDGE };
        }
        /* ★ 2026-11-26 GB：「限制貓咪只能在牆上移動」——不再跳上課表、方框，只在底部那面牆的頂面上活動。
           方框那一套（view／best／hop 到方框）留著沒拆，但 plats() 一律回空的，所以永遠只有地板（＝牆頂）。 */
        function plats() {
            if (WALL_ONLY) return [];
            var out = [], zt = topY(), zb = floorY() - 36;
            D.querySelectorAll(PLAT_SEL).forEach(function (el) {
                var v = view(el);
                if (v && v.top >= zt && v.top <= zb && v.b - v.a >= 16) out.push(v);
            });
            return out;
        }
        /* 畫面裡最適合站的方框：盡量在畫面中段、離貓近。都沒有就回 null（呼叫的人自己決定落地板）。 */
        function best(ex, x, y) {
            var zt = topY(), mid = zt + (floorY() - zt) * 0.45, out = null, bs = Infinity;
            plats().forEach(function (v) {
                if (v.el === ex) return;
                var px = Math.max(v.a, Math.min(v.b, x));
                var s = Math.abs(v.top - mid) * 0.5 + Math.abs(px - x) + Math.abs(v.top - y) * 0.35;
                if (s < bs) { bs = s; out = { el: v.el, rx: px - v.r.left, x: px }; }
            });
            return out;
        }
        /* 腳下那一段能走的範圍（跟 rx 同一套座標）。 */
        function span() {
            if (!cur) return [24, W.innerWidth - 96];
            var v = view(cur);
            return v ? [v.a - v.r.left, v.b - v.r.left] : null;
        }
        function feet() {
            if (!cur) return { x: rx, y: floorY() };
            var r = cur.getBoundingClientRect();
            return { x: r.left + rx, y: r.top };
        }
        function draw(x, y) {
            lastX = x; lastY = y;
            var tl = wallTilt(); if (btn.dataset.tilt !== tl) btn.dataset.tilt = tl;
            btn.style.transform = 'translate(' + (x - SIZE / 2).toFixed(1) + 'px,' + (y + FEET - SIZE).toFixed(1) + 'px) scaleX(' + flip + ')';
            btn.style.setProperty('--bc-flip', flip);
        }

        /* ---- 每一格：跳到一半就照拋物線走；站著就跟著腳下的方框，順便檢查方框還站不站得住 ---- */
        function kick(ms) {
            endT = Math.max(endT, performance.now() + (ms || 300));
            if (!raf && btn && shown) raf = requestAnimationFrame(tick);
        }
        function tick(now) {
            raf = 0;
            if (!btn || !shown) { lastT = 0; return; }
            var dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0;   // 分頁被切到背景再回來時不要一步瞬移
            lastT = now;
            if (held()) heldStep(dt);
            else if (air) flyStep(now);
            else { if (mv) walkStep(dt); if (!air) ground(); }
            if (air || mv || held() || now < endT) raf = requestAnimationFrame(tick);
            else lastT = 0;
        }
        function ground() {
            if (cur) {
                var v = view(cur);
                if (!v) { cur = null; rx = clampFloor(lastX); escape(lastX, lastY); return; }   // 方框不見了（切子分頁、重畫課表）
                var x = v.r.left + rx;
                if (v.top > floorY()) {
                    /* 方框往下捲過地板線：貓順勢站到地板上（看起來就是方框從牠腳下滑走）。 */
                    if (mv) mv.to += v.r.left;
                    cur = null; rx = x;
                } else if (v.top < topY() || x < v.a - EDGE || x > v.b + EDGE) {
                    escape(x, v.top); return;   // 快被頁首蓋住、或被橫向捲出去：跳走
                } else if (!mv && v.b >= v.a && (x < v.a || x > v.b)) {
                    rx = Math.max(v.a, Math.min(v.b, x)) - v.r.left;   // 方框變窄了：往內站一點
                }
            } else if (!mv) rx = clampFloor(rx);
            var p = feet();
            draw(p.x, p.y);
        }
        function escape(x, y) {
            mv = null;
            hop(best(cur, x, y) || { el: null, rx: clampFloor(x) }, false);
        }

        function aim(to) {
            if (!to.el) return { x: to.rx, y: floorY() };
            var r = to.el.getBoundingClientRect();
            return r.height ? { x: r.left + to.rx, y: r.top } : null;
        }
        /* 跳：crouch＝先蹲一下再跳（自己想跳的時候）；被捲動逼著跳的時候直接起跳。 */
        function hop(to, crouch) {
            clearTimeout(timer); mv = null;
            if (still()) { cur = to.el; rx = to.rx; air = null; state = 'sit'; play('idle'); kick(); return; }
            var g = aim(to);
            if (!g) { to = { el: null, rx: clampFloor(lastX) }; g = aim(to); }
            flip = g.x >= lastX ? 1 : -1;
            air = { sx: lastX, sy: lastY, to: to, t0: 0, wait: crouch ? 0.16 : 0.03, dur: 0, h: 0 };
            /* 往上跳（目標比腳高）用跳上，其他（平的、往下）用跳下 */
            air.down = !(g.y < lastY - 4);
            state = 'jump'; play(air.down ? 'jumpdown' : 'jumpup', true);
            kick();
        }
        function flyStep(now) {
            var a = air;
            if (!a.t0) a.t0 = now;
            var g = aim(a.to);
            if (!g) { a.to = { el: null, rx: clampFloor(lastX) }; g = aim(a.to); }   // 要跳上去的方框半路不見了：改落地板
            if (!a.dur && a.held) a.dur = 1;
            if (!a.dur) {
                var d = Math.hypot(g.x - a.sx, g.y - a.sy);
                if (a.drop) a.dur = Math.max(0.3, Math.min(0.95, Math.sqrt(2 * Math.max(0, g.y - a.sy) / DROP_G)));
                /* 往上跳：最高點要比目標高一截再落下來；往下跳：只往上彈一點點。 */
                a.h = a.drop ? 0 : (g.y < a.sy ? (a.sy - g.y) * 0.45 + 36 : 26 + Math.min(30, d * 0.05));
                /* 滯空時間照重力算（2026-12-03，以前是 0.28＋距離/1000 的直線）：上升到最高點 √(2·上升高度/g)，
                   再落到終點 √(2·下降高度/g)。夾在 0.32～0.85 秒：太短看不到動作，太長像飄。 */
                if (!a.drop) {
                    var ey0 = g.y - (a.down ? SIZE * pawDrop() : 0), peak = Math.min(a.sy, ey0) - a.h;
                    a.dur = Math.max(0.32, Math.min(0.85, Math.sqrt(2 * (a.sy - peak) / GPX) + Math.sqrt(2 * (ey0 - peak) / GPX)));
                }
            }
            var t = (now - a.t0) / 1000 - a.wait;
            if (t <= 0) { draw(a.sx, a.sy); return; }
            var u = Math.min(1, t / a.dur);
            /* 從上方掉下來：等加速度（越掉越快），不是拋物線 */
            if (a.drop) draw(a.sx + (g.x - a.sx) * u, a.sy + (g.y - a.sy) * u * u);
            /* 撲：平平的拋物線，前腳先到、落在同一個高度（不是跳下那種「前腳伸到下一層」） */
            else if (a.pounce) draw(a.sx + (g.x - a.sx) * u, a.sy + (g.y - a.sy) * u - a.h * 4 * u * (1 - u));
            /* 跳下：最後一格前腳往下伸，腳尖比格子的「地面」低約 0.14 格（cat2_jump3.py 的骨盆固定高度）。
               拋物線終點抬高這麼多，前腳剛好碰到下面那一層；落地換成 land 時才放到真正的地面。 */
            else {
                var ey = g.y - (a.down ? SIZE * pawDrop() : 0);
                draw(a.sx + (g.x - a.sx) * u, a.sy + (ey - a.sy) * u - a.h * 4 * u * (1 - u));
            }
            if (u >= 1) {
                cur = a.to.el; rx = a.to.rx; air = null;
                state = 'land'; play('land', true);
                /* 撲完：看一下四周（撲空了）；被放下來：落地後坐好。 */
                if (a.pounce && CAT.look) later(function () { loopAct('look', 1, 1); }, CAT.land[1] * 1000 + 60);
                else later(function () { sit(); }, CAT.land[1] * 1000 + 60);
                kick();
            }
        }
        /* 跳下最後一格前腳尖低於落點幾格：3D 貓照品種量（jumpdown 最後一格，AG #39），序列圖照舊 0.14 */
        function pawDrop() { var b = br(); return is3d(btn) && b.paw ? b.paw : PAW_DROP; }
        function walkStep(dt) {
            var dir = mv.to >= rx ? 1 : -1;
            rx += dir * mv.v * dt;
            if ((dir > 0 && rx >= mv.to) || (dir < 0 && rx <= mv.to)) {
                rx = mv.to;
                var f = mv.done; mv = null;
                if (f) f();
            }
        }
        function walkTo(to, g0, done) {
            flip = to >= rx ? 1 : -1;
            state = g0 === RUN ? 'run' : 'walk';
            var g = gait(g0);
            play(g.name, false, false, g.spd);
            mv = { to: to, v: g.px, done: done };
            kick();
        }

        /* ---- 牠自己決定接下來做什麼 ----
           坐著是「家」：從坐姿出發去東張西望、理毛、散步、趴下、跳去別的方框，做完一定回到坐姿。
           散步要先站起來（stand）、走完倒著播 stand 坐回去；趴下也一樣（liedown 正著播趴、倒著播起來）。
           所以序列圖之間永遠是同一個姿勢接同一個姿勢，不會「啪」一下換掉（跳是例外：被捲動逼著跳時來不及站起來）。 */
        function play(name, once, reverse, spd) { setSprite(btn, name, once, reverse, spd); }
        function later(fn, ms) { clearTimeout(timer); timer = setTimeout(function () { if (btn && shown && !air && !held()) fn(); }, ms); }
        function still() { return reduce || H.classList.contains('fx-lite'); }
        function sit(ms) {
            state = 'sit'; play('idle', false, false, speed());
            /* 大多數時候坐 4～12 秒，偶爾發呆久一點（15～30 秒） */
            later(choose, ms || (Math.random() < 0.2 ? 15000 + Math.random() * 15000 : 4000 + Math.random() * 8000) * (br().wait || 1));
        }
        /* 坐著的時候接下來做什麼：照權重抽，剛做過的兩件事權重降到四分之一（不會一直重複同一招），
           循環的動作播 1～3 輪、播放速度每次差一點（0.85～1.2 倍），坐著休息的時間也不固定。
           還沒算圖的動作（CAT 裡沒有）自動跳過。 */
        var recent = [];
        var ACTS = [
            ['look', 22, function () { loopAct('look', 1, 3); }],
            ['groom', 12, function () { loopAct('groom', 1, 3); }],
            ['wash', 10, function () { loopAct('wash', 1, 2); }],
            ['scratch', 7, function () { loopAct('scratch', 1, 2); }],
            ['tilt', 9, function () { onceAct('tilt'); }],
            ['stretch', 8, function () { onceAct('stretch'); }],
            ['yawn', 8, function () { onceAct('yawn'); }],
            ['meerkat', 7, function () { onceAct('meerkat'); }],
            ['walk', 16, function () { stroll(); }],
            ['crawl', 14, function () { crawl(); }],
            ['lie', 10, function () { liedown(); }],
            ['loaf', 10, function () { loaf(); }],
            /* 第四欄 1＝只有 3D 貓會做（CAT3），序列圖模式抽不到。 */
            ['wave', 5, function () { onceAct('wave'); }, 1],
            ['meow', 6, function () { onceAct('meow'); }, 1],
            ['blep', 5, function () { onceAct('blep'); }, 1],
            ['bat', 5, function () { onceAct('bat'); }, 1],
            ['knead', 5, function () { loopAct('knead', 1, 2); }, 1]
        ];
        function speed() { return 0.85 + Math.random() * 0.35; }
        function loopAct(name, lo, hi) {
            var k = speed(); state = name; play(name, false, false, k);
            later(function () { sit(); }, durOf(name) * 1000 * k * (lo + Math.floor(Math.random() * (hi - lo + 1))));
        }
        function onceAct(name) {
            state = name; play(name, true);
            later(function () { sit(1500 + Math.random() * 4000); }, durOf(name) * 1000);
        }
        function choose() {
            if (still()) return;
            preload(['look', 'groom', 'walk', 'run', 'stand', 'jumpup', 'jumpdown', 'land', 'lie', 'liedown', 'sleep', 'wash', 'scratch', 'tilt', 'stretch', 'yawn', 'meerkat', 'loaf', 'loafdown'].filter(function (n) { return CAT[n]; }));
            var b = br(), bw = b.w || {};
            /* 品種專屬的動作（兔猻的 tailwarm）：權重寫在 BREED，動作檔只有那幾隻的 glb 有，所以不放進共用的 ACTS。 */
            var acts = ACTS.concat((b.extra || []).map(function (e) { return [e[0], e[1], function () { loopAct(e[0], 1, 2); }, 2]; }));
            var pool = acts.filter(function (a) {
                if (bw[a[0]] === 0) return false;                 // 這種貓不做（獵豹不揣手、不踩奶）
                if (a[3] === 2) return is3d(btn);
                if (a[3]) return !!CAT3[a[0]] && is3d(btn);
                return (a[0] === 'hop' || a[0] === 'crawl' || CAT[a[0]]) && (a[0] !== 'loaf' || CAT.loafdown);
            });
            var tot = 0, w = pool.map(function (a) { var x = a[1] * (bw[a[0]] || 1) * (recent.indexOf(a[0]) >= 0 ? 0.25 : 1); tot += x; return x; });
            var r = Math.random() * tot, i = 0;
            while (i < pool.length - 1 && r >= w[i]) { r -= w[i]; i++; }
            recent.unshift(pool[i][0]); recent.length = Math.min(recent.length, 2);
            pool[i][2]();
        }
        function loaf() {
            state = 'loafdown'; play('loafdown', true);
            later(function () {
                state = 'loaf'; play('loaf', false, false, speed());
                later(function () {
                    state = 'loafdown'; play('loafdown', true, true);
                    later(function () { sit(); }, CAT.loafdown[1] * 1000);
                }, 6000 + Math.random() * 14000);
            }, CAT.loafdown[1] * 1000);
        }
        /* 在腳下這個方框（或地板）上走一段，最多 260px。方向要在站起來之前決定：
           stand 這段序列圖會從「朝前坐」轉成「側身」，轉錯邊的話一起步就啪一下翻面。 */
        function stroll() {
            var s = span();
            if (!s || s[1] - s[0] < 50) return sit();
            var lo = Math.max(s[0], rx - 260), hi = Math.min(s[1], rx + 260);
            var to = lo + (hi - lo) * Math.random();
            if (Math.abs(to - rx) < 24) return sit();
            flip = to >= rx ? 1 : -1; kick();
            state = 'stand'; play('stand', true);
            later(function () {
                walkTo(to, WALK, function () {
                    state = 'stand'; play('stand', true, true);
                    later(function () { sit(); }, CAT.stand[1] * 1000);
                });
            }, CAT.stand[1] * 1000);
        }
        /* 跳去別的方框：挑附近（左右 340px、上下 400px 內）的一個，近的機率高；站在方框上時也可能跳下地板。
           目標在方框外面的話，先走到方框上離目標最近的地方再跳（看起來是「走到邊邊、往下看、跳」）。 */
        function hopAct() {
            var opts = [], tot = 0;
            plats().forEach(function (v) {
                if (v.el === cur) return;
                var px = Math.max(v.a, Math.min(v.b, lastX + (Math.random() - 0.5) * 160));
                var dx = Math.abs(px - lastX), dy = Math.abs(v.top - lastY);
                var hr = br().hopR || 1;                    // 腿短的兔猻跳不了那麼遠、獵豹跳得比較遠
                if (dx > 340 * hr || dy > 400 * hr || (dy < 6 && dx < 40)) return;
                var w = 1 / (1 + (dx + dy) / 160);
                opts.push({ to: { el: v.el, rx: px - v.r.left }, x: px, w: w }); tot += w;
            });
            if (cur) {
                var fx = clampFloor(lastX + (Math.random() - 0.5) * 200), fw = 0.3;
                opts.push({ to: { el: null, rx: fx }, x: fx, w: fw }); tot += fw;
            }
            if (!opts.length) return sit();
            var r = Math.random() * tot, o = opts[0];
            for (var i = 0; i < opts.length; i++) { o = opts[i]; if ((r -= o.w) <= 0) break; }
            var go = function () { hop(o.to, true); };
            var s = span();
            if (cur && s) {
                var left = cur.getBoundingClientRect().left, off = Math.max(s[0], Math.min(s[1], o.x - left));
                if (Math.abs(off - rx) > 16) {
                    flip = off >= rx ? 1 : -1; kick();
                    state = 'stand'; play('stand', true);
                    later(function () { walkTo(off, Math.abs(off - rx) > 120 ? RUN : WALK, go); }, CAT.stand[1] * 1000);
                    return;
                }
            }
            flip = o.x >= lastX ? 1 : -1; kick();
            state = 'stand'; play('stand', true);
            later(go, CAT.stand[1] * 1000);
        }
        /* ---- 匍匐前進一段，然後往前撲（2026-11-26 GB 要的）----
           站起來 → 壓低身體慢慢往前蹭 120～220px → 停下來蹲低、屁股扭一扭 → 往前撲 70～110px → 落地 → 東張西望一下（撲空了）。
           方向挑空間夠的那邊；兩邊都不夠就不做。 */
        function crawl() {
            var s = span();
            if (!s) return sit();
            var b = br(), pd = b.pd || [70 * 0.8 / SIZE, 110 * 0.8 / SIZE];   // 序列圖：照舊 70～110px
            /* 撲的距離照品種（AG #39：用 jumpdown 伸展的身長算，兔猻 0.48～0.69m、獵豹 1.38～1.99m）；序列圖黑貓同黑貓 */
            var go = 120 + Math.random() * 100, jump = (pd[0] + Math.random() * (pd[1] - pd[0])) * SIZE / 0.8;
            var dir = Math.random() < 0.5 ? -1 : 1;
            if ((dir > 0 ? s[1] - rx : rx - s[0]) < go + jump) dir = -dir;
            var room = dir > 0 ? s[1] - rx : rx - s[0];
            if (room < 90) return sit();
            if (room < go + jump) { go = room * 0.62; jump = room * 0.38; }
            var to = rx + dir * go, land = rx + dir * (go + jump);
            flip = dir; kick();
            state = 'stand'; play('stand', true);
            later(function () {
                walkTo(to, CRAWL, function () {
                    /* 3D 貓有真的「扭屁股」（wiggle）就用它，扭完一輪再撲；序列圖照舊用 crouch（借趴姿）。
                       state 一樣叫 crouch：其他地方（被摸、捲動）只認這個名字。 */
                    var wg = is3d(btn);
                    state = 'crouch'; play(wg ? 'wiggle' : 'crouch');
                    later(function () { pounce(land); }, wg ? CAT3.wiggle * 1000 : 650 + Math.random() * 500);
                });
            }, CAT.stand[1] * 1000);
        }
        function pounce(x) {
            clearTimeout(timer); mv = null;
            x = clampFloor(x);
            flip = x >= rx ? 1 : -1;
            /* 弧高照品種（公尺），滯空時間照拋物線算：上去再下來＝2×√(2h/g)＝√(8h/g)。以前一律 0.42 秒，
               兔猻撲得低卻飄那麼久，像在月球上。 */
            var b = br(), h = b.ph ? b.ph * SIZE / 0.8 * (0.9 + Math.random() * 0.2) : 30 + Math.random() * 14;
            var dur = Math.sqrt(8 * h / GPX);
            air = { sx: lastX, sy: lastY, to: { el: null, rx: x }, t0: 0, wait: 0, dur: dur, h: h, pounce: true };
            state = 'jump'; play('pounce', true, false, dur / CAT.jumpdown[1]);
            kick();
        }
        function liedown() {
            state = 'liedown'; play('liedown', true);
            later(function () {
                state = 'lie'; play('lie');
                function rest() {
                    if (Math.random() < (br().nap || 0.5)) {
                        state = 'sleep'; play('sleep');
                        later(getUp, 12000 + Math.random() * 14000);
                    } else getUp();
                }
                later(function () {
                    /* 3D 貓趴著的時候偶爾翻肚皮撒嬌（roll 從趴姿開始、翻回趴姿），翻完再決定睡不睡。 */
                    if (is3d(btn) && Math.random() < (br().roll || 0.35)) {
                        state = 'roll'; play('roll', true);
                        later(function () { state = 'lie'; play('lie'); later(rest, 1500); }, CAT3.roll * 1000);
                    } else rest();
                }, CAT.lie[1] * 1000 * (2 + Math.floor(Math.random() * 3)));
            }, CAT.liedown[1] * 1000);
        }
        function getUp() {
            state = 'liedown'; play('liedown', true, true);
            later(function () { sit(); }, CAT.liedown[1] * 1000);
        }
        /* 捲動停下來：在地板上的話，多半跳回畫面中間的方框（使用者要「盡量出現在畫面中」）。睡著、趴著就讓牠待著。 */
        function afterScroll() {
            if (!btn || !shown || air || mv || still() || cur) return;
            if (!/^(sit|look|groom|wash|tilt|yawn|land|wave|meow|blep|bat|knead)$/.test(state) || Math.random() > 0.8) return;
            var t = best(null, lastX, lastY);
            if (t) hop(t, true);
        }

        /* ---- 出場：從畫面上方掉下來，落在課表那張大卡上（2026-10-22 起；之前是從左邊跑進來跳上去）----
           沒登入（沒有課表）、切在任務／倒數子分頁、或課表大卡的頂邊不在畫面裡：改跳上畫面裡最好的方框，再沒有就停在地板上。 */
        function homeSpot() {
            if (WALL_ONLY) return null;   // 2026-11-26 起只在牆上：從上方掉下來就落在牆頂
            var el = D.getElementById('home-user-schedule'), v = el && view(el);
            if (v && v.top >= topY() && v.top <= floorY() - 36 && v.b > v.a) {
                var x = Math.min(v.b, v.a + 30 + Math.random() * 60);
                return { el: el, rx: x - v.r.left, x: x };
            }
            return best(null, 140, floorY());
        }
        function enter() {
            clearTimeout(timer); air = null; mv = null;
            var home = homeSpot();
            if (still()) {
                if (home) { cur = home.el; rx = home.rx; } else { cur = null; rx = 60; }
                state = 'sit'; play('idle'); btn.style.backgroundPosition = '0 0';
                kick(); return;
            }
            /* 2026-10-22：從畫面上方掉下來（大廳的貓從隧道底掉出去之後，就是從這裡掉進首頁），落在課表大卡上；
               沒有大卡就落在畫面裡最好的方框，再沒有就落在地板。 */
            var to = home || { el: null, rx: clampFloor(80 + Math.random() * 120) };
            var x = to.el ? to.x : to.rx;
            cur = null; flip = 1; rx = x;
            draw(x, -8);   // 腳底在畫面上緣再上面一點：整格都還在畫面外
            air = { sx: x, sy: -8, to: to, t0: 0, wait: 0, dur: 0, h: 0, drop: true };
            state = 'jump'; play('fall');
            kick();
        }

        /* ★ 2026-11-26 GB：「貓咪只出現在首頁的課表頁，其他地方隱藏」——主頁的其他子分頁（任務、讀書計時、倒數…）也不出現。 */
        function onSchedule() {
            var e = D.getElementById('home-sub-schedule');
            return onHome() && (!e || !e.classList.contains('hidden'));
        }
        /* 只在主頁的課表出現；鍵盤彈出時先藏起來（不重演出場）；從別的分頁切回課表時重新從上面掉下來。 */
        function place() {
            if (!btn) return;
            var home = onSchedule();
            if (!home && grab) { clearTimeout(grab.holdT); grab = null; unhold(); }
            btn.style.display = home && !H.classList.contains('kb-open') ? '' : 'none';
            if (home && !shown) { shown = true; enter(); }
            else if (!home && shown) { shown = false; clearTimeout(timer); air = null; mv = null; }
            kick();
        }
        function idleLoop() {
            clearTimeout(timer);
            if (!btn) return;
            air = null; mv = null;
            if (still()) { state = 'sit'; play('idle'); kick(); return; }
            sit();
        }
        /* ---- 提起來（2026-11-26，參考荒野亂鬥大廳那隻氣球吉祥物）----
           按住不放（0.26 秒）或按著拖一下 → 貓被拎起來：前爪抓著手指、後腳亂踢，跟著手指走，
           手往旁邊甩的時候身體會落後、像鐘擺一樣晃回來。放手 → 自由落體掉回牆頂（甩著放會順勢往那邊飛一點），落地坐好。
           只是點一下還是「摸摸」（冒對話泡泡）。減少動態、省電模式不給拎（牠在那兩個模式本來就不動）。 */
        function onDown(e) {
            dragged = false;
            if (!btn || (e.button && e.button !== 0) || still() || air) return;
            grab = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, vx: 0, vy: 0, th: 0, w: 0, ang: 0, av: 0, lifted: false };
            try { btn.setPointerCapture(e.pointerId); } catch (_) {}
            grab.holdT = setTimeout(function () { if (grab && !grab.lifted) lift(); }, 260);
        }
        function onMove(e) {
            if (!grab || e.pointerId !== grab.id) return;
            grab.x = e.clientX; grab.y = e.clientY;
            if (!grab.lifted && Math.hypot(grab.x - grab.x0, grab.y - grab.y0) > 8) lift();
            if (grab.lifted) { if (e.cancelable) e.preventDefault(); kick(); }
        }
        function onUp(e) {
            if (!grab || e.pointerId !== grab.id) return;
            clearTimeout(grab.holdT);
            var g = grab; grab = null;
            if (g.lifted) { dragged = true; drop(g); }
        }
        function lift() {
            if (!grab || !btn) return;
            clearTimeout(timer); mv = null; air = null; cur = null;
            grab.lifted = true; grab.px = grab.x; grab.py = grab.y; flip = 1;
            btn.classList.add('held'); btn.classList.remove('talk');
            state = 'held'; play('held');
            heldStep(0);
            kick();
        }
        function unhold() {
            if (!btn) return;
            btn.classList.remove('held');
            btn.dataset.held = ''; btn.dataset.rot = ''; btn.dataset.av = '';
        }
        /* 拎著的每一格（2026-12-03 改成真的複擺，GB：「晃動幅度更符合物理一點」）。
           以前是「彈簧把角度拉向 手速×0.045」：手停下來身體就被彈簧硬拉回去，擺的週期、幅度都跟貓多大沒關係。
           現在是一個支點會動的複擺（physical pendulum）：
               θ'' = −(g − a_y)/L · sinθ − a_x/L · cosθ − 2ζω₀·θ' − c·|θ'|θ'
           θ 是身體偏離正下方的角度（身體往右偏為正）、a_x／a_y 是手指（支點）的加速度、L 是等效擺長 I/(m·d)。
           手往右一加速，等於有一股往左的慣性力推身體 → 身體落後、往左擺；手突然停，身體照慣性繼續往前甩過去再晃回來。
           手往上提（a_y < 0）等效重力變大、擺得快；往下放則變小，下放得比重力還快的話繩子會「鬆掉」，這裡夾在 0.25g 以上。
           ★ L 與 d 是我從每隻的 GLB 在 cat_hang 姿勢下用網格體積真的算出來的（PEND 那張表），不是猜的：
             黑貓 L＝0.357 m，週期 2π√(L/g) ≈ 1.1 秒；獵豹 0.586 m、1.4 秒。換成畫面上的公尺（已乘上 vis/bodyScale），
             大貓擺得比較慢，但不會慢到跟牠在畫面上的大小不配。
           ★ 每一格切成 ≤ 1/120 秒的小步（半隱式 Euler）：手機掉格（dt 到 0.1 秒）時一大步積分會越擺越大。 */
        var PEND = {   // [等效擺長 L（m）, 前爪到質心 d（m）]，畫面公尺
            black: [0.357, 0.274], white: [0.355, 0.272], yellow: [0.356, 0.273], orange: [0.376, 0.290], calico: [0.352, 0.269],
            ragdoll: [0.429, 0.328], siamese: [0.363, 0.281], mainecoon: [0.509, 0.386], cheetah: [0.586, 0.461], pallas: [0.438, 0.317]
        };
        var PEND_ZETA = 0.12, PEND_DRAG = 0.18, PEND_SOFT = 55 * Math.PI / 180, PEND_MAX = 80 * Math.PI / 180;
        function heldStep(dt) {
            var g = grab;
            if (dt > 0) {
                var pm = PEND[curCat()] || PEND.black, L = pm[0] * SIZE / 0.8;
                /* 手指的速度先濾一下（觸控點每格會抖 1～2px，直接微分兩次加速度全是雜訊），再對濾過的速度微分。 */
                var vxR = Math.max(-4000, Math.min(4000, (g.x - g.px) / dt)), vyR = Math.max(-4000, Math.min(4000, (g.y - g.py) / dt));
                g.px = g.x; g.py = g.y;
                var al = 1 - Math.exp(-dt * 25);
                var vx = g.vx + (vxR - g.vx) * al, vy = g.vy + (vyR - g.vy) * al;
                var ax = (vx - g.vx) / dt, ay = (vy - g.vy) / dt;
                g.vx = vx; g.vy = vy;
                /* 一下子甩很猛時（滑鼠一格跳 200px）加速度上限 3g，用 tanh 軟夾，不會一格就甩到頂。 */
                ax = 3 * GPX * Math.tanh(ax / (3 * GPX)); ay = 3 * GPX * Math.tanh(ay / (3 * GPX));
                var gEff = Math.max(0.25 * GPX, GPX - ay), w0 = Math.sqrt(GPX / L);
                var n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
                for (var i = 0; i < n; i++) {
                    var over = Math.abs(g.th) - PEND_SOFT;
                    var wall = over > 0 ? -40 * over * (g.th > 0 ? 1 : -1) : 0;   // 超過 55° 慢慢變硬（貓會縮起來，不會整隻翻上去）
                    var acc = -(gEff / L) * Math.sin(g.th) - (ax / L) * Math.cos(g.th) - 2 * PEND_ZETA * w0 * g.w - PEND_DRAG * Math.abs(g.w) * g.w + wall;
                    g.w += acc * h; g.th += g.w * h;
                    if (Math.abs(g.th) > PEND_MAX) { g.th = PEND_MAX * (g.th > 0 ? 1 : -1); g.w *= -0.3; }
                }
                /* 畫面的 rotate 是順時針為正；繞上面的抓點順時針轉，身體會往左。所以 角度 = −θ。 */
                g.ang = -g.th * 180 / Math.PI; g.av = -g.w * 180 / Math.PI;
            }
            btn.dataset.held = '1';
            btn.dataset.gx = g.x.toFixed(1);
            /* ★ 3D：cat_hang 這支的原點就在前爪（2026-12-03 用 FK 量過十隻：hand.L／R 在原點上下 2cm 以內），抓點直接給手指。
               以前這裡多加了 0.46 格（以為原點在腳底），3D 貓的前爪一直吊在手指下面一大截。 */
            btn.dataset.gy = g.y.toFixed(1); btn.dataset.rot = g.ang.toFixed(2); btn.dataset.av = g.av.toFixed(1);
            /* 按鈕（序列圖、點擊範圍）也跟著：上緣中間＝抓點 */
            lastX = g.x; lastY = g.y + SIZE * HANG_PAW;
            btn.style.transform = 'translate(' + (g.x - SIZE / 2).toFixed(1) + 'px,' + (g.y - SIZE * 0.14).toFixed(1) + 'px) rotate(' + g.ang.toFixed(1) + 'deg)';
            btn.style.setProperty('--bc-flip', 1);
        }
        /* 放手：從腳的位置自由落體掉到牆頂；甩著放的話往那邊多飛一點。放的地方比牆頂還低（拖到牆裡）就從牆頂上面一點點落下。 */
        function drop(g) {
            unhold();
            var fl = floorY(), sy = Math.min(g.y + SIZE * HANG_PAW, fl - 20);
            /* 甩著放：飛出去的是質心，速度＝手的速度＋擺動帶的切線速度（d·θ'·cosθ）。手停住、身體正往前甩的那一下放手，一樣會往前飛。 */
            var pm = PEND[curCat()] || PEND.black;
            var vRel = g.vx + pm[1] * (SIZE / 0.8) * (g.w || 0) * Math.cos(g.th || 0);
            var tx = clampFloor(g.x + Math.max(-180, Math.min(180, vRel * 0.18)));
            lastX = g.x; lastY = sy; rx = tx; cur = null;
            flip = tx >= g.x ? 1 : -1;
            draw(g.x, sy);
            air = { sx: g.x, sy: sy, to: { el: null, rx: tx }, t0: 0, wait: 0, dur: 0, h: 0, drop: true };
            state = 'jump'; play('fall');
            kick();
        }

        function poke() {
            if (dragged) { dragged = false; return; }   // 剛剛是拎起來放下，不是點一下
            if (!btn) return;
            var b = btn.querySelector('.bc-bubble');
            b.textContent = LINES[Math.floor(Math.random() * LINES.length)];
            btn.classList.add('talk');
            clearTimeout(bubbleT);
            bubbleT = setTimeout(function () { if (btn) btn.classList.remove('talk'); }, 1600);
            if (still() || air) return;
            /* 摸牠：坐著就跳一下；躺著、睡著就起來；走到一半（或正要走去邊邊跳）就停下來坐好。 */
            if (/^(sit|look|groom|wash|tilt|yawn|wave|meow|blep|bat|knead)$/.test(state)) {
                /* 3D 貓偶爾被摸到嚇一跳：炸毛拱背跳起來，落地是四腳站著，再倒著播 stand 坐回去。 */
                if (is3d(btn) && Math.random() < 0.25) {
                    state = 'startle'; play('startle', true);
                    later(function () {
                        state = 'stand'; play('stand', true, true);
                        later(function () { sit(); }, CAT.stand[1] * 1000);
                    }, CAT3.startle * 1000);
                } else {
                    state = 'land'; play('land', true); later(function () { sit(); }, CAT.land[1] * 1000 + 60);
                }
            }
            /* 站起來張望（meerkat）的時候被摸：只冒對話泡泡、讓牠自己看完坐回去。
               不能接 land（那是從坐姿跳的，站著的時候切過去會瞬間縮回坐姿），倒著播 meerkat 也不行（倒著是從坐姿開始又站起來一次）。 */
            else if (state === 'lie' || state === 'sleep' || state === 'roll') getUp();
            else if (state === 'walk' || state === 'run') {
                mv = null;
                state = 'stand'; play('stand', true, true); later(function () { sit(); }, CAT.stand[1] * 1000);
            }
        }
        function onScroll() {
            if (!btn) return;
            kick();
            clearTimeout(scrollT);
            scrollT = setTimeout(afterScroll, 280);
        }
        function onResize() { kick(); }
        /* 保險：每 0.8 秒看一眼腳下的方框還在不在、還站不站得住。
           ResizeObserver 只看得到 #page-home 長高變矮；課表重畫、某一格被換掉這種「大小沒變但方框換人」的事它看不到，
           沒有這一眼的話貓會一直站在已經不存在的方框位置上（空氣上）。只讀一次位置，不跑動畫。 */
        function watch() {
            clearTimeout(watchT);
            if (!btn) return;
            if (shown && !air && !mv && !raf && !held()) ground();
            watchT = setTimeout(watch, 800);
        }
        function spawn() {
            if (btn || !HOMES[PAGE] || !catStays() || !D.body) return;
            btn = D.createElement('button');
            btn.id = 'bcCat';
            btn.type = 'button';
            btn.setAttribute('aria-label', '摸摸黑貓');
            btn.title = '摸摸黑貓（設定 → 外觀可以請牠回家）';
            btn.style.setProperty('--size', SIZE + 'px');
            var bub = D.createElement('span');
            bub.className = 'bc-bubble';
            bub.setAttribute('aria-live', 'polite');
            btn.appendChild(bub);
            btn.addEventListener('click', poke);
            btn.addEventListener('pointerdown', onDown);
            btn.addEventListener('pointermove', onMove);
            btn.addEventListener('pointerup', onUp);
            btn.addEventListener('pointercancel', onUp);
            /* 在貓身上按下去不算「往左右撥換分頁」、也不算「往下拉重新整理」（那兩個都掛在 window 的 touchstart）。 */
            btn.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
            /* iPhone 的網址列收起來、跳出來時版面高度會變，但不一定有 resize：跟著 visualViewport 重算牆頂。 */
            if (W.visualViewport) W.visualViewport.addEventListener('resize', onResize);
            D.body.appendChild(btn);
            preload(['fall', 'run', 'walk', 'jumpup', 'jumpdown', 'land', 'stand']);
            load3d();
            want3d(btn, 29);   // 比貓的按鈕（30）低一層：泡泡要在貓上面，點擊本來就穿透畫布
            if (still()) btn.style.backgroundPosition = '0 0';
            W.addEventListener('resize', onResize);
            /* capture：課表在手機上是橫向捲動的 div，它的 scroll 不會冒泡到 window，用捕獲階段才收得到。 */
            W.addEventListener('scroll', onScroll, { capture: true, passive: true });
            /* 主頁內容長高變矮（課表畫好、切子分頁）時方框會移動，牠要跟著。 */
            try {
                var pg = D.getElementById('page-home');
                if (pg && W.ResizeObserver) { ro = new ResizeObserver(function () { kick(); }); ro.observe(pg); }
            } catch (e) {}
            place();
            watch();
            /* <html> 的 class 會因為很多事變（鍵盤彈出、分頁列搬家、深淺色）。
               位置每次都重算，但動作只在「省電」被切換時才重來——不然每變一次 class
               貓就從第一格重播，看起來像一直抽搐。 */
            var lite = H.classList.contains('fx-lite');
            mo = new MutationObserver(function () {
                place();
                var now = H.classList.contains('fx-lite');
                if (now !== lite) {
                    lite = now; idleLoop();
                    if (now && btn) btn.style.backgroundPosition = '0 0';
                    /* 省電模式：3D 貓收掉，換回序列圖的第一格；關掉省電再請 3D 回來。 */
                    if (btn) { if (now) want3d(null); else { load3d(); want3d(btn, 29); } }
                }
            });
            mo.observe(H, { attributes: true, attributeFilter: ['class', 'data-cur-tab'] });
            var sub = D.getElementById('home-sub-schedule');
            if (sub) mo.observe(sub, { attributes: true, attributeFilter: ['class'] });
        }
        function remove() {
            clearTimeout(timer); clearTimeout(scrollT); clearTimeout(watchT);
            if (raf) cancelAnimationFrame(raf);
            raf = 0; shown = false; air = null; mv = null;
            if (mo) { mo.disconnect(); mo = null; }
            if (ro) { ro.disconnect(); ro = null; }
            W.removeEventListener('resize', onResize);
            if (W.visualViewport) W.visualViewport.removeEventListener('resize', onResize);
            if (grab) { clearTimeout(grab.holdT); grab = null; }
            W.removeEventListener('scroll', onScroll, { capture: true });
            if (c3want && c3want.e === btn) want3d(null);
            if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
            btn = null;
        }
        /* act：叫牠現在做某個動作（tests 與除錯用，例如 BlackcatLobby.catAct('crawl')）。 */
        function act(n) {
            var a = ACTS.filter(function (x) { return x[0] === n; })[0];
            if (a && btn && shown && !air && !held()) { clearTimeout(timer); mv = null; a[2](); }
        }
        return { spawn: spawn, remove: remove, act: act };
    })();

    /* 設定頁用的開關（主站的 setLobbyCat 會叫這兩個）。 */
    W.BlackcatLobby = {
        showing: function () { return !!root && !done; },
        gated: function () { return gated; },
        catStays: catStays,
        catAct: function (n) { Companion.act(n); },
        setCatStay: function (on) {
            try { localStorage.setItem(CAT_KEY, on ? 'stay' : 'away'); } catch (e) {}
            if (on) Companion.spawn(true); else Companion.remove();
        }
    };

    if (mode !== 'none') start();
    else if (HOMES[PAGE]) readyP.then(function () { Companion.spawn(false); });
})();
