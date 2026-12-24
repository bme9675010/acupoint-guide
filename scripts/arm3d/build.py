"""產生 3D 右手臂：assets/arm3d/arm.bin（皮膚網格）與 data/arm3dPoints.js（骨頭標記、8 個穴位）。

底模：MakeHuman base.obj（CC0 1.0），來源與雜湊見 assets/arm3d/SOURCE.md。底模檔不放進專案。
執行：blender -b --factory-startup -P scripts/arm3d/build.py -- <base.obj> <專案資料夾>

座標（單位 dm＝10 公分，右手）：原點＝腕關節中心，+x 往拇指側（橈側），+y 往指尖，+z 往手掌面。
穴位都由骨頭標記算出，再沿指定方向投射到皮膚；不是用眼睛點的。
"""
import bpy, bmesh, hashlib, json, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, root = sys.argv[sys.argv.index('--') + 1:]
SHA = '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c'
assert hashlib.sha256(open(src, 'rb').read()).hexdigest() == SHA, '底模版本不同，穴位要重新核對'

V, G, group = [], {}, None
for line in open(src, encoding='utf-8'):
    p = line.split()
    if not p: continue
    if p[0] == 'v': V.append([float(x) for x in p[1:4]])
    elif p[0] == 'g': group = p[1]
    elif p[0] == 'f': G.setdefault(group, []).append([int(x.split('/')[0]) - 1 for x in p[1:]])
V = np.array(V)
joint = {k[8:]: V[sorted({i for f in faces for i in f})].mean(0) for k, faces in G.items() if k.startswith('joint-r-')}
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
lerp = lambda a, b, t: a + (b - a) * t

wrist0 = joint['hand']
y = unit(joint['finger-3-1'] - wrist0)
x = joint['finger-2-1'] - joint['finger-5-1']; x = unit(x - y * (x @ y))
R = np.array([x, y, np.cross(x, y)])
to_hand = lambda p: (np.asarray(p) - wrist0) @ R.T
J = {k: to_hand(v) for k, v in joint.items()}

# ---- 皮膚：右前臂與手，上臂留一小段 ----
axis = joint['elbow'] - joint['shoulder']; length = np.linalg.norm(axis); axis = axis / length
t = (V - joint['shoulder']) @ axis / length
faces = [f for f in G['body'] if all(t[i] > .66 and V[i][0] < -2 for i in f)]
bm = bmesh.new(); made = {}
for f in faces: bm.faces.new([made.setdefault(i, None) or made.__setitem__(i, bm.verts.new(to_hand(V[i]))) or made[i] for i in f])
near = made[min(made, key=lambda i: np.linalg.norm(V[i] - wrist0))]
seen, stack = {near}, [near]
while stack:
    for e in stack.pop().link_edges:
        for v in e.verts:
            if v not in seen: seen.add(v); stack.append(v)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in seen], context='VERTS')
mesh = bpy.data.meshes.new('arm'); bm.to_mesh(mesh); bm.free()
obj = bpy.data.objects.new('arm', mesh); bpy.context.collection.objects.link(obj)
sub = obj.modifiers.new('smooth', 'SUBSURF'); sub.levels = 1
ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()); skin = bmesh.new(); skin.from_mesh(ev.to_mesh())
bmesh.ops.triangulate(skin, faces=skin.faces[:]); skin.normal_update()
tree = BVHTree.FromBMesh(skin)

def project(start, direction, limit=1.2):
    """從骨頭往外打到皮膚：回傳皮膚上的點和朝外的法線。"""
    d = Vector(unit(direction)); hit, normal, _, _ = tree.ray_cast(Vector(start), d, limit)
    assert hit is not None, '沒有打到皮膚'
    if normal.dot(d) < 0: normal = -normal
    return np.array(hit), np.array(normal)

# ---- 骨頭標記 ----
X, Y, Z = np.eye(3)
elbow, wrist = J['elbow'], np.zeros(3)
upper = unit(J['shoulder'] - elbow); fore = unit(wrist - elbow)
front = unit(upper + fore)                      # 手肘彎曲的內側（肘窩）
side = unit(np.cross(upper, fore)); side = side if side @ -Z > 0 else -side   # 肘外側：拇指朝上時和手背同側
CREASE = .10                                    # 腕掌側遠端橫紋在腕關節遠端約 1 公分
crease = fore * CREASE
cun = np.linalg.norm(elbow - crease) / 12       # 腕橫紋到肘橫紋＝12 寸
palm = unit(Z - fore * (Z @ fore)); radial = unit(X - fore * (X @ fore)); radial = unit(radial - palm * (radial @ palm))
along = lambda n: crease - fore * cun * n       # 腕橫紋往手肘 n 寸的中軸點

B = {}
B['mc2'] = [np.array([.125, .32, .03]), J['finger-2-1']]
B['mc3'] = [np.array([.0, .31, .02]), J['finger-3-1']]
B['mc4'] = [np.array([-.09, .30, .02]), J['finger-4-1']]
B['mc5'] = [np.array([-.17, .28, .03]), J['finger-5-1']]
cmc1 = J['finger-1-1'] + unit(J['finger-1-1'] - J['finger-1-2']) * .10 + X * .03   # 第一掌骨長約 4 公分
B['mc1'] = [cmc1, J['finger-1-2']]
for n in range(1, 6):
    for k in range(1, 4):
        if n == 1 and k == 1: continue          # 拇指第 1 段是掌骨
        B[f'ph{n}{k}'] = [J[f'finger-{n}-{k}'], lerp(J[f'finger-{n}-{k}'], J[f'finger-{n}-{k + 1}'], .9)]
