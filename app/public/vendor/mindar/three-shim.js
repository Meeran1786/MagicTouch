// MindAR 1.2.5 was built against an older three.js that still had sRGBEncoding.
// three r170 dropped it; this shim gives MindAR the same three.js plus that one old name.
export * from "/vendor/three/build/three.module.min.js";
export const sRGBEncoding = 3001;
