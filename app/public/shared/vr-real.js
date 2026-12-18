// Realism helpers for the VR worlds (2026-12-19): surfaces with relief, dirt where walls meet the
// ground, leafy trees and grass tufts made of picture cards. Everything stays cheap for the
// headset: a surface is one picture + one relief (normal) picture, a forest is two draw calls.
//
//   Real.surface(material, "/assets/vr/harappa/brick")   // brick.webp + brick-n.webp
//   Real.dirt(material, [0, 8])                           // darker near floors at y 0 and 8
//   const t = Real.trees([[x, y, z, scale], …], { leaves: "/assets/vr/common/neem.webp" })
//   const g = Real.tufts([[x, y, z, s], …])
import * as THREE from "three";

const tl = new THREE.TextureLoader();
const cache = new Map();
function load(url, srgb) {
  const key = url + (srgb ? "#c" : "");
  if (!cache.has(key)) {
    const t = tl.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    cache.set(key, t);
  }
  return cache.get(key);
}

// swap a material's picture for a photographic one with relief; the code-drawn picture stays
// until the files arrive (and if they never do)
function surface(mat, base, { normal = true, normalScale = 1, keepColor = true } = {}) {
  const img = new Image();
  img.onload = () => {
    const t = load(base + ".webp", true);
    const old = mat.map;
    if (old) {
      t.repeat.copy(old.repeat);
      t.offset.copy(old.offset);
    }
    mat.map = t;
    if (!keepColor) mat.color.set(0xffffff);
    if (normal) {
      mat.normalMap = load(base + "-n.webp", false);
      mat.normalScale.set(normalScale, normalScale);
    }
    mat.needsUpdate = true;
  };
  img.src = base + ".webp";
  return mat;
}

// darken a surface a little where it meets a floor (dust, damp and wear), by world height
// cut (optional): a shared uniform { value: metres }; above that height over the ground (give or
// take a broken, uneven edge) the surface is not drawn, so the buildings stand as ruins. 99 =
// whole. cutBase: a GLSL expression of vWP (the world position) for the ground's height there.
function dirt(mat, floors = [0], height = 0.9, strength = 0.4, cut = null, cutBase = "0.0") {
  const list = floors.map((f) => f.toFixed(2)).join(",");
  const n = floors.length;
  mat.onBeforeCompile = (sh) => {
    if (cut) sh.uniforms.uCut = cut;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vWP;\nuniform float uCut;\nconst float FLOORS[${n}] = float[${n}](${list});`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        ${
          cut
            ? `if (uCut < 90.0) {
          vec2 cell = floor(vWP.xz / 1.7);
          float r = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          float base = ${cutBase};
          if (vWP.y > base + uCut + r * 1.1 + 0.25 * sin(vWP.x * 3.1 + vWP.z * 2.3)) discard;
        }`
            : ""
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float vWY = vWP.y;
        float dk = 1.0;
        for (int i = 0; i < ${n}; i++) {
          float h = vWY - FLOORS[i];
          if (h > -0.05 && h < ${height.toFixed(2)}) dk = min(dk, mix(${(1 - strength).toFixed(2)}, 1.0, smoothstep(0.0, ${height.toFixed(2)}, h)));
        }
        diffuseColor.rgb *= dk;`,
      );
  };
  mat.customProgramCacheKey = () => "dirt" + list + height + strength + (cut ? "cut" : "");
  mat.needsUpdate = true;
  return mat;
}

// one leafy tree shape: a trunk with a few boughs, and a crown of crossed leaf cards
function treeGeometry({ height = 7, crown = 3.2, cards = 26, trunk = 0.22, seed = 3 } = {}) {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const wood = [];
  const t = new THREE.CylinderGeometry(trunk * 0.7, trunk, height * 0.62, 7, 1, true);
  t.translate(0, height * 0.31, 0);
  wood.push(t);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.CylinderGeometry(trunk * 0.25, trunk * 0.5, crown * 0.9, 5, 1, true);
    b.translate(0, crown * 0.45, 0);
    b.rotateZ(0.6 + r() * 0.4);
    b.rotateY((i / 4) * Math.PI * 2 + r());
    b.translate(0, height * 0.55, 0);
    wood.push(b);
  }
  const leaves = [];
  const cy = height - crown * 0.75;
  for (let i = 0; i < cards; i++) {
    const w = crown * (0.9 + r() * 0.5);
    const q = new THREE.PlaneGeometry(w, w);
    // spread over an ellipsoid, each card turned a different way
    const th = r() * Math.PI * 2,
      ph = Math.acos(1 - 2 * r()) * 0.85;
    q.rotateX(-0.3 + r() * 0.6);
    q.rotateY(r() * Math.PI);
    q.translate(
      Math.sin(ph) * Math.cos(th) * crown * 0.75,
      Math.cos(ph) * crown * 0.55,
      Math.sin(ph) * Math.sin(th) * crown * 0.75,
    );
    q.translate(0, cy, 0);
    leaves.push(q);
  }
  return { wood: mergeAll(wood), leaves: mergeAll(leaves) };
}
function mergeAll(list) {
  const out = new THREE.BufferGeometry();
  const names = ["position", "normal", "uv"];
  const total = list.reduce((a, g) => a + (g.index ? g.index.count : g.attributes.position.count), 0);
  names.forEach((n) => {
    const it = list[0].attributes[n].itemSize,
      arr = new Float32Array(total * it);
    let o = 0;
    list.forEach((g0) => {
      const g = g0.index ? g0.toNonIndexed() : g0;
      arr.set(g.attributes[n].array, o);
      o += g.attributes[n].array.length;
    });
    out.setAttribute(n, new THREE.BufferAttribute(arr, it));
  });
  out.computeBoundingSphere();
  return out;
}

// leafy trees, instanced: places = [[x, y, z, scale, turn?], …]
function trees(
  places,
  { leaves = "/assets/vr/common/neem.webp", bark = "/assets/vr/common/bark", tint = 0xffffff, shape = {} } = {},
) {
  const geo = treeGeometry(shape);
  const leafMat = new THREE.MeshStandardMaterial({
    map: load(leaves, true),
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.85,
    color: tint,
  });
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x8a7a6a, roughness: 1 });
  surface(barkMat, bark, { normalScale: 1.2 });
  const wood = new THREE.InstancedMesh(geo.wood, barkMat, places.length);
  const crown = new THREE.InstancedMesh(geo.leaves, leafMat, places.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  places.forEach(([x, y, z, s = 1, turn], i) => {
    q.setFromAxisAngle(up, turn !== undefined ? turn : i * 2.39);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
    wood.setMatrixAt(i, m);
    crown.setMatrixAt(i, m);
  });
  [wood, crown].forEach((x) => {
    x.castShadow = true;
    x.receiveShadow = true;
    x.computeBoundingSphere();
  });
  return { wood, crown, meshes: [wood, crown], count: places.length };
}

// grass tufts: two crossed picture cards each, instanced
function tufts(places, { src = "/assets/vr/common/grass-tuft.webp", size = 0.7 } = {}) {
  const a = new THREE.PlaneGeometry(size, size);
  a.translate(0, size / 2, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const geo = mergeAll([a, b]);
  const mat = new THREE.MeshStandardMaterial({
    map: load(src, true),
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 1,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, places.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  places.forEach(([x, y, z, s = 1], i) => {
    q.setFromAxisAngle(up, i * 1.7);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
    mesh.setMatrixAt(i, m);
  });
  mesh.computeBoundingSphere();
  return mesh;
}

export const Real = { surface, dirt, trees, tufts, load };
