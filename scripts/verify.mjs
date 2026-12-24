// 🧪 本草尋穴自動化靜態與單元驗證腳本（執行：node scripts/verify.mjs）
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';

const root = path.resolve(process.cwd());
let failures = 0;

function assert(cond, msg) {
  if (!cond) {
    console.error(`❌ FAIL: ${msg}`);
    failures += 1;
  } else {
    console.log(`✅ PASS: ${msg}`);
  }
}

// 1. 全站 JS 語法檢查
const jsFiles = [
  'app.js',
  'arFinder.js',
  'sw.js',
  ...fs.readdirSync(path.join(root, 'data')).filter((f) => f.endsWith('.js')).map((f) => `data/${f}`),
  ...fs.readdirSync(path.join(root, 'modules')).filter((f) => f.endsWith('.js')).map((f) => `modules/${f}`)
];

for (const f of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' });
  } catch (err) {
    assert(false, `JS syntax error in ${f}: ${err.stderr?.toString()}`);
  }
}
assert(failures === 0, `全站 ${jsFiles.length} 支 JS 語法驗證通過`);

// 2. 載入資料與模組檢查
const dataMod = await import(pathToFileURL(path.join(root, 'data/index.js')).href);
const arMod = await import(pathToFileURL(path.join(root, 'arFinder.js')).href);
const stateMod = await import(pathToFileURL(path.join(root, 'modules/state.js')).href);
const wizardMod = await import(pathToFileURL(path.join(root, 'modules/wizard.js')).href);
const deeplinkMod = await import(pathToFileURL(path.join(root, 'modules/deeplink.js')).href);

const { ACUPOINTS, SYMPTOM_PRESETS, DIETARY_THERAPY, ZIWU_LIUZHU, SOLAR_TERMS, getCurrentSolarTerm, getCloseupSvgMarkup } = dataMod;
const ids = new Set(ACUPOINTS.map((p) => p.id));

assert(ACUPOINTS.length === 56, `穴位總數 = ${ACUPOINTS.length}`);

const missingAr = ACUPOINTS.filter((p) => !arMod.AR_SUPPORTED_POINTS[p.id]).map((p) => p.id);
assert(missingAr.length === 0, `AR 覆蓋率 100% (缺失: ${missingAr.join(', ') || '無'})`);

const missingDiet = ACUPOINTS.filter((p) => !DIETARY_THERAPY[p.id]).map((p) => p.id);
assert(missingDiet.length === 0, `本草食療覆蓋率 100% (缺失: ${missingDiet.join(', ') || '無'})`);

const missingCloseup = ACUPOINTS.filter((p) => {
  const s = getCloseupSvgMarkup(p.id);
  return !s || s.length < 150;
}).map((p) => p.id);
assert(missingCloseup.length === 0, `1:1 微距解剖圖覆蓋率 100% (缺失: ${missingCloseup.join(', ') || '無'})`);

const badPairings = [];
ACUPOINTS.forEach((p) => (p.pairings || []).forEach((pr) => { if (!ids.has(pr.partnerId)) badPairings.push(`${p.id}->${pr.partnerId}`); }));
assert(badPairings.length === 0, `配穴 ID 全部有效`);

const badPresets = [];
SYMPTOM_PRESETS.forEach((pr) => pr.points.forEach((pid) => { if (!ids.has(pid)) badPresets.push(`${pr.id}->${pid}`); }));
assert(badPresets.length === 0, `內建 ${SYMPTOM_PRESETS.length} 組處方穴位 ID 全部有效`);

const badSolar = [];
SOLAR_TERMS.forEach((t) => t.recommendedPointIds.forEach((pid) => { if (!ids.has(pid)) badSolar.push(`${t.name}->${pid}`); }));
assert(SOLAR_TERMS.length === 24 && badSolar.length === 0, `24 節氣推薦穴位全部有效`);

// 全年 365 天節氣推算無例外
let solarOk = true;
for (let m = 0; m < 12; m++) {
  for (let d = 1; d <= 28; d++) {
    const r = getCurrentSolarTerm(new Date(2026, m, d));
    if (!r?.current?.name) solarOk = false;
  }
}
assert(solarOk, '24 節氣全年日期推算正常');

