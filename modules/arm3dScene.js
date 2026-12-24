// 🖐️ 3D 右手臂的畫面（按需載入：Three.js 與模型只有打開 3D 才下載）。位置全部來自 data/arm3dPoints.js。
import * as THREE from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { ARM3D } from '../data/arm3dPoints.js';

const V = (a) => new THREE.Vector3(...a);
const GOLD = 0xd9a441;
const RED = 0xc8402f;

export async function loadArmGeometry(fetcher = fetch) {
  const res = await fetcher(new URL('../assets/arm3d/arm.bin', import.meta.url));
  if (!res.ok) throw new Error(`模型載入失敗（${res.status}）`);
  const { vertices, triangles, origin, scale } = ARM3D.mesh;
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength !== (vertices + triangles) * 6) throw new Error('模型檔案不完整');
  const packed = new Uint16Array(buffer, 0, vertices * 3);
  const positions = Float32Array.from(packed, (n, i) => n * scale + origin[i % 3]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer.slice(vertices * 6)), 1));
  geometry.computeVertexNormals();
  return geometry;
}

function bone(a, b, r1, r2, material) {
  const [from, to] = [V(a), V(b)];
  const group = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r2 * 0.8, r1 * 0.8, from.distanceTo(to), 14), material);
  shaft.position.lerpVectors(from, to, 0.5);
  shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  group.add(shaft);
  for (const [p, r] of [[from, r1], [to, r2]]) {
    const end = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), material);
    end.position.copy(p);
    group.add(end);
  }
  return group;
}

function buildInside() {
  const group = new THREE.Group();
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xf1e6cb, roughness: 0.75 });
  const keyMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.6 });
  const tendonMat = new THREE.MeshStandardMaterial({ color: 0x6f9a86, roughness: 0.6 });
  for (const [name, [a, b]] of Object.entries(ARM3D.bones)) {
    const size = name.startsWith('ph') ? [0.042, 0.034] : name.startsWith('mc') ? [0.055, 0.058]
      : { radius: [0.085, 0.1], ulna: [0.13, 0.06], humerus: [0.15, 0.11] }[name];
    group.add(bone(a, b, size[0], size[1], ['mc1', 'mc2'].includes(name) ? keyMat : boneMat));
  }
  for (const [mark, r] of [['pisiform', 0.05], ['styloid', 0.045], ['epicondyle', 0.06]]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), keyMat);
    m.position.set(...ARM3D.marks[mark]);
    group.add(m);
  }
  for (const line of Object.values(ARM3D.tendons)) {
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line.map(V)), 40, 0.02, 8), tendonMat));
  }
  return group;
}

