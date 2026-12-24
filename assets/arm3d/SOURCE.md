# 3D 手臂模型來源

- `arm.bin`：由 MakeHuman 的人體底模裁出右前臂與手，細分一次後輸出。
- 底模：<https://github.com/makehumancommunity/makehuman>，`makehuman/data/3dobjs/base.obj`，commit `3c701a8e52f09e69922e8b598d23be2d7dfc49e3`
- SHA-256：`8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`
- 授權：CC0 1.0（MakeHuman 內建素材，全文見 `LICENSE-CC0.md`）
- 骨頭、大筋、橫紋與穴位位置由 `scripts/arm3d/build.py` 從底模的關節標記推算，是示意，不是醫學影像。

格式：先是頂點座標（每點 3 個 uint16），接著是三角形索引（每個 3 個 uint16）；換算用的原點與比例在 `data/arm3dPoints.js`。

Three.js r186 與 OrbitControls 放在 `vendor/three/`，MIT 授權。