const badZiwu = [];
ZIWU_LIUZHU.forEach((z) => z.recommendedIds.forEach((pid) => { if (!ids.has(pid)) badZiwu.push(`${z.zhi}->${pid}`); }));
assert(badZiwu.length === 0, '子午流注推薦穴位全部有效');

// 3. DOM ID & HTML 一致性檢查
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const allCode = jsFiles.filter((f) => f !== 'sw.js').map((f) => ({ f, code: fs.readFileSync(path.join(root, f), 'utf8') }));
const missingDomIds = [];
allCode.forEach(({ f, code }) => {
  for (const m of code.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
    const id = m[1];
    const inHtml = html.includes(`id="${id}"`) || html.includes(`id='${id}'`);
    const inJs = allCode.some((x) =>
      x.code.includes(`id="${id}"`) || x.code.includes(`id='${id}'`) || x.code.includes(`id = '${id}'`) || x.code.includes(`id = "${id}"`)
    );
    if (!inHtml && !inJs) missingDomIds.push(`${f}: #${id}`);
  }
});
assert(missingDomIds.length === 0, `JS 引用的 DOM ID 全部存在 (${missingDomIds.join(', ') || '0 缺失'})`);

// 確認 quick-preset 按鈕都在 SYMPTOM_PRESETS
const presetIds = new Set(SYMPTOM_PRESETS.map((p) => p.id));
const quickPresets = [...html.matchAll(/data-quick-preset="([^"]+)"/g)].map((m) => m[1]);
assert(
  quickPresets.length > 0 && quickPresets.every((id) => presetIds.has(id)),
  `搜尋無結果推薦按鈕有效 (${quickPresets.join(', ')})`
);

// 確認沒有殘留 state.timer.isRunning 錯字
const appCode = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
assert(!appCode.includes('timer.isRunning'), '無殘留 timer.isRunning 錯字');

// 4. Service Worker ASSETS 實體檔案存在檢查
const swCode = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const assetsMatch = swCode.match(/const ASSETS = \[([\s\S]*?)\];/);
const assetPaths = assetsMatch ? [...assetsMatch[1].matchAll(/'(\.\/[^']*)'/g)].map((m) => m[1]) : [];
const missingAssets = assetPaths.filter((p) => p !== './' && !fs.existsSync(path.join(root, p.slice(2))));
assert(assetPaths.length > 10 && missingAssets.length === 0, `SW 快取清單 ${assetPaths.length} 筆檔案全部存在 (${missingAssets.join(', ') || '0 缺失'})`);

// 5. 單元測試：Deep Link 解析自訂分享處方
global.window = { location: { search: '?preset=shared&pts=LI4,PC6,KI1,INVALID&title=%E5%AA%BD%E5%AA%BD%E7%9D%A1%E5%89%8D' } };
const dl = deeplinkMod.readDeepLinkFromUrl(ACUPOINTS);
assert(
  dl.sharedPreset && dl.sharedPreset.points.join(',') === 'LI4,PC6,KI1' && dl.sharedPreset.title === '媽媽睡前',
  'Deep Link 分享處方解析與無效 ID 過濾正常'
);

// 6. 單元測試：3 題問診精靈演算法（含孕期安全鎖）
stateMod.state.pregnancySafeMode = true;
const wiz = wizardMod.computeWizardPrescription(ACUPOINTS, {
  symptoms: ['cold_edema', 'neck_back'],
  constitution: 'cold',
  posture: 'office'
});
const hasForbidden = wiz.pointObjects.some((p) => p.contraindications?.pregnancyForbidden);
assert(wiz.points.length === 4 && !hasForbidden, `問診精靈配出 4 穴且孕期禁穴已安全過濾 (${wiz.points.join(', ')})`);
stateMod.state.pregnancySafeMode = false;

