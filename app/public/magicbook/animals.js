// Loads one of the wall's 3D animals (the same models and takes as the Wild Animals 3D
// activity) for MagicBook: returns { root, mixer, update(dt) }, standing on y = 0, `size` tall-ish.
import * as THREE from "three";
import { GLTFLoader } from "/vendor/three/jsm/loaders/GLTFLoader.js";

const loader = new GLTFLoader(),
  textures = new THREE.TextureLoader();
const gltf = (url) => new Promise((ok, fail) => loader.load(url, ok, undefined, fail));

// a = { dir, kind: "subclip" | "continuous" | "meshWalk", normal?, walk?, idle?: [from, to, fps] }
export async function loadAnimal(a, size) {
  const main = await gltf(a.dir + "model.glb");
  const walkTake = a.kind === "meshWalk" && a.walk ? await gltf(a.dir + a.walk) : null;
  const map = textures.load(a.dir + "diffuse.jpg");
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  const normalMap = a.normal ? textures.load(a.dir + a.normal) : null;
  if (normalMap) normalMap.flipY = false;
  await new Promise((ok) => (map.image ? ok() : (map.onUpdate = ok), setTimeout(ok, 1500)));
  const root = main.scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.88, metalness: 0 });
    o.frustumCulled = false;
  });
  const box = new THREE.Box3().setFromObject(root),
    s = box.getSize(new THREE.Vector3());
  root.scale.setScalar(size / Math.max(s.x, s.y, s.z, 1e-4));
  box.setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  root.position.set(-c.x, -box.min.y, -c.z);
  const wrap = new THREE.Group();
  wrap.add(root);
  const mixer = new THREE.AnimationMixer(root);
  const take = main.animations[0];
  let clip = null,
    speed = 1;
  if (a.kind === "subclip" && take && a.idle) clip = THREE.AnimationUtils.subclip(take, "idle", ...a.idle);
  else if (a.kind === "continuous") clip = take || null;
  else if (walkTake) {
    clip = walkTake.animations[0] || null; // only a walk take: a slow walk on the spot
    speed = 0.55;
  }
  if (clip) mixer.clipAction(clip).setEffectiveTimeScale(speed).play();
  return { root: wrap, mixer };
}
