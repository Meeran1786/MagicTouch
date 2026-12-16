// Hand tracking for the wall: webcam + MediaPipe Hand Landmarker (bundled, offline).
// Follows up to maxHands index fingertips. Same contract as ir-pen-tracker.js:
// finger_x / finger_y / finger_conf for the main hand (held through a few dropped
// frames), and fingers[] with every fingertip seen this frame.
import { HandLandmarker, FilesetResolver } from "/vendor/mediapipe-tasks/vision_bundle.mjs";
import { PointFilter } from "./one-euro.js";

const MODEL_URL = "/vendor/mediapipe-tasks/hand_landmarker.task";
const WASM_URL = "/vendor/mediapipe-tasks/wasm";

const INDEX_FINGER_TIP = 8;

export class HandTracker {
  static FINGER_GRACE_FRAMES = 3;
  // 1€ filter on the fingertip (camera px): steady when the hand holds still, quick when it moves
  static JUMP_PX = 130; // camera px in one frame: further than this is checked against the next frame
  static FILTER = { minCutoff: 0.8, beta: 0.02, dCutoff: 1.0 }; // steadier at rest, still quick on the move

  constructor({ camW = 640, camH = 480, maxHands = 1 } = {}) {
    this.camW = camW;
    this.camH = camH;
    this.maxHands = maxHands;

    // Legacy single-hand fields (primary hand) — used by the shared dot
    // calibration flow, which briefly "holds" the last position through
    // dropped frames via a grace period.
    this.finger_x = -1;
    this.finger_y = -1;
    this.finger_conf = 0;

    // Every detected hand's fingertip this frame: [{x, y, conf}, ...]
    // (no grace period — a hand that drops out this frame just isn't here).
    this.fingers = [];

    this._filters = Array.from({ length: maxHands }, () => new PointFilter(HandTracker.FILTER));
    this.fps = 0; // camera frames analysed per second
    this.detectMs = 0; // time the hand model takes per frame
    this._lastFrameAt = 0;
    this._lostFrames = 0;
    this._landmarker = null;
    this._video = null;
    this._stream = null;
    this._ready = false;
    this._lastVideoTime = -1;
    this.error = null;
  }

  async init(statusCb = () => {}) {
    try {
      statusCb("Loading hand-tracking model…");
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      this._landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: this.maxHands,
        // 0.5 (MediaPipe's own default): a shadow, a poster or a hand in the projected picture is not
        // taken for the teacher's hand as easily as at 0.3
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      statusCb("Requesting webcam access…");
      this._video = document.createElement("video");
      this._video.playsInline = true;
      this._video.muted = true;

      this._stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: this.camW }, height: { ideal: this.camH }, frameRate: { ideal: 30 } },
        audio: false,
      });
      this._video.srcObject = this._stream;
      await this._video.play();

      this._ready = true;
      statusCb("");
    } catch (err) {
      this.error = err;
      statusCb("Could not start camera / model: " + (err && err.message ? err.message : err));
      throw err;
    }
  }

  get ready() {
    return this._ready;
  }

  /** Grabs the latest video frame, runs detection, updates fingers[] + legacy finger_x/y/conf. */
  update() {
    if (!this._ready || !this._video || this._video.readyState < 2) return;
    if (this._video.currentTime === this._lastVideoTime) return; // no new frame yet
    this._lastVideoTime = this._video.currentTime;

    const nowMs = performance.now();
    const result = this._landmarker.detectForVideo(this._video, nowMs);
    const took = performance.now() - nowMs;
    this.detectMs = this.detectMs ? this.detectMs * 0.9 + took * 0.1 : took;
    if (this._lastFrameAt) {
      const dt = nowMs - this._lastFrameAt;
      if (dt > 0 && dt < 1000) this.fps = this.fps ? this.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
    }
    this._lastFrameAt = nowMs;

    this.fingers = [];
    const handLandmarks = result.landmarks || [];

    for (let i = 0; i < handLandmarks.length && i < this.maxHands; i++) {
      const lm = handLandmarks[i][INDEX_FINGER_TIP];
      if (!lm) continue;

      let conf = 1.0;
      if (result.handedness && result.handedness[i] && result.handedness[i][0]) {
        conf = Math.max(result.handedness[i][0].score, 0.01);
      }

      // Mirror horizontally to match a natural "point at the screen" feel.
      const x = (1 - lm.x) * this.camW;
      const y = lm.y * this.camH;

      // A jump across the picture in one frame is held back one frame: if the next frame agrees, the
      // pointer goes there; a one-frame glitch (a reflection, another hand) is ignored.
      const prev = this.fingers.length === 0 && i === 0 && this.finger_x >= 0 ? [this.finger_x, this.finger_y] : null;
      if (prev && Math.hypot(x - prev[0], y - prev[1]) > HandTracker.JUMP_PX) {
        const j = this._jump;
        if (!j || Math.hypot(x - j[0], y - j[1]) > HandTracker.JUMP_PX / 2) {
          this._jump = [x, y];
          this.fingers.push({ x: prev[0], y: prev[1], conf });
          continue;
        }
        if (this._filters[i]) this._filters[i].reset();
      }
      this._jump = null;
      if (!this._filters[i]) this._filters[i] = new PointFilter(HandTracker.FILTER);
      const [ax, ay] = this._filters[i].filter(x, y, nowMs);

      this.fingers.push({ x: ax, y: ay, conf });
    }

    if (this.fingers.length > 0) {
      this.finger_x = this.fingers[0].x;
      this.finger_y = this.fingers[0].y;
      this.finger_conf = this.fingers[0].conf;
      this._lostFrames = 0;
      return;
    }

    // Grace period: briefly hold the last known primary-hand position
    // through dropped frames (only affects the legacy single-hand fields,
    // used by calibration — `fingers[]` stays empty this frame).
    this._lostFrames += 1;
    if (this._lostFrames <= HandTracker.FINGER_GRACE_FRAMES && this.finger_x >= 0) {
      this.finger_conf *= 0.75;
      return;
    }

    this._filters.forEach((f) => f.reset());
    this.finger_x = -1;
    this.finger_y = -1;
    this.finger_conf = 0;
  }

  release() {
    if (this._stream) this._stream.getTracks().forEach((t) => t.stop());
    if (this._landmarker) this._landmarker.close();
  }
}