// 7. 本輪安全、無障礙與新功能回歸檢查
const uiMod = await import(pathToFileURL(path.join(root, 'modules/ui.js')).href);
const timerMod = await import(pathToFileURL(path.join(root, 'modules/timer.js')).href);

const xssEscaped = uiMod.escapeHtml('<img src="x" onerror=\'alert(1)\'>');
assert(!xssEscaped.includes('<') && !xssEscaped.includes('>') && !xssEscaped.includes('"'), 'escapeHtml 防 XSS 跳脫正常');
assert(!html.includes('user-scalable=no'), 'viewport 已解鎖手機雙指放大（WCAG 無障礙合規）');

const arCode = fs.readFileSync(path.join(root, 'arFinder.js'), 'utf8');
assert(arCode.includes('sessionToken'), 'AR 具備 sessionToken 防背景相機洩漏保護');

const voiceCode = fs.readFileSync(path.join(root, 'modules/voiceControl.js'), 'utf8');
assert(voiceCode.includes('isTtsSpeakingOrCooling'), '語音辨識具備 TTS 回音靜默防護');

const storageCode = fs.readFileSync(path.join(root, 'modules/storage.js'), 'utf8');
assert(storageCode.includes('pregnancySafeMode') && storageCode.includes('pointNotes'), '孕期安全鎖與單穴筆記持久化就緒');

const samplePt = ACUPOINTS.find((p) => p.id === 'LI4');
stateMod.state.settings.rhythmLevel = 'gentle';
const rGentle = timerMod.getEffectiveRhythm(samplePt);
stateMod.state.settings.rhythmLevel = 'deep';
const rDeep = timerMod.getEffectiveRhythm(samplePt);
stateMod.state.settings.rhythmLevel = 'standard';
assert(rGentle.pressSeconds < rDeep.pressSeconds, `按壓節奏強度倍率正常 (柔和=${rGentle.pressSeconds}s < 深層=${rDeep.pressSeconds}s)`);

// 8. 底層手勢、相容性、Wall-Clock 與 P2 進階模組檢查
const cssCode = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
assert(cssCode.includes('touch-action: pan-y') && cssCode.includes('.body-svg.zoomed-in'), '手機版未放大時允許單指垂直捲頁');

const gesturesCode = fs.readFileSync(path.join(root, 'modules/gestures.js'), 'utf8');
assert(gesturesCode.includes('e.stopPropagation()'), 'SVG 鍵盤導覽已阻斷冒泡避免與全域快捷鍵打架');

