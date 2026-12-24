// 🖐️ 3D 手臂的開關：預設仍是平面圖；3D 載入失敗或裝置不支援時自動回到平面圖。
import { ARM3D } from '../data/arm3dPoints.js';
import { escapeHtml } from './ui.js';

export const ARM3D_IDS = Object.keys(ARM3D.points);
const $ = (id) => document.getElementById(id);

export function createArm3d({ points, getState, select, load = () => import('./arm3dScene.js') }) {
  const armPoints = ARM3D_IDS.map((id) => points.find((p) => p.id === id)).filter(Boolean);
  const button = $('arm3dBtn');
  const panel = $('arm3dPanel');
  let scene = null;
  let active = false;
  let ticket = 0;

  function note(message) {
    $('arm3dNote').textContent = message;
    $('arm3dNote').hidden = !message;
  }

  function refresh() {
    if (!active) return;
    const { selectedId, highlightedIds, pregnancySafeMode } = getState();
    const items = armPoints.map((pt) => {
      const forbidden = Boolean(pregnancySafeMode && pt.contraindications?.pregnancyForbidden);
      return { id: pt.id, label: `${forbidden ? '🚫' : ''}${pt.name}`, selected: pt.id === selectedId, highlighted: highlightedIds.has(pt.id), forbidden };
    });
    $('arm3dChips').innerHTML = items.map((i) => `<button type="button" class="arm3d-chip${i.selected ? ' selected' : ''}${i.forbidden ? ' forbidden' : ''}" data-arm3d-chip="${i.id}" aria-pressed="${i.selected}">${escapeHtml(i.label)}</button>`).join('');
    const pt = armPoints.find((p) => p.id === selectedId);
    // 孕婦禁按的警告一律顯示，不必先打開孕期安全鎖
    $('arm3dInfo').innerHTML = pt
      ? `<strong>${escapeHtml(pt.name)}</strong>　${escapeHtml(pt.location.boneTip)}${pt.contraindications?.pregnancyForbidden ? `<span class="arm3d-warning">${escapeHtml(pt.contraindications.notes || '⚠️ 孕婦禁按')}</span>` : ''}`
      : '點手臂上的穴位，或按下面的名稱。';
    scene?.update(items);
  }

  function close(message = '') {
    active = false;
    ticket += 1;
    scene?.setOpen(false);
    panel.hidden = true;
    $('svgStage').classList.remove('arm3d-on');
    button.classList.remove('active');
    button.setAttribute('aria-pressed', 'false');
    note(message);
  }

  function fail(error) {
    console.warn('3D 手臂無法顯示', error);
    scene?.dispose();
    scene = null;
    $('arm3dHost').replaceChildren();
    close(navigator.onLine === false ? '3D 還沒下載過，目前沒有網路，先顯示平面圖。' : '這台裝置暫時無法顯示 3D，已回到平面圖。');
  }

  async function open() {
    const mine = ++ticket;
    active = true;
    note('');
    panel.hidden = false;
    $('svgStage').classList.add('arm3d-on');
    button.classList.add('active');
    button.setAttribute('aria-pressed', 'true');
    refresh();
    if (!scene) {
      $('arm3dLoading').hidden = false;
      try {
        const { createArmScene } = await load();
        if (mine !== ticket) return;
        const created = await createArmScene($('arm3dHost'), { points: armPoints, onPick: select, onLost: () => fail(new Error('WebGL context lost')) });
        if (mine !== ticket) { created.dispose(); return; }
        scene = created;
        scene.setBones($('arm3dBones').checked);
      } catch (error) {
        if (mine === ticket) fail(error);
        return;
      } finally {
        if (mine === ticket || !active) $('arm3dLoading').hidden = true;
      }
    }
    scene.setOpen(true);
    refresh();
    scene.look(getState().selectedId);
  }

  button.addEventListener('click', () => (active ? close() : open()));
  $('arm3dBones').addEventListener('change', (e) => scene?.setBones(e.target.checked));
  $('arm3dWhole').addEventListener('click', () => scene?.look(null));
  $('arm3dDetail').addEventListener('click', () => $('inspectorCard').scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  $('arm3dChips').addEventListener('click', (e) => {
    const id = e.target.closest('[data-arm3d-chip]')?.dataset.arm3dChip;
    if (!id) return;
    select(id);
    $('arm3dChips').querySelector(`[data-arm3d-chip="${id}"]`)?.focus({ preventScroll: true });
  });

  return {
    get active() { return active; },
    get scene() { return scene; },
    refresh,
    close,
    /** 從別處選了穴位：3D 有就轉過去，沒有就回平面圖。 */
    onSelect(id) {
      if (!active) return;
      if (!ARM3D_IDS.includes(id)) { close('這個穴位還沒有 3D，已回到平面圖。'); return; }
      scene?.look(id);
    }
  };
}
