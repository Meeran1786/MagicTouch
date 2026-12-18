// Real-looking people who walk, stand and look about in the VR worlds (2026-12-19).
//
// Each kind of person is a rigged, animated character file (assets/vr/people/<name>.glb: bodies
// from the CC0 MakeHuman data, motion-capture walks from the CMU database, exported with the free
// ara3d tool, then simplified to about 13,000 triangles with 512 px pictures). On loading, the
// parts of a character (skin, clothes, hair, eyes …) are merged into ONE skinned mesh with ONE
// material: their pictures are packed side by side into one atlas, so a person costs a single
// draw call on the headset. Clones share that mesh and material; only the bones are their own.
//
//   const crowd = await People.crowd({
//     kinds: { man: "/assets/vr/people/harappa-man.glb", … },
//     people: [{ kind: "man", path: [[x, z], [x, z] …], speed: 1.2 }, { kind: "woman", at: [x, z], yaw }],
//     groundAt: (x, z) => y,            // the floor under a point
//   });
//   root.add(crowd.group);  …  crowd.tick(dt, viewer)  …  crowd.thin(0.5)
//
// Walkers go along their path and back; standers idle (or play another clip). People far from
// the viewer are hidden, and those not close have their animation updated less often.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";

const CELL = 512; // each part's picture in the atlas
const loader = new GLTFLoader();
const cache = new Map();

function imageOf(tex) {
  return tex && tex.image && (tex.image.width || tex.image.videoWidth) ? tex.image : null;
}

// merge every skinned part of a character into one skinned mesh with one atlas material
function mergeCharacter(gltf) {
  const root = gltf.scene;
  const parts = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.isSkinnedMesh) parts.push(o);
  });
  if (!parts.length) return null;
  const skeleton = parts[0].skeleton;
  // the atlas: a grid of cells, one per material
  const mats = [...new Set(parts.map((p) => p.material))];
  const cols = Math.ceil(Math.sqrt(mats.length)),
    rows = Math.ceil(mats.length / cols);
  const canvas = document.createElement("canvas");
  canvas.width = cols * CELL;
  canvas.height = rows * CELL;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const cellOf = new Map();
  let anyCut = false;
  mats.forEach((m, i) => {
    const cx = (i % cols) * CELL,
      cy = Math.floor(i / cols) * CELL;
    const img = imageOf(m.map);
    const col = m.color ? m.color.clone() : new THREE.Color(1, 1, 1);
    if (img) {
      g.drawImage(img, cx, cy, CELL, CELL);
      if (col.r < 0.99 || col.g < 0.99 || col.b < 0.99) {
        // the material's own colour multiplies its picture (alpha kept)
        const d = g.getImageData(cx, cy, CELL, CELL),
          px = d.data;
        const [r, gg, b] = [col.r, col.g, col.b].map((c) => Math.pow(c, 1 / 2.2));
        for (let j = 0; j < px.length; j += 4) {
          px[j] *= r;
          px[j + 1] *= gg;
          px[j + 2] *= b;
        }
        g.putImageData(d, cx, cy);
      }
    } else {
      g.fillStyle = "#" + col.getHexString(THREE.SRGBColorSpace);
      g.fillRect(cx, cy, CELL, CELL);
    }
    if (m.transparent || m.alphaTest > 0) anyCut = true;
    // a 1 px inset keeps neighbouring cells from bleeding into each other
    cellOf.set(m, {
      u: (cx + 1) / canvas.width,
      v: (cy + 1) / canvas.height,
      su: (CELL - 2) / canvas.width,
      sv: (CELL - 2) / canvas.height,
    });
  });
  const geos = parts.map((p) => {
    const geo = p.geometry.clone();
    for (const k of Object.keys(geo.attributes))
      if (!["position", "normal", "uv", "skinIndex", "skinWeight"].includes(k)) geo.deleteAttribute(k);
    for (const k of Object.keys(geo.morphAttributes)) delete geo.morphAttributes[k];
    if (!geo.attributes.uv)
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const c = cellOf.get(p.material),
      uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      // wrap into 0…1, then into the part's cell (the picture's top is the atlas cell's top)
      let u = uv.getX(i),
        v = uv.getY(i);
      u -= Math.floor(u);
      v -= Math.floor(v);
      uv.setXY(i, c.u + u * c.su, c.v + v * c.sv);
    }
    return geo;
  });
  // every part is bound to the same skeleton: merge them as they are
  const merged = mergeGeos(geos);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // glTF pictures are not flipped, nor is the atlas
  tex.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.75,
    metalness: 0,
    alphaTest: anyCut ? 0.5 : 0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.position.copy(parts[0].position);
  mesh.quaternion.copy(parts[0].quaternion);
  mesh.scale.copy(parts[0].scale);
  mesh.bindMode = parts[0].bindMode;
  mesh.bind(skeleton, parts[0].bindMatrix);
  mesh.castShadow = true;
  // swap the parts for the merged mesh in the character's own tree, so it clones with the bones
  const host = parts[0].parent;
  parts.forEach((p) => p.parent.remove(p));
  host.add(mesh);
  // props held by a bone (a pot on the head, a camera) stay as they are
  return root;
}