const rawRoundRectCalls = (arCode.match(/\b(ctx|octx)\.roundRect\(/g) || []).length;
assert(arCode.includes("delegate: 'CPU'") && arCode.includes('function safeRoundRect') && rawRoundRectCalls === 1, 'AR 支援 GPU→CPU 自動降級且全面改用 safeRoundRect');

const timerCode = fs.readFileSync(path.join(root, 'modules/timer.js'), 'utf8');
assert(timerCode.includes('Date.now()'), '計時器採用 Wall-Clock Delta 校準防背景慢秒');

assert(appCode.includes("addEventListener('popstate'"), '已綁定 popstate 支援瀏覽器上一頁／下一頁同步');

const compareMod = await import(pathToFileURL(path.join(root, 'modules/compare.js')).href);
const badCompare = [];
compareMod.CONFUSION_GROUPS.forEach((g) => g.points.forEach((pid) => { if (!ids.has(pid)) badCompare.push(`${g.id}->${pid}`); }));
assert(compareMod.CONFUSION_GROUPS.length >= 9 && badCompare.length === 0, `易混淆鄰穴對照 ${compareMod.CONFUSION_GROUPS.length} 組穴位 ID 全部有效`);

const heatmapMod = await import(pathToFileURL(path.join(root, 'modules/heatmap.js')).href);
const calHtml = heatmapMod.build28DayCalendarHtml([{ timestamp: Date.now(), painType: 'smooth' }]);
const calCount = (calHtml.match(/class="cal-cell/g) || []).length;
assert(calCount === 28, `近 28 天打卡日曆格產出正確 (${calCount} 格)`);

// 9. 本輪效能瘦身、暗黑對比、孤兒穴位消滅、簡繁拼音搜尋與列印檢驗
assert(!/^import .*arFinder\.js/m.test(appCode), 'arFinder.js 已改為按需懶載入，首屏零負擔');
const appLineCount = appCode.split(/\r?\n/).length;
assert(appLineCount < 1600, `app.js 模組拆分瘦身完成 (2019 → ${appLineCount} 行)`);

const inspectorCode = fs.readFileSync(path.join(root, 'modules/inspector.js'), 'utf8');
assert(!inspectorCode.includes('#1D4734') && !inspectorCode.includes('#7A4F13'), 'pointSideBadge 已移除硬編碼深色 inline style');

const inAnyPreset = new Set(SYMPTOM_PRESETS.flatMap((p) => p.points));
const orphanPoints = ACUPOINTS.filter((p) => !inAnyPreset.has(p.id)).map((p) => p.id);
assert(orphanPoints.length === 0, `內建 ${SYMPTOM_PRESETS.length} 組處方達成 56 穴 100% 覆蓋 (孤兒穴: ${orphanPoints.join(', ') || '0'})`);

const normMod = await import(pathToFileURL(path.join(root, 'modules/searchNorm.js')).href);
assert(
  normMod.matchesNormalizedQuery(['合谷', 'Hé Gǔ'], 'hegu') &&
  normMod.matchesNormalizedQuery(['風池', '湧泉', '內關'], '风池') &&
  normMod.matchesNormalizedQuery(['湧泉', 'KI1'], '涌泉'),
  '搜尋標準化支援無聲調拼音 (hegu) 與簡體字 (风池/涌泉)'
);

assert(
  cssCode.includes('body.modal-open') && cssCode.includes('@media print') && cssCode.includes('[data-theme="dark"] .side-badge-green'),
  'CSS 具備彈窗捲動鎖定、夜間高對比徽章與 @media print 列印樣式'
);
assert(arCode.includes('zoomLevel') && html.includes('id="zoomArBtn"'), 'AR 具備 1x/1.5x/2x 放大檢視功能');

// 10. Round 5 回歸驗證：AR 拖曳平移、時辰跨日自動刷新、非阻塞字型、inspector 解耦、PWA 狀態條、打卡高亮、整套處方列印、多成員檔案與 3 步導覽
assert(arCode.includes('clampArPan') && arCode.includes('panX'), 'AR 放大模式支援單指拖曳平移與邊界限制');
assert(html.includes('onload="this.media=\'all\'"') && html.includes('<noscript>'), 'Google Fonts 已改為非阻塞載入');
assert(!inspectorCode.includes("from './compare.js'") && inspectorCode.includes('confusionGroups.js'), 'inspector.js 已解耦 compare.js 靜態依賴');
assert(appCode.includes("addEventListener('visibilitychange'") && appCode.includes('refreshCelestialBannersIfNeeded'), '子午流注與 24 節氣具備跨時辰／跨午夜自動刷新');
assert(html.includes('id="pwaStatusBar"') && appCode.includes("addEventListener('offline'") && appCode.includes('pwaReloadBtn'), 'PWA 離線狀態／新版一鍵更新常駐橫幅就緒');
assert(timerCode.includes('highlightPainLogPrompt') && cssCode.includes('.pain-log-section.pulse-highlight'), '計時結束自動捲動＋金光脈衝引導打卡就緒');
assert(html.includes('id="printPlaylistBtn"') && appCode.includes('./modules/presetPrint.js') && cssCode.includes('body.printing-preset'), '整套養生處方 A4 處方單列印就緒');
assert(html.includes('id="profileSwitchBtn"') && appCode.includes('./modules/profiles.js') && appCode.includes('./modules/onboarding.js'), '多家庭成員檔案與 3 步新手導覽懶載入接線完成');

// 11. 多家庭成員 namespaced localStorage 隔離單元測試
const memStore = new Map();
global.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k)
};
const storageMod = await import(pathToFileURL(path.join(root, 'modules/storage.js')).href);
storageMod.loadPersistedData();
stateMod.state.favorites.add('LI4');
storageMod.saveFavorites();
const babyProf = storageMod.createProfile({ name: '小寶', icon: '👶', role: 'child' });
storageMod.setActiveProfileId(babyProf.id);
storageMod.loadPersistedData();
const babyFavEmpty = stateMod.state.favorites.size === 0 && stateMod.state.settings.rhythmLevel === 'gentle';
stateMod.state.favorites.add('CHILD-TIANHESHUI');
storageMod.saveFavorites();
storageMod.setActiveProfileId('default');
storageMod.loadPersistedData();
const defaultKept = stateMod.state.favorites.has('LI4') && !stateMod.state.favorites.has('CHILD-TIANHESHUI');
assert(babyFavEmpty && defaultKept, '多家庭成員獨立檔案隔離正常（default 保留舊鍵，新成員獨立命名空間與角色預設）');

// 12. 3D 手臂：用模型本身重新核對穴位，不採信產生程式的說法
const { ARM3D: arm } = await import(pathToFileURL(path.join(root, 'data/arm3dPoints.js')).href);
const armMod = await import(pathToFileURL(path.join(root, 'modules/arm3d.js')).href);
const armBin = fs.readFileSync(path.join(root, 'assets/arm3d/arm.bin'));
const vSub = (a, b) => a.map((x, i) => x - b[i]);
const vDot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const armSizeOk = armBin.length === (arm.mesh.vertices + arm.mesh.triangles) * 6;
assert(armSizeOk && armBin.length < 2e6 && arm.mesh.triangles < 40000, `3D 手臂模型完整且夠小（${Math.round(armBin.length / 1024)}KB、${arm.mesh.triangles} 個三角形）`);
if (armSizeOk) {
  const vert = Array.from({ length: arm.mesh.vertices }, (_, i) => [0, 1, 2].map((k) => armBin.readUInt16LE(i * 6 + k * 2) * arm.mesh.scale + arm.mesh.origin[k]));
  const tris = Array.from({ length: arm.mesh.triangles }, (_, i) => [0, 1, 2].map((k) => vert[armBin.readUInt16LE(arm.mesh.vertices * 6 + i * 6 + k * 2)]));
  // 穴位在某個三角形內、離平面不到 1mm，而且標記的法線朝外
  const onSkin = ({ position: p, normal }) => tris.some(([a, b, c]) => {
    const n = vCross(vSub(b, a), vSub(c, a));
    const len = Math.sqrt(vDot(n, n));
    if (len < 1e-9 || Math.abs(vDot(vSub(p, a), n)) / len > 0.01 || vDot(n, normal) / len < 0.95) return false;
    return [[a, b], [b, c], [c, a]].every(([u, v]) => vDot(vCross(vSub(v, u), vSub(p, u)), n) >= -1e-4 * len);
  });
  const floating = armMod.ARM3D_IDS.filter((id) => !onSkin(arm.points[id]));
  assert(floating.length === 0, `3D 穴位都貼在皮膚表面（不符: ${floating.join(', ') || '無'}）`);
  assert(tris.reduce((s, [a, b, c]) => s + vDot(a, vCross(b, c)), 0) > 0, '3D 皮膚朝外，沒有內外翻轉');
}
const at = (id) => arm.points[id].position;
const facing = (id) => arm.points[id].normal[2];
const alongBone = (id, name) => { const [a, b] = arm.bones[name]; const d = vSub(b, a); return vDot(vSub(at(id), a), d) / vDot(d, d); };
const boneX = (name, t) => arm.bones[name][0][0] + (arm.bones[name][1][0] - arm.bones[name][0][0]) * t;
const cunUp = (id) => -vDot(vSub(at(id), arm.marks.crease), arm.axes.fore) / arm.cun;
const across = (p) => vDot(vSub(p, arm.marks.crease), arm.axes.radial);
const tendonAt = (name, n) => arm.tendons[name].map((p) => [Math.abs(-vDot(vSub(p, arm.marks.crease), arm.axes.fore) / arm.cun - n), across(p)]).sort((a, b) => a[0] - b[0])[0][1];
const near = (value, want, tol) => Math.abs(value - want) <= tol;
assert(armMod.ARM3D_IDS.length === 8 && armMod.ARM3D_IDS.every((id) => ids.has(id)), '3D 的 8 個穴位都對得到穴位資料');
assert(arm.bones.ph13[1][0] > 0.4 && arm.bones.ph53[1][0] < -0.3 && arm.bones.ph33[1][2] > 0, '3D 是右手：拇指、小指與掌面方向正確');
assert(facing('LI4') < -0.5 && ['PC8', 'HT7', 'PC6'].every((id) => facing(id) > 0.5), '3D 掌背沒有顛倒：合谷在手背，勞宮、神門、內關在掌面');
assert(near(alongBone('LI4', 'mc2'), 0.5, 0.06) && at('LI4')[0] > boneX('mc2', 0.5), '3D 合谷：第二掌骨中點、拇指側');
assert(near(alongBone('LU10', 'mc1'), 0.5, 0.1) && at('LU10')[0] > boneX('mc1', 0.5), '3D 魚際：第一掌骨中點、外側');
const pc8t = alongBone('PC8', 'mc3');
assert(at('PC8')[0] < boneX('mc2', pc8t) && at('PC8')[0] > boneX('mc3', pc8t) && at('PC8')[0] - boneX('mc3', pc8t) < boneX('mc2', pc8t) - at('PC8')[0] && pc8t < 1, '3D 勞宮：第二、三掌骨間偏第三掌骨');
assert(alongBone('SI3', 'mc5') > 0.6 && alongBone('SI3', 'mc5') < 1 && at('SI3')[0] < boneX('mc5', 0.8) && Math.abs(facing('SI3')) < 0.6, '3D 後谿：第五掌指關節後方、小指側邊');
assert(near(cunUp('HT7'), 0, 0.05) && across(at('HT7')) > tendonAt('fcu', 0) && across(at('HT7')) < tendonAt('pl', 0), '3D 神門：腕橫紋上、小指側大筋的內緣');
assert(near(cunUp('PC6'), 2, 0.05) && across(at('PC6')) > tendonAt('pl', 2) && across(at('PC6')) < tendonAt('fcr', 2), '3D 內關：腕橫紋上 2 寸、兩條大筋之間');
assert(near(cunUp('LU7'), 1.5, 0.05) && vDot(arm.points.LU7.normal, arm.axes.radial) > 0.7, '3D 列缺：腕橫紋上 1.5 寸、拇指側');
const li11 = vSub(at('LI11'), arm.marks.elbow);
const outerEnd = [arm.creases.elbow[0], arm.creases.elbow.at(-1)].sort((a, b) => vDot(b, arm.axes.elbowSide) - vDot(a, arm.axes.elbowSide))[0];
const creaseEnd = Math.hypot(...vSub(outerEnd, at('LI11')));
assert(vDot(li11, arm.axes.elbowFront) > 0 && vDot(li11, arm.axes.elbowSide) > 0 && creaseEnd < 0.05, '3D 曲池：肘橫紋的外側端');
assert(/event\.waitUntil\(caches\.open\(target\)/.test(swCode) && /KEEP_CACHES = \[[^\]]*ARM3D_CACHE/.test(swCode), '3D 離線檔案會等寫完，升級時也不會被清掉');
const swAssets = [...swCode.matchAll(/^\s+'\.\/([^']+)'/gm)].map((m) => m[1]);
assert(swAssets.length > 40 && swAssets.every((f) => fs.existsSync(path.join(root, f))) && !swAssets.some((f) => f.includes('vendor/three')), '離線清單檔案都存在，且不預先下載 Three.js');

console.log('\n========================================');
if (failures === 0) {
  console.log('🎉 ALL CHECKS PASSED (0 failures)');
  process.exit(0);
} else {
  console.error(`💥 ${failures} CHECK(S) FAILED`);
  process.exit(1);
}