/** 建立畫面。host 是空的容器；onPick(id) 在點選穴位時呼叫；onLost() 在顯示卡中斷時呼叫。 */
export async function createArmScene(host, { points, onPick, onLost }) {
  const geometry = await loadArmGeometry();
  const canvas = document.createElement('canvas');
  canvas.className = 'arm3d-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const labels = document.createElement('div');
  labels.className = 'arm3d-labels';
  host.append(canvas, labels);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb49a86, 1.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  scene.add(key, camera);

  const skin = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xe3b295, roughness: 0.72, transparent: true }));
  skin.renderOrder = 2;
  const inside = buildInside();
  scene.add(inside, skin);
  const creaseMat = new THREE.MeshBasicMaterial({ color: 0x9a5c4c });
  for (const line of Object.values(ARM3D.creases)) {
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line.map(V)), 60, 0.007, 6), creaseMat));
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 14;
  controls.rotateSpeed = 0.8;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const nodes = points.map((pt) => {
    const { position, normal } = ARM3D.points[pt.id];
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14), new THREE.MeshBasicMaterial({ color: 0x2a5b45 }));
    dot.position.set(...position);
    dot.renderOrder = 3;
    scene.add(dot);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'arm3d-label';
    button.tabIndex = -1; // 鍵盤操作用下方的穴位列，避免重複停留
    button.setAttribute('aria-hidden', 'true');
    button.dataset.arm3dPoint = pt.id;
    button.addEventListener('click', () => onPick(pt.id));
    labels.append(button);
    return { id: pt.id, position: V(position), normal: V(normal), dot, button };
  });

  let frame = 0;
  let flight = null;
  let selected = null;
  let open = true;
  const draw = () => { if (open && !frame) frame = requestAnimationFrame(render); };

  function render(now) {
    frame = 0;
    if (!open) return;
    if (flight) {
      flight.start ??= now;
      const t = Math.max(0, Math.min(1, (now - flight.start) / flight.duration));
      const e = t * t * (3 - 2 * t);
      controls.target.lerpVectors(flight.from.target, flight.to.target, e);
      const dir = flight.from.dir.clone().lerp(flight.to.dir, e);
      if (dir.lengthSq() < 0.02) dir.addScaledVector(flight.side, 0.3); // 正好轉到背面時，從側邊繞過去
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), THREE.MathUtils.lerp(flight.from.dist, flight.to.dist, e));
      if (t >= 1) flight = null;
    }
    controls.update();
    camera.updateMatrixWorld(); // 先更新鏡頭，下面的標籤才會跟圓點對齊
    key.position.copy(camera.position).add(new THREE.Vector3(2, 3, 0));
    const size = Math.max(0.55, Math.min(1.5, camera.position.distanceTo(controls.target) / 5));
    const { clientWidth: w, clientHeight: h } = canvas;
    for (const n of nodes) {
      const facing = camera.position.clone().sub(n.position).normalize().dot(n.normal) > 0.12;
      const p = n.position.clone().project(camera);
      n.dot.scale.setScalar(size * (n.id === selected ? 1.35 : 1));
      n.button.hidden = !facing || Math.abs(p.x) > 0.97 || Math.abs(p.y) > 0.97;
      n.button.classList.toggle('left', p.x > 0.35);
      n.button.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px)`;
    }
    renderer.render(scene, camera);
    if (flight) draw();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  }

  /** 轉到看得到某個穴位的那一面；沒有指定就看整隻手臂。 */
  function look(id) {
    const n = nodes.find((item) => item.id === id);
    const dir = n ? n.normal.clone().add(new THREE.Vector3(0, 0.12, 0)).normalize() : new THREE.Vector3(0.35, 0.05, 1).normalize();
    const target = n ? n.position.clone().addScaledVector(n.normal, -0.12) : new THREE.Vector3(0.1, -0.45, 0.2);
    const dist = (n ? 3.6 : 10.4) / Math.min(1, camera.aspect * (n ? 1.25 : 1.8));
    const offset = camera.position.clone().sub(controls.target);
    flight = {
      from: { target: controls.target.clone(), dir: offset.clone().normalize(), dist: offset.length() || dist },
      to: { target, dir, dist: Math.min(dist, controls.maxDistance) },
      side: new THREE.Vector3(1, 0, 0),
      duration: reduced.matches ? 1 : 700
    };
    if (reduced.matches) flight.start = -10;
    draw();
  }

  controls.addEventListener('change', draw);
  controls.addEventListener('start', () => { flight = null; });
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  const handleLost = (event) => { event.preventDefault(); onLost(); };
  canvas.addEventListener('webglcontextlost', handleLost);
  camera.position.set(3, 0, 8);
  resize();

  return {
    look,
    setBones(on) {
      skin.material.opacity = on ? 0.38 : 1;
      skin.material.depthWrite = !on;
      inside.visible = on;
      draw();
    },
    /** items：[{ id, label, selected, highlighted, forbidden }] */
    update(items) {
      for (const item of items) {
        const n = nodes.find((node) => node.id === item.id);
        if (item.selected) selected = item.id;
        n.button.textContent = item.label;
        n.button.classList.toggle('selected', item.selected);
        n.button.classList.toggle('forbidden', item.forbidden);
        n.dot.material.color.set(item.selected || item.forbidden ? RED : item.highlighted ? GOLD : 0x2a5b45);
      }
      if (!items.some((item) => item.selected)) selected = null;
      draw();
    },
    setOpen(on) { open = on; if (on) resize(); },
    dispose() {
      open = false;
      canvas.removeEventListener('webglcontextlost', handleLost);
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      renderer.dispose();
      canvas.remove();
      labels.remove();
    },
    debug: { camera, controls, nodes, skin, inside }
  };
}
