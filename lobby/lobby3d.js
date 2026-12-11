/* ==========================================================
 * 即時 3D 的黑貓（2026-10-16 晚）
 *
 * lobby.js 的序列圖貓還在，而且**所有走位都還是它在做**（跳上招牌的拋物線、掛著晃、撕開時跳到角落、
 * 角落那隻的散步）。這支只負責「把那個格子換成一隻即時算的 3D 貓」：
 * 每一格讀格子在螢幕上的位置、大小、正在播哪個動作，讓 3D 貓站在同一個地方做同一件事。
 * 這樣做的理由：
 *   - 3D 載不起來（舊手機沒有 WebGL2、網路慢、檔案抓不到）的時候，序列圖貓本來就在，什麼都不用退。
 *   - 走位邏輯只有一份。兩份的話，哪天改了跳躍的高度只改到一邊，3D 貓會跳到招牌旁邊的空氣上。
 *
 * 遊戲感來自三件事：每秒 60 格（動作之間 AnimationMixer 平滑混接，不是一格一格換圖）、
 * 走路時轉身面向前進方向、頭會轉向滑鼠／手指。
 *
 * 毛是遊戲常用的「分層毛皮」（shell fur）：同一個網格往外多畫 16 層，每層用雜訊挖掉更多洞，
 * 疊起來就是一根根往外的毛。毛的方向與長度是 Blender 算好、存在頂點顏色裡的
 * （RGB＝梳毛方向、A＝長度），跟預算圖那隻用的是同一份設定。
 *
 * 這支是 module，由 lobby.js 插一個 <script type="module"> 載入，載好後發 blackcat:3d 事件。
 * 不用 import()：那是語法，舊瀏覽器在解析 lobby.js 時就會整支壞掉，連序列圖貓都沒了。
 * ========================================================== */
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';

/* 毛的層數：手機少一點（每一層都是整隻貓再畫一次）。 */
/* ★ 2026-12-02 GB：手機的貓也要跟電腦一樣精細（原本手機 10 層）。代價是手機多畫六層毛，
     舊手機可能掉幀；要退回去改這一行就好。 */
const SHELLS = 16;
const FUR_LEN = 0.007;            // 公尺（2026-10-16 從 19mm 剪成 11.5mm；2026-11-26 再剪成 7mm，理由見 furMaterial 裡「毛邊」那段）
const FRAME_M = 0.8;              // 序列圖一格代表 0.8m 見方
const GROUND = 0.025;             // 序列圖裡地面在格子底往上 2.5% 的地方（Blender 的 CatCam 量的）
const TILT = THREE.MathUtils.degToRad(8);   // CatCam 往下看 8°（序列圖與主頁角落那隻用這個）
/* 2026-10-22：大廳的鏡頭改成從高處往下看（寬版在貓那裡往下 65°、直版 82°），3D 貓還用 8° 的話像從側面看，跟地面對不上。
   lobby.js 依貓在畫面上的高度查「那裡的鏡頭往下幾度」寫進 data-tilt（度），這裡照著轉；沒寫就是 8°。 */
const PINK = new THREE.Color('#ff2a6d'), CYAN = new THREE.Color('#00d8ff');
const RIM = { value: 1 };   // 邊光強度（所有毛層共用一個）
/* 毛的光澤（2026-11-17）。黑貓的毛幾乎不反射漫射光（底色只有 1%），以前整隻就是一塊黑色剪影，胸、腿、臉分不出來。
   真的黑貓看得出形狀靠的是「毛的反光」：光打在一根根順著同一個方向的毛上，會拉出一條條跟毛垂直的亮帶（背上、肩膀、頭頂那幾道）。
   做法是 Kajiya-Kay（1989，畫頭髮最老也最便宜的方法）：不用表面的法線算反光，改用「毛的方向」算——
   光與視線的半角向量跟毛越垂直越亮。這裡的值是整體強度，白天頁面上那隻調低一點（淺色底上太亮會像灰貓）。 */
const SHEEN = { value: 1 };
/* 隧道裡的翻滾（2026-11-17）：身體中心離腳底幾公尺（下墜姿勢四腳張開，中心大約在這裡）。繞這一點轉，不是繞腳底。 */
const TUMBLE_C = 0.17;

/* 每個動作預設面向哪裡（度）：0＝正對畫面，正的往畫面右邊轉。
   坐著的那幾個照序列圖（Blender 裡轉 200°＝往右偏 20°）；走路與跳改成真的側身。 */
const FACE = {
    /* ★ 2026-12-03 GB：「非走動的動作不要轉側面」。以前伸懶腰 70°、踩奶 65°、嚇一跳 85°、趴／睡 6～12° 都會自己轉身，
         坐在原地也一直轉來轉去。現在只有真的在水平移動的動作（走、跑、匍匐→扭屁股→撲、跳）轉側面，其他全部正對畫面。 */
    idle: 0, look: 0, groom: 0, wash: 0, scratch: 0, tilt: 0, yawn: 0, meerkat: 0,
    land: 0, stand: 0, hang: 0, tailwarm: 0,
    wave: 0, meow: 0, blep: 0, bat: 0,
    stretch: 0, knead: 0, startle: 0, roll: 0,
    lie: 0, liedown: 0, sleep: 0, loafdown: 0, loaf: 0, fall: 0,
    walk: 80, run: 85, gallop: 85, crawl: 82, crouch: 82, wiggle: 82,
    pounce: 90, jumpup: 90, jumpdown: 90,
    held: 0      // 被拎起來：2026-12-03 GB「臉朝向螢幕」（以前 165°，後頸朝鏡頭）。cat_hang 兩隻前爪在臉頰兩側，不擋臉。
};
/* 2026-11-26：主頁那隻貓的三個新動作，glb 裡沒有專屬的動作檔，用現成的拼：
   - crawl（匍匐前進）：走路的動作檔慢放，再疊一部分「趴著」的姿勢（POSE 的權重）→ 身體壓低、腳半彎著一步一步往前蹭。
   - crouch（撲之前蹲低、屁股左右扭）：走路停在第一格，疊更多「趴著」，臀部自己左右扭。
   - pounce（往前撲）：跳下（jumpdown）那支——前腳往前伸、後腳蹬直，剛好就是撲出去的樣子。
   - held（被提起來）：掛著（hang）那支——前爪抓著、後腳踢；錨點是前爪，lobby.js 給抓點與擺盪角度。 */
const CLIP = { crawl: 'walk', crouch: 'walk', pounce: 'jumpdown', held: 'hang' };
const POSE = { crawl: 0.8, crouch: 1.5 };
/* 坐著的尾巴：哪些動作要擺（權重）、每一節繞貓的垂直軸轉幾弧度、往哪邊（-1＝貓的左邊）。
   值是在測試頁從正上方看調的：-1 搭這組數字，尾巴從屁股往左側平伸、尾端那一勾被抵掉；轉更多會整條塞到身體底下看不到。 */
/* 2026-12-11 AG #67：補 liedown／loafdown。沒寫＝0，坐（1）→ 趴下過場（0）→ 趴（0.7）會先往右甩再甩回來，等於甩兩次。 */
const TAILWRAP = { idle: 1, look: 1, groom: 1, wash: 1, scratch: 0.6, tilt: 1, yawn: 1, land: 0.5, loaf: 1, sleep: 1, lie: 0.7,
                   liedown: 0.85, loafdown: 1, wave: 1, meow: 1, blep: 1, bat: 1 };
const TAIL_BEND = [0.25, 0.3, 0.2, 0.1, 0];
/* 坐著時尾巴偶爾慢慢掃一下（fidget）的節奏，各品種不同（AG #37 species_motion_spec.json，照真貓影片）：
   [最低 Hz, 最高 Hz, 最小幅度, 最大幅度(rad), 睡著時幅度, 最短間隔 ms, 最長間隔 ms]
   2026-12-10（AG #55，GB：尾巴還是轉太快）：頻率約降六成、幅度降三成、間隔拉長；fidget() 改 sin² 包絡，起止都是零速度。 */
const TAIL_FIDGET = {   // 2026-12-11 AG #67：再降一檔（最快的暹羅峰值約 14°/s）
    black:     [0.08, 0.14, 0.04, 0.08, 0.020,  8000, 20000],
    white:     [0.08, 0.13, 0.04, 0.07, 0.020,  8500, 20000],
    yellow:    [0.07, 0.13, 0.04, 0.07, 0.020,  8000, 20000],
    orange:    [0.06, 0.11, 0.03, 0.06, 0.015, 10000, 22000],
    calico:    [0.09, 0.15, 0.04, 0.08, 0.020,  7500, 18000],
    ragdoll:   [0.06, 0.10, 0.03, 0.06, 0.015, 10000, 22000],
    siamese:   [0.10, 0.17, 0.05, 0.09, 0.025,  6500, 16000],
    mainecoon: [0.06, 0.11, 0.03, 0.06, 0.015,  9500, 22000],
    cheetah:   [0.07, 0.12, 0.03, 0.06, 0.015,  9500, 22000],
    pallas:    [0.06, 0.10, 0.025, 0.05, 0.015, 11000, 24000]
};
const TAIL_SIDE = -1;
const LOOKS = { idle: 1, look: 1, lie: 1, land: 1, loaf: 1 };   // 這幾個動作頭可以轉去看游標