function mergeGeos(list) {
  const out = new THREE.BufferGeometry();
  const names = ["position", "normal", "uv", "skinIndex", "skinWeight"];
  let total = 0,
    totalIdx = 0;
  list.forEach((g) => {
    total += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  });
  names.forEach((n) => {
    const a0 = list[0].attributes[n];
    const Arr = n === "skinIndex" ? Uint16Array : Float32Array;
    const arr = new Arr(total * a0.itemSize);
    let off = 0;
    list.forEach((g) => {
      const a = g.attributes[n];
      for (let i = 0; i < a.count; i++)
        for (let j = 0; j < a.itemSize; j++) arr[(off + i) * a.itemSize + j] = a.getComponent(i, j);
      off += a.count;
    });
    out.setAttribute(n, new THREE.BufferAttribute(arr, a0.itemSize));
  });
  const idx = new (total > 65535 ? Uint32Array : Uint16Array)(totalIdx);
  let vo = 0,
    io = 0;
  list.forEach((g) => {
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
    else for (let i = 0; i < n; i++) idx[io++] = i + vo;
    vo += n;
  });
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  out.boundingSphere.radius = Math.max(out.boundingSphere.radius, 1.2);
  return out;
}

function loadKind(url) {
  if (!cache.has(url))
    cache.set(
      url,
      loader.loadAsync(url).then((gltf) => {
        const root = mergeCharacter(gltf);
        const clips = {};
        gltf.animations.forEach((c) => (clips[c.name.toLowerCase()] = c));
        return { root, clips };
      }),
    );
  return cache.get(url);
}

const up = new THREE.Vector3(0, 1, 0);

export async function crowd({ kinds, people, groundAt = () => 0, far = 80, near = 25, walkSpeed = 1.25 }) {
  const group = new THREE.Group();
  group.name = "people";
  const loaded = {};
  await Promise.all(
    Object.entries(kinds).map(([k, url]) =>
      loadKind(url).then(
        (v) => (loaded[k] = v),
        () => null, // a missing file: that kind is simply left out
      ),
    ),
  );
  const list = [];
  people.forEach((p, i) => {
    const kind = loaded[p.kind];
    if (!kind || !kind.root) return;
    const obj = cloneSkinned(kind.root);
    obj.traverse((o) => {
      if (o.isMesh) o.frustumCulled = true;
    });
    const mixer = new THREE.AnimationMixer(obj);
    const walking = p.path && p.path.length > 1;
    const clipName = p.clip || (walking ? "walk" : "idle");
    const clip = kind.clips[clipName] || kind.clips.walk || Object.values(kind.clips)[0];
    if (clip) {
      const a = mixer.clipAction(clip);
      a.play();
      // the clip walks at about walkSpeed: match its pace to this person's speed
      if (walking) a.timeScale = (p.speed || walkSpeed) / walkSpeed;
      mixer.update((i * 0.37) % (clip.duration || 1));
    }
    const s = p.scale || 1;
    obj.scale.setScalar(s);
    const me = { obj, mixer, p, walking, seg: 0, dir: 1, d: (p.start || 0) * 1, acc: 0, n: i };
    if (walking) {
      // lengths of the path's segments
      me.lens = [];
      for (let j = 1; j < p.path.length; j++)
        me.lens.push(Math.hypot(p.path[j][0] - p.path[j - 1][0], p.path[j][1] - p.path[j - 1][1]));
      me.total = me.lens.reduce((a, b) => a + b, 0);
      me.d = ((p.start || 0) * me.total) % me.total;
      place(me, 0);
    } else {
      const [x, z] = p.at;
      obj.position.set(x, p.y !== undefined ? p.y : groundAt(x, z), z);
      obj.quaternion.setFromAxisAngle(up, p.yaw || 0);
    }
    group.add(obj);
    list.push(me);
  });

  // where a walker is after going d metres along the path (out and back)
  function place(me, dt) {
    const { p } = me;
    me.d += dt * (p.speed || walkSpeed) * me.dir;
    if (me.d > me.total) ((me.d = me.total), (me.dir = -1));
    if (me.d < 0) ((me.d = 0), (me.dir = 1));
    let d = me.d,
      j = 0;
    while (j < me.lens.length - 1 && d > me.lens[j]) d -= me.lens[j++];
    const a = p.path[j],
      b = p.path[j + 1],
      k = me.lens[j] ? d / me.lens[j] : 0;
    const x = a[0] + (b[0] - a[0]) * k,
      z = a[1] + (b[1] - a[1]) * k;
    const y = groundAt(x, z);
    me.obj.position.set(x, y, z);
    // face the way they walk (the characters face +z)
    const dx = (b[0] - a[0]) * me.dir,
      dz = (b[1] - a[1]) * me.dir;
    const want = Math.atan2(dx, dz);
    me.yaw = me.yaw === undefined ? want : me.yaw + wrap(want - me.yaw) * Math.min(1, dt * 4);
    me.obj.quaternion.setFromAxisAngle(up, me.yaw);
  }
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  let shown = list.length,
    frame = 0;
  return {
    group,
    count: list.length,
    // a slow headset: show only a share of the people
    thin(k) {
      shown = Math.floor(list.length * k);
    },
    tick(dt, viewer) {
      frame++;
      list.forEach((me, i) => {
        if (me.walking && dt) place(me, dt);
        const dist = viewer ? Math.hypot(me.obj.position.x - viewer.x, me.obj.position.z - viewer.z) : 0;
        const vis = i < shown && dist < far;
        me.obj.visible = vis;
        if (!vis || !dt) return;
        // close people animate every frame, the rest every third frame
        me.acc += dt;
        if (dist < near || (frame + i) % 3 === 0) {
          me.mixer.update(me.acc);
          me.acc = 0;
        }
      });
    },
  };
}

export const People = { crowd };