styloid = radial * .165 + fore * .03
B['radius'] = [elbow + side * .13 + fore * .20, styloid - radial * .03]
B['ulna'] = [elbow - front * .12 - side * .04, -radial * .13 - palm * .05 - fore * .02]
B['humerus'] = [elbow + upper * .06, elbow + upper * .62]
epi_skin, _ = project(elbow + upper * .10, side)
epicondyle = lerp(elbow + upper * .10, epi_skin, .86)
piso_skin, piso_n = project(-radial * .15 + fore * .17, palm)
pisiform = piso_skin - piso_n * .055

def tendon(offset, end):
    """屈側肌腱：在皮膚下 0.03，從前臂 6 寸延伸到手腕。"""
    pts = []
    for n in np.linspace(6, end, 9):
        hit, normal = project(along(n) + radial * offset(n), palm); pts.append(hit - normal * .03)
    return pts
pl_x, fcr_x, fcu_x = (lambda n: .0), (lambda n: .085), (lambda n: -.145 - .004 * n)
tendons = {'pl': tendon(pl_x, -.3), 'fcr': tendon(fcr_x, -.3), 'fcu': tendon(fcu_x, -.2)}
tendons['fcu'].append(pisiform)

def arc(center, a, b, degrees):
    return [project(center, a * np.cos(r) + b * np.sin(r))[0] for r in np.radians(np.linspace(-degrees, degrees, 25))]
wrist_line = arc(crease, palm, radial, 75)
elbow_line = arc(elbow, front, side, 62)

# ---- 穴位 ----
mid = lambda k, r=.5: lerp(B[k][0], B[k][1], r)
perp = lambda v, bone: unit(v - unit(bone[1] - bone[0]) * (v @ unit(bone[1] - bone[0])))
P = {}
P['LI4'] = project(mid('mc2') + perp(X, B['mc2']) * .075, -Z)
P['LU10'] = project(mid('mc1'), perp(X, B['mc1']) + palm * .25)
at = .64
P['PC8'] = project(lerp(mid('mc2', at), mid('mc3', at), .62), Z)
P['SI3'] = project(lerp(B['mc5'][1], B['mc5'][0], .24), perp(-X, B['mc5']) + Z * .12)
P['HT7'] = project(crease + radial * (fcu_x(0) + .05), palm)
P['PC6'] = project(along(2) + radial * (pl_x(2) + fcr_x(2)) / 2, palm)
P['LU7'] = project(along(1.5), radial)
P['LI11'] = project(elbow, front * np.cos(np.radians(56)) + side * np.sin(np.radians(56)))

# ---- 輸出 ----
skin.verts.ensure_lookup_table()
rim = [e for e in skin.edges if len(e.link_faces) == 1]
order = [rim[0].verts[0]]; used = set(); cur = rim[0].verts[0]
while True:
    step = next((e for e in cur.link_edges if e in set(rim) and e not in used), None)
    if step is None: break
    used.add(step); cur = step.other_vert(cur)
    if cur is order[0]: break
    order.append(cur)
assert len(order) == len(rim), '切口不是單一圈'
co = [tuple(v.co) for v in skin.verts]; tri = [[v.index for v in f.verts] for f in skin.faces]
centre = np.mean([v.co for v in order], 0); base = len(co); co += [tuple(v.co) for v in order] + [tuple(centre)]
for i in range(len(order)):
    a, b, c = base + i, base + (i + 1) % len(order), base + len(order)
    n = np.cross(np.subtract(co[b], co[a]), np.subtract(co[c], co[a]))
    tri.append([a, b, c] if n @ upper > 0 else [b, a, c])
co = np.array(co); lo, hi = co.min(0), co.max(0); scale = (hi - lo).max() / 65535
q = np.round((co - lo) / scale).astype('<u2'); idx = np.array(tri).astype('<u2'); assert len(co) < 65536
open(f'{root}/assets/arm3d/arm.bin', 'wb').write(q.tobytes() + idx.tobytes())
r = lambda v: [round(float(c), 4) for c in v]
data = {'mesh': {'vertices': len(co), 'triangles': len(tri), 'origin': r(lo), 'scale': float(scale)}, 'cun': round(float(cun), 4),
        'axes': {'fore': r(fore), 'palm': r(palm), 'radial': r(radial), 'elbowFront': r(front), 'elbowSide': r(side)},
        'marks': {k: r(v) for k, v in dict(wrist=wrist, crease=crease, elbow=elbow, styloid=styloid, pisiform=pisiform, epicondyle=epicondyle).items()},
        'bones': {k: [r(a), r(b)] for k, (a, b) in B.items()}, 'tendons': {k: [r(p) for p in v] for k, v in tendons.items()},
        'creases': {'wrist': [r(p) for p in wrist_line], 'elbow': [r(p) for p in elbow_line]},
        'points': {k: {'position': r(p), 'normal': r(n)} for k, (p, n) in P.items()}}
with open(f'{root}/data/arm3dPoints.js', 'w', encoding='utf-8', newline='\n') as f:
    f.write('// 由 scripts/arm3d/build.py 產生，不要手動修改。座標單位 dm，右手：+x 拇指側、+y 指尖、+z 手掌面。\nexport const ARM3D = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n')
print('OK', len(co), len(tri), 'cun', round(cun, 3), {k: r(p) for k, (p, n) in P.items()})