/* 把同一份幾何複製 n 份接起來，多一個 aH（第 i 份＝i/n）。順序是內層到外層：
   同一個 draw 裡照索引順序畫，內層先畫，跟以前「每層一個物件、renderOrder＝i」一樣。 */
function layeredGeometry(g, n) {
    const out = new THREE.BufferGeometry();
    const vc = g.attributes.position.count;
    for (const name in g.attributes) {
        const a = g.attributes[name];
        /* 量化過的 glb，屬性可能是交錯排在同一個 buffer 裡（InterleavedBufferAttribute）。
           ★ 讀原始數值（data.array[stride…]），不用 getX：getX 會把 normalized 的整數換算成小數，存回整數陣列就壞了。 */
        let one;
        if (a.isInterleavedBufferAttribute) {
            const d = a.data, sz = a.itemSize;
            one = new d.array.constructor(a.count * sz);
            for (let k = 0; k < a.count; k++) for (let c = 0; c < sz; c++) one[k * sz + c] = d.array[k * d.stride + a.offset + c];
        } else one = a.array;
        const arr = new one.constructor(one.length * n);
        for (let i = 0; i < n; i++) arr.set(one, i * one.length);
        out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
    }
    const h = new Float32Array(vc * n);
    for (let i = 0; i < n; i++) h.fill((i + 1) / n, i * vc, (i + 1) * vc);
    out.setAttribute('aH', new THREE.BufferAttribute(h, 1));
    const src = g.index ? g.index.array : null;
    const ic = src ? src.length : vc;
    const idx = (vc * n > 65535) ? new Uint32Array(ic * n) : new Uint16Array(ic * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < ic; k++) idx[i * ic + k] = (src ? src[k] : k) + i * vc;
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
}

function furMaterial(skinned, h, baseMap, furLen, layers, windU, windT, sizeK) {
    /* 鏡面反射壓低（specularIntensity）：毛層從側面看全是「掠射角」，標準材質在那裡反光接近 100%，
       背後的粉紅燈會把趴著的貓整片背照成紅的。
       ★ 2026-12-02 十種貓：有毛皮貼圖（baseMap）的用貼圖，黑貓（cat.glb 沒有貼圖）維持原本的近黑色；
         毛長每隻不同，寫在模型的 CatRig.extras.furLen（Antigravity 的 lobby3d_patch.md），沒有就用 FUR_LEN。 */
    const m = new THREE.MeshPhysicalMaterial({ color: baseMap ? 0xffffff : 0x0d0c10, map: baseMap || null, roughness: 0.8, metalness: 0, specularIntensity: 0.15 });
    /* ★ 省電（2026-12-02）：layers > 0 表示「好幾層殼合成一份幾何」（layeredGeometry），
         每個頂點帶自己是第幾層（aH，0～1），一次 draw 畫完全部的殼，不用每層各一個 SkinnedMesh。
         片段著色器裡原本的 uH 全部改讀 vHL（同一個三角形三個頂點的 aH 一樣，內插出來就是那一層）。 */
    if (layers) m.defines = { FUR_LAYERED: '' };
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uH = { value: h };
        sh.uniforms.uLen = { value: furLen || FUR_LEN };
        sh.uniforms.uPink = { value: PINK };
        sh.uniforms.uCyan = { value: CYAN };
        sh.uniforms.uRim = RIM;
        sh.uniforms.uSheen = SHEEN;
        sh.uniforms.uWind = windU || { value: 0 };
        sh.uniforms.uWindT = windT || { value: 0 };
        sh.uniforms.uSizeK = { value: sizeK || 1 };
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', `#include <common>
                attribute vec4 color;
                uniform float uH; uniform float uLen;
                uniform float uWind; uniform float uWindT; uniform float uSizeK;
                #ifdef FUR_LAYERED
                    attribute float aH;
                #endif
                varying vec3 vRest; varying float vL; varying vec3 vHair; varying float vNV; varying float vHL;`)
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
                {
                    #ifdef FUR_LAYERED
                        float uH = aH;
                    #endif
                    vHL = uH;
                    // 頂點顏色存的是 Blender 座標（Z 朝上）的梳毛方向，換成 glTF 的 Y 朝上
                    vec3 cb = color.rgb * 2.0 - 1.0;
                    vec3 comb = vec3(cb.x, cb.z, -cb.y);
                    #ifdef USE_SKINNING
                        comb = (skinMatrix * vec4(comb, 0.0)).xyz;
                    #endif
                    float L = color.a * 1.4 * uLen;
                    vec3 baseDir = normalize(objectNormal) * 0.8 + comb * (0.25 + uH);
                    vec3 hairGrad = normalize(objectNormal) * 0.8 + comb * (0.25 + 2.0 * uH);
                    vec3 furDisp = baseDir * uH * L;
                    // 下墜空氣阻力（v4.1）：用 modelMatrix 轉置把世界正上方 (+Y) 換回模型／耳朵本地座標，
                    // 並以 uSizeK 正規化波頻與風吹長度，確保 0.81x 兔猻～2.71x 獵豹全部等比自然不變形！
                    if (uWind > 0.001 && uH > 0.0) {
                        mat3 m3 = mat3(modelMatrix);
                        vec3 wDir = normalize(vec3(m3[0].y, m3[1].y, m3[2].y) + vec3(0.0, 1e-5, 0.0));
                        vec3 p1 = normalize(cross(wDir, abs(wDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
                        vec3 p2 = cross(wDir, p1);
                        vec3 pDisp = position * uSizeK;
                        float along = dot(pDisp, wDir);
                        float ph1 = along * 26.0 - uWindT * 24.0 + pDisp.x * 15.0;
                        float ph2 = along * 44.0 - uWindT * 37.0 - pDisp.z * 19.0;
                        vec3 flutter = (p1 * sin(ph1) + p2 * cos(ph2)) * 0.42 + wDir * (0.26 * sin(ph1 * 0.85));
                        // 換算成螢幕等比公尺再夾控：獵豹(sizeK=0.5)與兔猻(sizeK=1.31)風吹幅度一致、絕不膨脹變形或裂點
                        float dispL = L * uSizeK;
                        float dispLw = clamp(dispL * 1.05, 0.0075 * color.a, 0.0126 * max(color.a, 0.25));
                        float lw = dispLw / max(uSizeK, 0.25);
                        float bend = uH * (0.46 + 0.54 * uH) * uWind;
                        float bendD = (0.46 + 1.08 * uH) * uWind;
                        vec3 wVec = wDir * 2.00 + flutter * 0.68;
                        furDisp += (wVec * bend + normalize(objectNormal) * (0.28 * uH * uWind)) * lw;
                        hairGrad += wVec * bendD * 1.1;
                    }
                    transformed += furDisp;
                    vRest = position; vL = color.a;
                    // 這一層的毛往哪裡長（含風吹方向），轉到鏡頭座標給光澤用
                    vHair = normalMatrix * hairGrad;
                    // 這裡的法線跟視線差多少（輪廓上趨近 0），給片段著色器丟掉輪廓外層用
                    vNV = abs(normalize((modelViewMatrix * vec4(objectNormal, 0.0)).xyz).z);
                }`);
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>
                uniform vec3 uPink; uniform vec3 uCyan; uniform float uRim; uniform float uSheen; uniform float uWind;
                varying vec3 vRest; varying float vL; varying vec3 vHair; varying float vNV; varying float vHL;
                #define uH vHL
                float furR = 0.5;   // 這一根毛的亂數（光澤用它讓每根毛亮的位置差一點，才是一絲一絲的，不是一整片塑膠反光）
                float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
            .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
                if (uH > 0.0) {
                    if (vL < 0.02) discard;                       // 內耳之類不長毛的地方
                    /* ★ 輪廓上的外層直接丟掉（2026-12-02，十種貓）：長毛品種（緬因、布偶、兔猻）的毛長到 14mm，
                         側面輪廓上一層層殼會疊成看得出來的階梯直紋。越接近輪廓（vNV→0）只留越內層的毛。
                         一樣是硬切不用半透明（理由見下面 cov 那段）。 */
                    // 強風下墜時放寬輪廓外層毛殼（0.3 -> 0.90），讓往上飄的毛尖清晰拉出空氣阻力輪廓
                    if (uH > mix(mix(0.3, 0.90, uWind), 1.0, smoothstep(0.12, 0.5, vNV))) discard;
                    // 一根毛＝一個小格子；越外層留下來的毛越少、越細
                    /* ★ 毛邊（2026-11-26 GB：「黑貓身上毛邊」）。以前一根毛的格子是 1.9mm，貓在手機上一公尺才一兩百 px，
                         一根毛比一個像素還細；外層又只留零星幾根，畫出來是一圈亂跳的雜點、整隻貓像沾了灰，輪廓毛毛躁躁。
                         改成：毛短一點（FUR_LEN）、格子放大成 3.3mm（一撮一撮的），外層的毛不再細到變成單點
                         （半徑最多縮到 45%），而且大部分的毛都長到第七成高，輪廓是一圈整齊的短絨，不是零星的刺。 */
                    vec3 p = vRest * 300.0;
                    vec3 c = floor(p); vec3 f = fract(p) - 0.5;
                    float r = h13(c); furR = r;
                    vec3 j = (vec3(h13(c + 7.1), h13(c + 3.3), h13(c + 5.7)) - 0.5) * 0.5;
                    float d = length(f + j);
                    float rad = (0.62 + 0.06 * uWind) * (1.0 - (0.55 + 0.08 * uWind) * uH) * (0.7 + 0.4 * r);
                    float cov = smoothstep(rad, rad - 0.14, d) * step(uH, 0.55 + 0.5 * r + 0.08 * uWind * (r - 0.35));
                    // ★ 硬切，不用半透明：畫布是透明背景，半透明的毛尖會讓底下的街景「加亮」透上來，
                    //   整隻貓泛粉紅（alphaToCoverage 也一樣，寫進畫布的 alpha 還是小於 1）
                    if (cov < 0.45) discard;
                }`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                // 毛根暗、毛尖亮一點（毛之間互相遮光）。2026-11-26 從 0.4～1.3 收成 0.7～1.1：
                // 差太多的話每一撮毛尖都是一顆比旁邊亮的點，小貓看起來一身雜點（毛邊的另一半）。
                diffuseColor.rgb *= mix(0.7, 1.1, uH);`)
            .replace('#include <opaque_fragment>', `
                // 霓虹的邊光：畫面左邊的輪廓偏粉、右邊偏青（跟預算圖那隻、跟夜街的燈一致）
                vec3 vn = normalize(normal);
                // 只算朝左右的輪廓：背、頭頂朝上的面不算，不然趴著的貓整片背都會發光
                float fres = pow(1.0 - clamp(abs(vn.z), 0.0, 1.0), 5.0) * smoothstep(0.35, 0.9, abs(vn.x)) * (1.0 - smoothstep(0.0, 0.5, vn.y));
                vec3 rim = vn.x < 0.0 ? uPink : uCyan;
                outgoingLight += rim * fres * (0.05 + 0.25 * uH) * uRim;
                // 毛的光澤（Kajiya-Kay）。兩道：窄的一道偏白（毛的表面直接反光）、寬的一道很淡（光鑽進毛裡再出來，讓暗面不是死黑）。
                #if NUM_DIR_LIGHTS > 0
                {
                    vec3 hT = normalize(vHair);   // 2026-11-26 拿掉每根毛的方向亂數（原本 ±0.07）：亂數讓每根毛各自閃，貓小的時候變成一身白點
                    vec3 sheen = vec3(0.0);
                    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
                        vec3 hL = directionalLights[i].direction;
                        float th = dot(hT, normalize(hL + geometryViewDir));
                        float s = sqrt(max(0.0, 1.0 - th * th));
                        // 背光的那一面不亮；第 0 盞是主光，後面兩盞霓虹只給一點（全給的話趴著的貓整片背是粉紅的，2026-10-16 踩過）
                        float lit = smoothstep(-0.15, 0.55, dot(vn, hL)) * (i == 0 ? 1.0 : 0.22);
                        sheen += directionalLights[i].color * (pow(s, 30.0) * 0.07 + pow(s, 6.0) * 0.012) * lit;   // 2026-11-26 沒有亂數之後整片一起亮，強度跟上限都調低，不然像灰貓
                    }
                    /* ★ 每一層的光澤差不多亮（毛根只暗一點）。第一版越外層越亮：最外面幾層只剩最長的那幾根毛，
                         它們比旁邊（已經到頭的毛）亮好幾倍，各自變成一顆顆白點，貓縮小時像沾了一身頭皮屑。
                         再加一個上限，剛好正對光的毛也不會爆掉。 */
                    outgoingLight += min(sheen * uSheen * mix(0.75, 1.0, uH), vec3(0.022));
                }
                #endif
                #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'catfur' + (skinned ? 's' : 'm') + (baseMap ? 't' : 'k') + (layers ? 'L' : (h > 0 ? 'h' : 'b'));
    return m;
}

class Cat3D {
    constructor(gltf) {
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'lb-cat3d';
        this.canvas.setAttribute('aria-hidden', 'true');
        /* ★ 第一格真的畫出來之前畫布不露臉（2026-12-02 Antigravity 正式站巡檢）：登入完換貓的那一刻，
             大廳的貓位置閃出一塊約 365×344 的白方塊——新畫布已經掛上去、還沒畫第一格。
             WebGL 環境被瀏覽器收走（webglcontextlost）時也藏起來，不留一塊空的。 */
        this.drawn = false;
        this.canvas.style.visibility = 'hidden';
        this.canvas.addEventListener('webglcontextlost', () => { this.drawn = false; this.canvas.style.visibility = 'hidden'; });
        const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        r.outputColorSpace = THREE.SRGBColorSpace;
        r.setClearColor(0x000000, 0);
        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
        this.camera.position.z = 1000;
        // 燈：柔和的主光＋後方兩盞霓虹（粉、青）＋很暗的環境光（夜街的顏色）
        this.hemi = new THREE.HemisphereLight(0x8a7fb0, 0x1a1020, 0.5); this.scene.add(this.hemi);
        const key = new THREE.DirectionalLight(0xfff1e6, 1.6); key.position.set(0.6, 1.0, 1.2); this.scene.add(key);
        const p1 = new THREE.DirectionalLight(PINK, 0.5); p1.position.set(-1.0, 0.12, -0.5); this.scene.add(p1);
        const p2 = new THREE.DirectionalLight(CYAN, 0.45); p2.position.set(1.0, 0.08, -0.5); this.scene.add(p2);
        this.neon = [p1, p2]; this.night = 1;

        this.tilt = new THREE.Group(); this.tilt.rotation.x = TILT;
        this.turn = new THREE.Group(); this.tilt.add(this.turn);
        this.scene.add(this.tilt);
        const root = gltf.scene; this.turn.add(root);
        /* 體型（2026-12-02）：十種貓照真實肩高做的，獵豹是家貓的 2.7 倍——原樣畫在主頁牆頂會蓋掉兩三節課表、
           大廳裡也頂到畫布邊。畫面上的大小壓到家貓的 0.95～1.35 倍：看得出獵豹比較大、兔猻比較矮，但不擋東西。
           bodyScale 在 CatRig 的 extras（Antigravity 寫的）；黑貓沒有，就是 1。 */
        {
            const rig = root.getObjectByName('CatRig');
            const bs = (rig && rig.userData && rig.userData.bodyScale) || 1;
            /* 2026-12-02 GB：「兔猻的模型可以大一點」。上面那條公式只看肩高，腿短的兔猻反而被算成 0.98 倍（比黑貓小）。
               AG #37 在每隻的 CatRig.extras 寫了「畫面上要多大」（displayScale：兔猻 1.20、獵豹 1.35、緬因 1.22…），有就用它；
               一樣夾在 0.9～1.35，免得哪天寫錯一個數字整隻蓋住課表。 */
            const ds = rig && rig.userData && +rig.userData.displayScale;
            const vis = ds > 0 ? Math.min(1.35, Math.max(0.9, ds)) : Math.min(1.35, Math.max(0.95, 1 + (bs - 1) * 0.25));
            this.sizeK = vis / bs;
            this.vis = vis;
        }
        this.mixer = new THREE.AnimationMixer(root);
        this.clips = {};
        for (const c of gltf.animations) this.clips[c.name.replace(/^cat_/, '')] = c;
        this.actions = {};
        this.head = null; this.neck = null; this.eyes = []; this.ears = []; this.tailTip = []; this.tail = [];
        root.traverse((o) => {
            if (o.isBone && o.name === 'head') this.head = o;
            if (o.isBone && o.name === 'neck') this.neck = o;
            if (o.isBone && o.name === 'hips') this.hips = o;
            // GLTFLoader 會把名字裡的「.」拿掉：Blender 的 ear.L 在這裡叫 earL
            if (o.isBone && /^ear\.?[LR]$/.test(o.name)) this.ears.push(o);
            if (o.isBone && /^tail[345]$/.test(o.name)) this.tailTip.push(o);
            if (o.isBone && /^tail[1-5]$/.test(o.name)) this.tail[+o.name.slice(4) - 1] = o;
            if (/^Cat3D(Iris|Cornea|Eye)_/.test(o.name)) this.eyes.push(o);
            if (o.isMesh) o.frustumCulled = false;
        });
        this.eyeScale = this.eyes.map((o) => o.scale.clone());
        /* 眼睛的反光點（2026-11-17）。角膜是幾乎全透明的一層（alpha 0.08），主光在上面打出的亮點也跟著被乘成 8%，等於沒有——
           眼睛看起來像兩片貼上去的黃色貼紙。沒有那個亮點的眼睛是「死的」，畫人像、做角色第一件事就是點它。
           做法：亮點多亮，那裡就多不透明。粗糙度從 0.02 放到 0.16：0.02 的亮點比一個像素還小，貓不大的時候會閃爍。 */
        root.traverse((o) => {
            if (!o.isMesh || !/^Cat3DCornea_/.test(o.name)) return;
            const m = o.material = o.material.clone();
            m.roughness = 0.16; m.depthWrite = false;
            m.onBeforeCompile = (sh) => {
                sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
                    diffuseColor.a = clamp(diffuseColor.a + dot(reflectedLight.directSpecular, vec3(0.3333)) * 0.9, 0.0, 1.0);
                    #include <opaque_fragment>`);
            };
            m.customProgramCacheKey = () => 'catcornea';
        });
        /* 鬍鬚：一根不到一個像素寬，貓小的時候斷成一串點，在臉旁邊像毛邊（2026-11-26）。調淡成半透明。 */
        root.traverse((o) => {
            if (!o.isMesh || !o.material || o.material.name !== 'W_Whisker') return;
            o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.4; o.material.depthWrite = false;
        });
        this.wind = 0; this.windU = { value: 0 }; this.windT = { value: 0 }; this.fallAge = 0;
        this.buildFur(root);
        this.buildAirStreaks();
        // 地上的影子：一片放射漸層的圓
        const sc = document.createElement('canvas'); sc.width = sc.height = 64;
        const g = sc.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
        gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
        this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
        this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.002; this.shadow.renderOrder = -1;
        this.tilt.add(this.shadow);

        this.yaw = THREE.MathUtils.degToRad(20);
        this.cur = null; this.curKey = '';
        this.prevName = ''; this.chain = null; this.heldState = null; this.dropTilt = null;
        this.look = { x: 0, y: 0, t: -1e9 }; this.lookAmt = new THREE.Vector2();
        this.base = null;
        this.blinkT = performance.now() + 2500;
        this.el = null; this.clock = new THREE.Clock(); this.running = false;
        this.onPointer = (e) => { this.look.x = e.clientX; this.look.y = e.clientY; this.look.t = performance.now(); };
        window.addEventListener('pointermove', this.onPointer, { passive: true });
        window.addEventListener('pointerdown', this.onPointer, { passive: true });
        document.addEventListener('visibilitychange', () => { if (!document.hidden && this.el && !this.dead) this.loop(); });
        r.compile(this.scene, this.camera);
    }

    buildFur(root) {
        const bodies = [], ears = [];
        root.traverse((o) => {
            if (o.isSkinnedMesh && /Body/.test(o.name)) bodies.push(o);
            // 耳朵有內側（W_EarInner，不長毛）與外側（W_Skin）兩塊；只有外側長毛
            else if (o.isMesh && o.material && o.material.name === 'W_Skin' && o.geometry.attributes.color && /Ear/.test(o.name + (o.parent && o.parent.name))) ears.push(o);
        });
        const rig = root.getObjectByName('CatRig');
        const furLen = (rig && rig.userData && rig.userData.furLen) || FUR_LEN;
        for (const b of bodies) {
            const map = (b.material && b.material.map) || null;
            b.material = furMaterial(true, 0, map, furLen);
            /* 十六層殼合成一個物件、一次畫完（2026-12-02 省電；以前是十六個 SkinnedMesh、每格十七次 draw）。 */
            const s = new THREE.SkinnedMesh(layeredGeometry(b.geometry, SHELLS), furMaterial(true, 1, map, furLen, SHELLS, this.windU, this.windT, this.sizeK));
            s.name = b.name + '_fur';
            s.bind(b.skeleton, b.bindMatrix); s.frustumCulled = false; s.renderOrder = 1;
            s.position.copy(b.position); s.quaternion.copy(b.quaternion); s.scale.copy(b.scale);
            b.parent.add(s);
        }
        for (const e of ears) {
            const map = (e.material && e.material.map) || null;
            e.material = furMaterial(false, 0, map, furLen);
            const s = new THREE.Mesh(layeredGeometry(e.geometry, SHELLS / 2), furMaterial(false, 1, map, furLen, SHELLS / 2, this.windU, this.windT, this.sizeK));
            s.frustumCulled = false; s.renderOrder = 1; e.add(s);
        }
    }

    /* 下墜氣流線（v4.1）：18 條穿插在貓身前後、帶空氣繞流微彎弧度與兩端淡出的 3D 上升氣流絲線（單一 LineSegments draw call），平時隱藏。 */
    buildAirStreaks() {
        const N = 18, SEGS = 3;
        const pos = new Float32Array(N * SEGS * 2 * 3), col = new Float32Array(N * SEGS * 2 * 3);
        const seed = [];
        for (let i = 0; i < N; i++) {
            const ang = (i / N) * Math.PI * 2 + (i % 3) * 0.37;
            const rad = 0.24 + ((i * 37) % 100) / 100 * 0.42;
            const front = (i % 3 === 0);
            seed.push({
                x: Math.cos(ang) * rad,
                z: (front ? 0.22 : -0.26) + ((i * 19) % 10) * 0.015,
                y0: ((i * 53) % 100) / 100 * 2 - 1,
                spd: 2.8 + ((i * 29) % 100) / 100 * 2.0,
                len: 0.26 + ((i * 17) % 100) / 100 * 0.28,
                tone: i % 4
            });
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
        const lines = new THREE.LineSegments(g, m);
        lines.visible = false; lines.frustumCulled = false; lines.renderOrder = 3;
        this.scene.add(lines);
        this.airStreaks = { lines, g, m, pos, col, seed, segs: SEGS };
    }

    /* 讓 3D 貓跟著一個序列圖格子（lobby.js 的 .lb-cat 或 #bcCat）走。 */
    follow(el, zIndex) {
        this.el = el;
        if (this.night == null || el.id === 'bcCat') this.night = el.id === 'bcCat' ? 0 : 1;   // 一開始就在角落的話不要先閃一下粉紅
        el.classList.add('is3d');
        if (!this.canvas.parentNode) document.body.appendChild(this.canvas);
        this.canvas.style.zIndex = String(zIndex);
        this.curKey = '';
        this.loop();
    }
    detach(el) {
        if (el && el !== this.el) return;
        if (this.el) this.el.classList.remove('is3d');
        this.el = null;
        if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    }

    /* 換貓（2026-12-02）：舊的那隻要整個收掉——每隻貓有自己的 WebGL 畫布，
       不收的話換幾次就會撞到瀏覽器的 WebGL 上限（Chrome 大約 16 個），最舊的那個會被強制關掉。 */
    destroy() {
        this.detach();
        this.dead = true;
        window.removeEventListener('pointermove', this.onPointer);
        window.removeEventListener('pointerdown', this.onPointer);
        this.scene.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
            const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
            for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
        });
        this.renderer.dispose();
        try { this.renderer.forceContextLoss(); } catch (e) {}
    }

    startClip(name, once, reverse, spd, fade) {
        const cn = CLIP[name] || name, clip = this.clips[cn];
        if (!clip) return null;
        const a = this.actions[cn] || (this.actions[cn] = this.mixer.clipAction(clip));
        const prev = this.cur;
        a.reset();
        a.setEffectiveWeight(1);
        a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = true;
        a.timeScale = (reverse ? -1 : 1) / (spd || 1);
        if (reverse) a.time = clip.duration;
        if (name === 'crouch') { a.timeScale = 0; a.time = clip.duration * 0.15; }
        a.play();
        if (prev && prev !== a) prev.crossFadeTo(a, fade != null ? fade : (/^jump|pounce/.test(name) || name === 'hang' || name === 'held' ? 0.1 : 0.25), false);
        this.cur = a;
        return clip;
    }

    play(name, once, reverse, spd) {
        const prev = this.prevName;
        this.prevName = name;
        if (this.chain && this.chain.holdFor && this.chain.holdFor.test(name)) {
            this.chain.next = { name, once, rev: reverse, spd };
            return;
        }
        this.chain = null;
        const setChain = (cn, revC, spdC, fadeIn, fadeOut, next, holdFor) => {
            const c = this.startClip(cn, true, revC, spdC, fadeIn);
            if (!c) return false;
            this.chain = { cn, left: Math.max(0.05, c.duration * (spdC || 1) - (fadeOut || 0.08) * 0.5), fadeNext: fadeOut || 0.1, next, holdFor };
            return true;
        };
        if (name === 'held' && prev && prev !== 'held' && this.clips.pickup) {
            if (setChain('pickup', false, 0.85, 0.06, 0.08, { name, once, rev: reverse, spd })) return;
        } else if (name === 'fall' && prev === 'held' && this.clips.throw_drop) {
            if (this.heldState && (Math.abs(this.heldState.rot) > 0.5 || Math.abs(this.heldState.av) > 5)) {
                this.dropTilt = { rot: this.heldState.rot, av: this.heldState.av * 0.28, t: 0, dur: 0.38 };
            }
            if (setChain('throw_drop', false, 0.88, 0.05, 0.10, { name, once, rev: reverse, spd })) return;
        } else if (name === 'land' && prev === 'fall' && this.clips.drop_land) {
            this.dropTilt = null;
            if (setChain('drop_land', false, 1.0, 0.06, 0.12, null, /^(idle|look)$/)) return;
        } else if (name === 'land' && prev === 'pounce' && this.clips.pounce_land) {
            if (setChain('pounce_land', false, 1.0, 0.07, 0.12, null, /^(idle|look)$/)) return;
        } else if (name === 'sleep' && prev === 'lie' && this.clips.curl) {
            if (setChain('curl', false, 1.0, 0.12, 0.12, { name, once, rev: reverse, spd })) return;
        } else if (name === 'liedown' && reverse && prev === 'sleep' && this.clips.curl) {
            if (setChain('curl', true, 0.50, 0.08, 0.10, { name, once: true, rev: true, spd: 0.72 })) return;
        } else if ((name === 'run' || name === 'gallop') && /^(idle|look|groom|wash|tilt|yawn|meow|wave|blep|bat|scratch)$/.test(prev) && this.clips.sprint_start) {
            if (setChain('sprint_start', false, 0.75, 0.06, 0.08, { name, once, rev: reverse, spd })) return;
        } else if (name === 'crawl' && prev === 'stand' && this.clips.stalk_drop) {
            if (setChain('stalk_drop', false, 0.76, 0.08, 0.12, { name, once, rev: reverse, spd })) return;
        }
        this.startClip(name, once, reverse, spd);
    }

    stepChain(dt) {
        if (!this.chain) return;
        this.chain.left -= dt;
        if (this.chain.left <= 0) {
            const nx = this.chain.next, fn = this.chain.fadeNext;
            this.chain = null;
            if (nx) this.startClip(nx.name, nx.once, nx.rev, nx.spd, fn);
        }
    }

    /* 讀格子的狀態：播哪個動作、在螢幕哪裡、多大、面向哪邊。 */
    sync() {
        const el = this.el; if (!el || !el.isConnected) return null;
        const d = el.dataset, name = d.sprite || 'idle';
        const key = name + '|' + (d.t || '');
        if (key !== this.curKey) { this.curKey = key; this.play(name, d.once === '1', d.rev === '1', parseFloat(d.spd) || 1); }
        const cs = getComputedStyle(el);
        const m = cs.transform && cs.transform !== 'none' ? new DOMMatrix(cs.transform) : new DOMMatrix();
        const size = el.offsetWidth * Math.hypot(m.a, m.b);
        if (!size || cs.display === 'none') return null;
        const flipped = m.a < 0;
        let ax, ay, rot = 0, av = 0, ground = true;
        const grip = el.parentNode;
        if (d.tumble) {
            /* 隧道裡翻滾：錨點是身體中心（不是腳底），整隻繞著它轉。格子本身不轉了（lobby.css 的 .bob.is3d 關掉 CSS 那個平面的旋轉），
               所以量到的框就是格子原本的位置；抵達時 lobby.js 用 translate 讓牠掉出去，這裡跟著框走。 */
            const r = el.getBoundingClientRect();
            return { name, ax: r.left + r.width / 2, ay: r.bottom - (GROUND + TUMBLE_C / FRAME_M) * size, size, rot: 0, face: 0, ground: false, tumble: true, tilt: TILT, opacity: parseFloat(cs.opacity) };
        }
        if (d.held) {
            // 被提起來：前爪就是手指抓的地方（lobby.js 算好放在 data-gx／gy），整隻跟著手指擺盪（data-rot）
            ax = parseFloat(d.gx) || 0; ay = parseFloat(d.gy) || 0; ground = false; rot = parseFloat(d.rot) || 0;
            av = parseFloat(d.av) || 0;
        } else if (grip && grip.classList && grip.classList.contains('lb-grip')) {
            // 掛在招牌上：前爪就是抓點；整隻跟著招牌晃，再加上自己的擺盪
            const g = grip.getBoundingClientRect(); ax = g.left; ay = g.top; ground = false;
            rot = (parseFloat(getComputedStyle(grip.parentNode).rotate) || 0) + (parseFloat(cs.rotate) || 0);
        } else {
            const r = el.getBoundingClientRect();
            ax = r.left + r.width / 2; ay = r.bottom - GROUND * size;
        }
        let face = FACE[name] != null ? FACE[name] : 0;   // 表裡沒有的動作一樣正對畫面（GB：非走動的不轉側面）
        if (flipped) face = -face;
        /* data-face：大廳跑向洞口時，lobby.js 直接給真正的朝向（已含左右），蓋過上面的預設與翻面 */
        if (d.face) face = parseFloat(d.face);
        const tilt = d.tilt ? THREE.MathUtils.degToRad(parseFloat(d.tilt)) : TILT;
        return { name, ax, ay, size, rot, av, face, ground, tilt, opacity: parseFloat(cs.opacity) };
    }

    loop() {
        if (this.running) return;
        this.running = true;
        this.clock.getDelta();
        const tick = () => {
            if (!this.el || document.hidden) { this.running = false; return; }
            requestAnimationFrame(tick);
            const s = this.sync();
            if (!s) { this.canvas.style.visibility = 'hidden'; return; }
            /* 省電：角落那隻安靜坐著（沒在走、沒在跳、游標也沒在動）時改成每秒 20 格。
               大廳裡、或牠在動的時候維持 60 格——遊戲感就是靠這個。 */
            this.odd = ((this.odd | 0) + 1) % 3;
            const calm = this.el.id === 'bcCat' && !this.chain && !this.dropTilt && this.wind < 0.02 && !/walk|run|stand|jump|land|liedown|loafdown|stretch|scratch|meerkat|crawl|crouch|pounce|held|knead|startle|wiggle|roll/.test(s.name) && performance.now() - this.look.t > 3000;
            if (calm && this.odd) return;      // 2026-12-02 省電：從每秒 30 格再降到 20 格（坐著只有呼吸，20 格看不出差別）
            this.draw(s, Math.min(this.clock.getDelta(), 0.08));
        };
        requestAnimationFrame(tick);
    }

    draw(s, dt) {
        const F = s.size;                      // 一格（0.8m）在螢幕上幾 px
        if (s.tumble) return this.drawTumble(s, dt);
        if (this.tumbleT0) {
            this.tumbleT0 = 0; this.tilt.position.set(0, 0, 0); this.tilt.rotation.set(0, 0, 0);
            // 翻滾時 yaw 一路累加了好幾圈：收回 ±180° 內，不然接下來角落那隻會原地倒轉好幾圈才面向前面
            this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
        }
        /* 畫布依品種體型（vis）等比放寬（v4.2）：獵豹（vis 1.35）、緬因（1.22）側身奔撲／伸懶腰時
           尾巴不再穿出畫布左右或上緣；被拎起（held）與剛放手下墜（fall / throw_drop）亦保留足夠上下餘裕不斬尾。 */
        const pad = Math.max(1, this.vis || 1);
        const big = s.name === 'held' ? pad : 0;
        const drop = (!big && (s.name === 'fall' || (this.chain && this.chain.cn === 'throw_drop'))) ? pad : 0;
        const W = Math.ceil(F * (big ? 2.4 * big : 2.0 * pad)), H = Math.ceil(F * (big ? 1.95 * big : (drop ? 2.15 * drop : 1.78 * pad)));
        const cv = this.canvas;
        if (cv._w !== W || cv._h !== H) { this.renderer.setSize(W, H, false); cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv._w = W; cv._h = H; }
        // 畫布跟著貓走：腳（或掛著時的前爪）落在畫布裡固定的位置
        /* 腳在畫布裡的位置：側面看時貓幾乎都在腳的上方（0.86）；越往下看，朝鏡頭那一半身體（頭或屁股）會投影到腳的下方，
           腳要往上挪，不然面向鏡頭時頭會被畫布切掉；放手下墜過場則取 0.62 留出下方尾長空間。 */
        const ox = W / 2, oy = drop ? H * 0.62 : (s.ground ? H * (0.86 - 0.3 * Math.max(0, Math.sin(s.tilt) - Math.sin(TILT))) : H * 0.14);
        cv.style.transform = 'translate3d(' + (s.ax - ox).toFixed(1) + 'px,' + (s.ay - oy).toFixed(1) + 'px,0)';
        cv.style.visibility = this.drawn ? '' : 'hidden';
        cv.style.opacity = s.opacity < 1 ? String(s.opacity) : '';
        const cam = this.camera; cam.left = -ox; cam.right = W - ox; cam.top = oy; cam.bottom = oy - H; cam.updateProjectionMatrix();
        this.tilt.scale.setScalar(F / FRAME_M * this.sizeK);
        this.tilt.rotation.x = s.tilt;
        let effRot = s.rot;
        if (s.name === 'held') { this.heldState = { rot: s.rot, av: s.av }; this.dropTilt = null; }
        else if (this.dropTilt) {
            this.dropTilt.t += dt;
            const u = this.dropTilt.t / this.dropTilt.dur;
            if (u >= 1 || s.name !== 'fall') this.dropTilt = null;
            else effRot = (this.dropTilt.rot + this.dropTilt.av * Math.min(this.dropTilt.t, 0.12)) * (1 - u) * (1 - u);
        }
        this.tilt.rotation.z = THREE.MathUtils.degToRad(-effRot);
        // 轉身：慢慢轉過去（走到一半掉頭會看到牠轉身），不是瞬間翻面
        const target = THREE.MathUtils.degToRad(s.face);
        this.yaw += (target - this.yaw) * Math.min(1, dt * (/^jump|pounce|held/.test(s.name) ? 14 : 6));
        this.turn.rotation.y = Math.PI + this.yaw;   // 模型本來背對鏡頭（Blender 裡面向 +Y）
        this.shadow.visible = s.ground && !/^jump|pounce/.test(s.name);
        /* 主頁那隻在牆頂上：頂面只有約 25cm 深，原本 30cm 深的影子會溢出頂面、掛到牆的正面上，壓扁一點。 */
        this.shadow.scale.y = this.el && this.el.id === 'bcCat' ? 0.6 : 1;
        // 上一格加在頭上的轉動先還原，再讓動作覆寫（某些動作沒有頭的軌道時才不會越轉越多）
        if (this.base) { this.neck.quaternion.copy(this.base[0]); this.head.quaternion.copy(this.base[1]); }
        /* 霓虹燈只在夜街上：角落那隻貓待在一般頁面（多半是白天的淺色底），粉紅與青色的燈還開著的話，
           身上會有一大片粉紅，像沾到顏料（2026-10-16 在正式站放大看到的）。換成一般的室內光，邊光留一點點。 */
        const night = this.el && this.el.id === 'bcCat' ? 0 : 1;
        this.night += (night - this.night) * Math.min(1, dt * 3);
        this.neon[0].intensity = 0.5 * this.night; this.neon[1].intensity = 0.45 * this.night;
        this.hemi.color.setRGB(0.54 + 0.4 * (1 - this.night), 0.5 + 0.42 * (1 - this.night), 0.69 + 0.2 * (1 - this.night));
        this.hemi.intensity = 0.5 + 0.5 * (1 - this.night);
        RIM.value = 0.15 + 0.85 * this.night;
        SHEEN.value = 0.7 + 0.3 * this.night;
        this.stepChain(dt);
        this.crouchPose(s.name, dt);
        this.mixer.update(dt);
        this.tailWrap(s.name, dt);
        this.wiggle(s.name);
        this.lookAt(s, dt);
        this.heldSway(s);
        this.fidget(s);
        this.applyAirDrag(s, dt, false);
        this.blink(s.name);
        this.renderer.render(this.scene, cam);
        if (!this.drawn) { this.drawn = true; cv.style.visibility = ''; }
    }

    /* 匍匐、蹲低：在主動作上疊「趴著」的姿勢，權重慢慢進出（不會啪一下壓扁）。 */
    crouchPose(name, dt) {
        if (!this.clips.lie) return;
        const want = (this.chain && this.chain.cn === 'stalk_drop') ? 0 : (POSE[name] || 0);
        this.poseW = (this.poseW || 0) + (want - (this.poseW || 0)) * Math.min(1, dt * 7);
        /* ★ 2026-12-11：疊加用的這份要用**複製**的動作檔。mixer.clipAction 對同一個 clip 會回傳同一個 action，
             以前這裡跟真的播「趴著」（play('lie')）拿到的是同一個物件——這一行每格把權重設成 0，
             結果貓一趴下就變回骨架預設的站姿（v243 以前就這樣，大廳與角落的「趴著」都中）。 */
        if (!this.lieA) { this.lieA = this.mixer.clipAction(this.clips.lie.clone()); this.lieA.setEffectiveWeight(0); this.lieA.play(); }
        this.lieA.setEffectiveWeight(this.poseW < 0.01 ? 0 : this.poseW);
    }
    /* 坐著時把尾巴擺順（2026-11-26 GB：「尾巴奇怪的彎曲」）。
       動作檔裡坐姿的尾巴往正後方伸出去、後半段再往旁邊折一個鉤（從正上方看最明顯），側身看像一根棍子末端折一下。
       這裡在動作檔上面疊一個「沿著地面往貓的左邊擺」的轉動，根部那兩節轉最多、尾端不轉，剛好把那個鉤抵掉，
       尾巴變成從屁股往側邊平順地伸出去，正面看得到一整條。權重慢慢進出，站起來走路時尾巴自己恢復。 */
    tailWrap(name, dt) {
        if (this.tail.length < 5 || this.tail.some((b) => !b)) return;
        const want = TAILWRAP[name] || 0;
        this.wrapW = (this.wrapW || 0) + (want - (this.wrapW || 0)) * Math.min(1, dt * 0.65);   // AG #55 dt*3→1.2；2026-12-11 AG #67 再放慢到 0.65（約 1.5 秒收放）
        if (this.wrapW < 0.01) return;
        /* 繞「貓自己的上方」轉（不是骨頭自己的軸）：尾巴本來平貼在地上，繞垂直軸轉才會一直貼著地面掃過去；
           用骨頭的本地軸轉的話，尾巴繞到前面時會往下垂、掛在牆邊外面。由根到尖一節一節做，每節都在上一節轉完的位置上再轉。 */
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.tilt.getWorldQuaternion(new THREE.Quaternion()));
        const qw = new THREE.Quaternion(), pq = new THREE.Quaternion(), add = new THREE.Quaternion();
        this.tail[0].parent.updateMatrixWorld(true);
        TAIL_BEND.forEach((a, i) => {
            const b = this.tail[i];
            b.getWorldQuaternion(qw);
            add.setFromAxisAngle(up, a * this.wrapW * TAIL_SIDE);
            b.parent.getWorldQuaternion(pq);
            b.quaternion.copy(pq.invert().multiply(add.clone().multiply(qw)));
            b.updateMatrixWorld(true);
        });
    }

    /* 撲之前屁股左右扭（貓撲之前真的會這樣，在調整後腳）。 */
    wiggle(name) {
        if (name !== 'crouch' || !this.hips) return;
        const a = Math.sin(performance.now() / 1000 * 2 * Math.PI * 3.2) * 0.14;
        this.hips.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a));
        /* 2026-12-11 AG #67：屁股一晃，掛在它底下的尾巴整條跟著 3.2 Hz 抖。tail1 反向轉回 75%。
           ★ 用 premultiply 不是 AG 原稿的 multiply：tail1 的父骨頭就是 hips，要在 hips 的座標裡轉回去才抵得掉；
             multiply 是繞 tail1 自己的 Z 軸，兩個軸不一樣，抵不掉還會多一個扭轉。 */
        if (this.tail[0]) this.tail[0].quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -a * 0.75));
    }

    /* 隧道裡的翻滾（2026-11-17，取代序列圖＋CSS 平面旋轉）。
       以前是 8 格序列圖整張在螢幕上左右搖（rotate），永遠只看得到同一個角度的貓，像一張貼紙在晃。
       現在是 3D 的貓真的在轉：身體慢慢打轉（約 7 秒一圈，看得到背、側面、肚子輪流出現）、前後俯仰與左右側滾各自慢慢擺，
       三個週期互不成倍數，所以不會看出「同一段在重播」。
       ★ 只左右飄、不上下飄：上下飄時貓相對隧道一下快一下慢，看起來掉的速度不一致（GB 2026-10-22，CSS 版同一條規矩）。
       ★ 繞身體中心轉，不繞腳底：繞腳底的話整隻貓會在畫面上甩一個大圈。 */
    drawTumble(s, dt) {
        const F = s.size, now = performance.now();
        if (!this.tumbleT0) this.tumbleT0 = now;
        const t = (now - this.tumbleT0) / 1000;
        const W = Math.ceil(F * 2.05 * Math.max(1, this.vis || 1)), H = W;
        const cv = this.canvas;
        if (cv._w !== W || cv._h !== H) { this.renderer.setSize(W, H, false); cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv._w = W; cv._h = H; }
        const ox = W / 2, oy = H / 2;
        const drift = F * 0.07 * Math.sin(t * 1.75);
        cv.style.transform = 'translate3d(' + (s.ax + drift - ox).toFixed(1) + 'px,' + (s.ay - oy).toFixed(1) + 'px,0)';
        cv.style.visibility = this.drawn ? '' : 'hidden';
        cv.style.opacity = s.opacity < 1 ? String(s.opacity) : '';
        const cam = this.camera; cam.left = -ox; cam.right = W - ox; cam.top = oy; cam.bottom = oy - H; cam.updateProjectionMatrix();
        const k = F / FRAME_M * this.sizeK;
        this.tilt.scale.setScalar(k);
        this.tilt.rotation.set(0.55 + 0.4 * Math.sin(t * 1.3), 0, 0.5 * Math.sin(t * 0.83 + 1.0));
        this.yaw = THREE.MathUtils.degToRad(FACE.fall) + t * 0.9;
        this.turn.rotation.y = Math.PI + this.yaw;
        // 身體中心（腳底往上 TUMBLE_C）釘在畫布正中間
        this.tilt.position.set(0, TUMBLE_C * k, 0).applyEuler(this.tilt.rotation).multiplyScalar(-1);
        this.shadow.visible = false;
        if (this.base) { this.neck.quaternion.copy(this.base[0]); this.head.quaternion.copy(this.base[1]); this.base = null; }
        this.night += (1 - this.night) * Math.min(1, dt * 3);
        this.neon[0].intensity = 0.5 * this.night; this.neon[1].intensity = 0.45 * this.night;
        RIM.value = 1; SHEEN.value = 1;
        this.mixer.update(dt);
        this.fidget(s);
        this.applyAirDrag(s, dt, true);
        this.blink(s.name);
        this.renderer.render(this.scene, cam);
        if (!this.drawn) { this.drawn = true; cv.style.visibility = ''; }
    }

    /* 下墜空氣阻力（v4.1）：
       - 隧道翻滾（tumble）達全速終端風（1.0）；牆上放手下墜隨重力加速漸增（0→0.85），落地 0.2s 內柔順回落。
       - 驅動：GPU 16 層毛往上飄＋氣流抖動（uWind/uWindT）、尾端順著上升氣流上飄（tail3..5，不動 tail1 零螺旋槳）、
         雙耳高頻氣流顫動、與穿插貓身前後的 3D 上升氣流絲線（airStreaks）。 */
    applyAirDrag(s, dt, inTunnel) {
        const falling = inTunnel || s.name === 'fall';
        if (falling) this.fallAge += dt; else this.fallAge = 0;
        const target = inTunnel ? 1.0 : (falling ? Math.min(0.85, 0.25 + this.fallAge * 1.65) : 0);
        const rate = target > this.wind ? (inTunnel ? 8 : 6) : 9;
        this.wind += (target - this.wind) * Math.min(1, dt * rate);
        if (this.wind < 0.004) this.wind = 0;
        this.windU.value = this.wind;
        if (this.wind > 0) this.windT.value += dt * (0.85 + 0.55 * this.wind);
        const w = this.wind, t = this.windT.value;

        // 1. 雙耳氣流往後吹平＋左右非同步高頻抖動
        if (w > 0.01 && this.ears.length) {
            this.ears.forEach((b, i) => {
                const fl = Math.sin(t * 23.0 + i * 2.1) * 0.095 + Math.sin(t * 38.0 + i * 0.7) * 0.045;
                b.quaternion
                    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (0.16 + fl) * w))
                    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (i ? 1 : -1) * (0.10 + fl * 0.5) * w));
            });
        }
        // 2. 尾巴中後段（tail3..5）順著世界正上方氣流飄起＋尾尖微顫（不動 tail1，絕不產生螺旋槳旋轉！）
        //    v4.2 防穿模守衛：若翻滾到頭朝上／仰翻時，將目標風向投影到軀幹後方安全錐外，絕不把尾巴反折插進背／肚子裡。
        if (w > 0.01 && this.tail.length >= 5 && !this.tail.some((b) => !b)) {
            this.tilt.updateMatrixWorld(true);
            const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(0, 0, 1), goal = up.clone();
            if (this.neck) {
                const bodyFwd = new THREE.Vector3(), hp = new THREE.Vector3();
                this.neck.getWorldPosition(bodyFwd);
                this.tail[0].getWorldPosition(hp);
                bodyFwd.sub(hp);
                if (bodyFwd.lengthSq() > 1e-6) {
                    bodyFwd.normalize();
                    const fd = goal.dot(bodyFwd);
                    if (fd > -0.22) {
                        goal.addScaledVector(bodyFwd, -0.22 - fd);
                        if (goal.lengthSq() > 1e-5) goal.normalize();
                        else goal.copy(bodyFwd).negate();
                    }
                }
            }
            const dir = new THREE.Vector3(), ax = new THREE.Vector3();
            const qw = new THREE.Quaternion(), pq = new THREE.Quaternion(), dq = new THREE.Quaternion();
            const ks = [0, 0, 0.18, 0.32, 0.44], fls = [0, 0, 0.022, 0.048, 0.075];
            for (let i = 2; i < 5; i++) {
                const b = this.tail[i];
                b.getWorldQuaternion(qw);
                dir.set(0, 1, 0).applyQuaternion(qw);
                ax.crossVectors(dir, goal);
                const sinA = ax.length();
                dq.identity();
                if (sinA > 1e-4) {
                    ax.divideScalar(sinA);
                    const ang = Math.asin(Math.min(1, sinA)) * ks[i] * w;
                    dq.setFromAxisAngle(ax, ang);
                }
                const tipFl = Math.sin(t * 19.0 - i * 1.35) * fls[i] * w;
                dq.premultiply(new THREE.Quaternion().setFromAxisAngle(fwd, tipFl));
                b.parent.getWorldQuaternion(pq);
                b.quaternion.copy(pq.invert().multiply(dq.multiply(qw)));
                b.updateMatrixWorld(true);
            }
        }
        // 3. 3D 深度分層上升氣流絲線（空氣繞流微彎弧度＋兩端淡出；隧道白光背景改用清透青／洋紅／靛紫氣流避免被白底吃掉）
        const st = this.airStreaks;
        if (st) {
            st.lines.visible = w > 0.06;
            if (st.lines.visible) {
                const F = s.size || 128, sc = F * (inTunnel ? 0.72 : 0.54);
                const cy = inTunnel ? 0 : F * 0.28;
                const { pos, col, seed, segs } = st;
                const fadeK = [0.15, 0.95, 1.0, 0.25];
                for (let i = 0; i < seed.length; i++) {
                    const sd = seed[i];
                    const yc = (((sd.y0 + t * sd.spd) % 2) + 2) % 2 - 1;
                    const len = sd.len * (0.65 + 0.55 * w);
                    const sgn = sd.x >= 0 ? 1 : -1;
                    const z = sd.z * sc;
                    // 隧道中央為純白聖光：用晴空青／櫻洋紅／星靛紫氣流在白光與暗區都清晰（對齊 lobby.js:1145）
                    const r = inTunnel ? (sd.tone === 0 ? 0.16 : sd.tone === 1 ? 0.98 : sd.tone === 2 ? 0.62 : 0.85) : 0.88;
                    const g = inTunnel ? (sd.tone === 0 ? 0.86 : sd.tone === 1 ? 0.36 : sd.tone === 2 ? 0.56 : 0.95) : 0.94;
                    const b = inTunnel ? (sd.tone === 0 ? 1.00 : sd.tone === 1 ? 0.68 : sd.tone === 2 ? 1.00 : 1.00) : 1.00;
                    for (let k = 0; k < segs; k++) {
                        const u0 = k / segs, u1 = (k + 1) / segs;
                        const yn0 = yc - len * (1 - u0), yn1 = yc - len * (1 - u1);
                        // 靠近貓身中央 (|y|<0.45) 時氣流微向外繞流，呈現真實空氣繞體阻力！
                        const bow0 = sgn * 0.095 * Math.exp(-yn0 * yn0 * 5.5) * w;
                        const bow1 = sgn * 0.095 * Math.exp(-yn1 * yn1 * 5.5) * w;
                        const sh0 = Math.sin(t * 17.0 + i * 2.3 + u0 * 2.5) * 0.012 * w;
                        const sh1 = Math.sin(t * 17.0 + i * 2.3 + u1 * 2.5) * 0.012 * w;
                        const o = (i * segs + k) * 6;
                        pos[o]     = (sd.x + bow0 + sh0) * sc; pos[o + 1] = cy + yn0 * sc; pos[o + 2] = z;
                        pos[o + 3] = (sd.x + bow1 + sh1) * sc; pos[o + 4] = cy + yn1 * sc; pos[o + 5] = z;
                        col[o]     = r * fadeK[k];     col[o + 1] = g * fadeK[k];     col[o + 2] = b * fadeK[k];
                        col[o + 3] = r * fadeK[k + 1]; col[o + 4] = g * fadeK[k + 1]; col[o + 5] = b * fadeK[k + 1];
                    }
                }
                st.g.attributes.position.needsUpdate = true;
                st.g.attributes.color.needsUpdate = true;
                st.m.opacity = (inTunnel ? 0.56 : 0.34) * w;
            }
        }
    }

    /* 被拎著擺的時候，頭跟尾巴不跟著身體一起轉（2026-12-03）。
       真的貓被拎著晃，頭會下意識保持水平（前庭的翻正反射），所以整隻轉 θ 時頭只跟著轉一部分；
       尾巴是軟的、比身體慢半拍：擺得越快、往後拖得越多（角速度那一項），在端點停下來時才跟上。
       都是「疊在動作檔上面」的轉動：頭的 base 會在下一格開頭還原（lookAt 存的），尾巴每格都被動作檔覆寫，不會越轉越多。
       軸用畫面的軸（世界座標）：整隻貓繞畫面的法線轉，抵銷也要繞同一根。 */
    heldSway(s) {
        if (s.name !== 'held') return;
        const r = THREE.MathUtils.degToRad(s.rot || 0), w = THREE.MathUtils.degToRad(s.av || 0);
        const fwd = new THREE.Vector3(0, 0, 1), qw = new THREE.Quaternion(), pq = new THREE.Quaternion();
        const turn = (b, a) => {
            b.getWorldQuaternion(qw);
            b.parent.getWorldQuaternion(pq);
            b.quaternion.copy(pq.invert().multiply(new THREE.Quaternion().setFromAxisAngle(fwd, a).multiply(qw)));
            b.updateMatrixWorld(true);
        };
        if (this.neck && this.head) {
            // 身體轉了 −r（rotation.z = −rot），頭轉回 35%：neck 分 40%、head 分 60%
            this.neck.parent.updateMatrixWorld(true);
            turn(this.neck, r * 0.35 * 0.4); turn(this.head, r * 0.35 * 0.6);
        }
        if (this.tail.length >= 5 && !this.tail.some((b) => !b)) {
            const lag = THREE.MathUtils.clamp(r * 0.3 + w * 0.05, -0.6, 0.6);
            this.tail[0].parent.updateMatrixWorld(true);
            [0.14, 0.2, 0.24, 0.22, 0.2].forEach((k, i) => turn(this.tail[i], lag * k));
        }
    }

    /* 頭轉向滑鼠／手指：坐著、躺著的時候，最近 3 秒內有動過才轉，不然慢慢轉回來。 */
    lookAt(s, dt) {
        if (!this.head || !this.neck) return;
        this.base = [this.neck.quaternion.clone(), this.head.quaternion.clone()];
        const now = performance.now();
        const ok = !this.chain && LOOKS[s.name] && now - this.look.t < 3000;
        let tx = 0, ty = 0;
        if (ok) {
            const hx = s.ax, hy = s.ay - s.size * 0.32;
            tx = THREE.MathUtils.clamp((this.look.x - hx) / (s.size * 1.6), -1, 1);
            ty = THREE.MathUtils.clamp((this.look.y - hy) / (s.size * 1.6), -1, 1);
        } else if (!this.chain && LOOKS[s.name]) {
            /* 沒人理牠的時候自己東張西望：每 3～11 秒隨便看一個方向 1～3.5 秒。
               真的貓坐著不會像雕像，聽到聲音就轉頭看一下再轉回來。 */
            const g = this.glance || (this.glance = { at: now + 2000 + Math.random() * 5000, until: 0, x: 0, y: 0 });
            if (now > g.at) {
                g.x = (Math.random() * 2 - 1) * 0.9; g.y = (Math.random() * 2 - 1) * 0.45 - 0.1;
                g.until = now + 1000 + Math.random() * 2500; g.at = g.until + 3000 + Math.random() * 8000;
            }
            if (now < g.until) { tx = g.x; ty = g.y; }
        }
        const k = Math.min(1, dt * 4);
        this.lookAmt.x += (tx - this.lookAmt.x) * k;
        this.lookAmt.y += (ty - this.lookAmt.y) * k;
        if (Math.abs(this.lookAmt.x) < 1e-3 && Math.abs(this.lookAmt.y) < 1e-3) return;
        // 想看的方向：右＝往畫面右轉、下＝低頭；扣掉身體本來就轉的角度
        const yawA = this.lookAmt.x * 0.8 - this.yaw * Math.abs(this.lookAmt.x) * 0.5;
        const pitchA = this.lookAmt.y * 0.4;
        const tq = new THREE.Quaternion(); this.tilt.getWorldQuaternion(tq);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(tq), side = new THREE.Vector3(1, 0, 0).applyQuaternion(tq);
        const qw = new THREE.Quaternion(), pq = new THREE.Quaternion();
        for (const [b, w] of [[this.neck, 0.4], [this.head, 0.6]]) {
            b.getWorldQuaternion(qw);
            const add = new THREE.Quaternion().setFromAxisAngle(up, yawA * w)
                .multiply(new THREE.Quaternion().setFromAxisAngle(side, pitchA * w));
            b.parent.getWorldQuaternion(pq);
            b.quaternion.copy(pq.invert().multiply(add.multiply(qw)));
            b.updateMatrixWorld(true);
        }
    }

    /* 眨眼三種：一般（0.14 秒）、連眨兩下、慢慢眨（貓對你放心時的「慢眨眼」，閉上停一下再睜開）。 */
    blink(name) {
        const now = performance.now();
        const b = this.blinkKind || (this.blinkKind = { len: 140, two: false });
        let k = 1;
        if (name === 'sleep') k = 0.08;
        else if (name === 'yawn' && this.cur && this.clips.yawn) {
            /* 打哈欠：眼睛跟著嘴巴閉起來（曲線跟 Blender 的 cat2_mouth3.py 的 yawn_curves2 一樣；眼皮不在動作檔裡，只能在這裡算）。
               2026-11-26 第二版：照影片重排，嘴巴張到最大的那一段（0.44～0.66）眼睛整個閉上。 */
            const u = this.cur.time / this.clips.yawn.duration, sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
            k = Math.max(0.05, 1 - 0.95 * sm((u - 0.44) / 0.10) * (1 - sm((u - 0.66) / 0.08)));
        } else if (now > this.blinkT) {
            const u = now - this.blinkT;
            if (b.slow) k = u < b.len ? Math.max(0.08, 1 - 0.92 * Math.sin(Math.PI * u / b.len)) : 1;
            else if (u < b.len || (b.two && u > b.len + 120 && u < 2 * b.len + 120)) k = 0.08;
        }
        const sq = (this.wind > 0.1 && k > 0.3) ? (1 - 0.24 * this.wind) : 1;
        this.eyes.forEach((o, i) => { o.scale.copy(this.eyeScale[i]); if (k < 1) o.scale.multiplyScalar(k); if (sq < 1) o.scale.y *= sq; });
        const end = this.blinkT + (b.two ? 2 * b.len + 120 : b.len);
        if (now > end) {
            const r = Math.random();
            b.slow = r < 0.15; b.two = !b.slow && r < 0.4; b.len = b.slow ? 700 + Math.random() * 500 : 140;
            this.blinkT = now + 1800 + Math.random() * 6000;
        }
    }

    /* 隨機的小動作，疊在動作檔上面（每一格動作檔都會重寫骨頭，所以加上去不會越加越多）：
       - 耳朵抖：每 2～9 秒一邊（偶爾兩邊）往後一彈，有時連彈兩下。
       - 尾巴尖甩：坐著、趴著時每 2～7 秒尾巴尾端往旁邊甩一下再慢慢停。
       同一個動作檔每次看起來都不太一樣，就是靠這些不定時的小東西。 */
    fidget(s) {
        const now = performance.now();
        const f = this.fx || (this.fx = { earAt: now + 1500 + Math.random() * 4000, ear: null, tailAt: now + 1200 + Math.random() * 3000, tail: null });
        if (this.ears.length && now > f.earAt) {
            const both = Math.random() < 0.25;
            f.ear = { t0: now, side: both ? -1 : (Math.random() < 0.5 ? 0 : 1), dur: 160 + Math.random() * 120, n: Math.random() < 0.35 ? 2 : 1, amp: 0.35 + Math.random() * 0.35 };
            f.earAt = now + 2000 + Math.random() * 7000;
        }
        if (f.ear) {
            const e = f.ear, u = (now - e.t0) / e.dur;
            if (u > e.n) f.ear = null;
            else {
                const a = e.amp * Math.sin(Math.PI * (u % 1));
                this.ears.forEach((b, i) => {
                    if (e.side >= 0 && i !== e.side) return;
                    b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a))
                        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (i ? 1 : -1) * a * 0.5));
                });
            }
        }
        const calm = /idle|look|groom|lie|sleep|loaf|tilt|wash|scratch|meerkat/.test(s.name);
        if (this.tailTip.length && calm && now > f.tailAt) {
            /* 2026-12-02 GB：「尾巴動態太快」。以前 1.2～2.5 Hz（甩一趟 0.2～0.4 秒）、最大 0.6 rad 乘上三節權重合計 2.55 倍，
               每 2～7 秒抽一次，看起來像在生氣。改成坐著無聊時那種慢慢掃：0.32～0.6 Hz、幅度約三分之一、5～14 秒一次（AG #36 的數字）。 */
            /* 2026-12-02 再分品種（AG #37，照影片）：兔猻、橘貓、布偶最慢最少動，暹羅最常甩。表在 TAIL_FIDGET。 */
            const [hz0, hz1, a0, a1, sa, g0, g1] = TAIL_FIDGET[this.kind] || TAIL_FIDGET.black;
            f.tail = { t0: now, amp: s.name === 'sleep' ? sa + Math.random() * (a1 - a0) : a0 + Math.random() * (a1 - a0), dir: Math.random() < 0.5 ? -1 : 1, hz: hz0 + Math.random() * (hz1 - hz0) };
            f.tailAt = now + g0 + Math.random() * (g1 - g0);
        }
        if (f.tail) {
            const t = (now - f.tail.t0) / 1000;
            if (t > 5.5) f.tail = null;
            else {
                const env = Math.sin(Math.PI * t / 5.5);   // 起止速度都是 0，不會一觸發就「啪」地甩出去
                const a = f.tail.dir * f.tail.amp * env * env * Math.sin(2 * Math.PI * f.tail.hz * t);
                this.tailTip.forEach((b, i) => b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a * (0.5 + 0.35 * i))));
            }
        }
    }
}

/* 十種貓（2026-12-02）：黑貓是 lobby/cat.glb，其他九隻在 lobby/cats/cat_<id>.glb。
   ★ 這張白名單跟主站的 CAT_KINDS、規則的 catIds() 是同一張（tests/cats.mjs 比對）；
     id 不在表上就當黑貓，不拿 localStorage 裡的字串去拼網址。 */
const CAT_FILES = ['white', 'yellow', 'orange', 'calico', 'ragdoll', 'siamese', 'mainecoon', 'cheetah', 'pallas'];
function catUrl(id) {
    return new URL(CAT_FILES.includes(id) ? `cats/cat_${id}.glb` : 'cat.glb', import.meta.url).href;
}
async function init(cat) {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) throw new Error('no webgl2');
    const loader = new GLTFLoader();
    /* ★ 眼睛（虹膜）的貼圖包在 glb 裡。GLTFLoader 預設用 fetch(blob:) 解它，
         但主站的 CSP connect-src 沒有 blob:（img-src 有）→ 貼圖載不到、眼睛一片白。
         換成用 <img> 載的 TextureLoader，走 img-src，不用為這個放寬 CSP。 */
    loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'blackcat_img_texture' }; });
    const gltf = await loader.loadAsync(catUrl(cat));
    const c = new Cat3D(gltf);
    c.kind = CAT_FILES.includes(cat) ? cat : 'black';
    return c;
}

window.__blackcat3d = { init, RIM, CAT_FILES };
window.dispatchEvent(new Event('blackcat:3d'));
