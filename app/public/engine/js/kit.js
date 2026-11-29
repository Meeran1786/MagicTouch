// MagicTouch shared kit: speech, sounds, feedback, confetti, score. Every template imports it.
import { audioCtx as sharedAudio } from "/shared/studio/soft-music.js";
// Motion, sound, low-spec and confetti come from the shared motion engine (the Gold Standard layer).
import { ME } from "/shared/motion-engine.js";
import { MagicAudio } from "/shared/audio-engine.js";

export const audioCtx = sharedAudio();
export const MT = (function () {
  // Voice goes through MagicAudio (/shared/audio-engine.js): a pre-generated clip when there is
  // one, otherwise the best offline voice. speak(text) in Indian English; speak(text, "hi-IN") or
  // "te-IN"; speak([part, part, …]) for a line built from parts (["Yes!", word]);
  // speak({ text, lang, clipId, src, onPart, queue }) for everything else.
  // speakSequence(["A", "N", "T", "Ant"], { gap, onPart }) says one item at a time (spelling).
  function speak(t, lang) {
    if (t == null || t === "") return Promise.resolve(false);
    return MagicAudio.speak(t && typeof t === "object" && !Array.isArray(t) ? t : { text: t, lang: lang });
  }
  // speakTemplate("It went from 1 A to {V/R} A.", (e) => shown value of e): a line filled in at run
  // time, said in parts that each have a clip (translated first when Hindi or Telugu is chosen)
  function speakTemplate(tpl, fill, opt) {
    return MagicAudio.speakTemplate(tpl, fill, opt);
  }
  function speakSequence(items, opt) {
    return MagicAudio.speakSequence(items, opt);
  }
  // A theme sound an activity names ("sfx": "cat"): plays /assets/sfx/themes/cat.ogg if it is
  // there, else nothing. theme(name, { loop, volume }) → { stop() }
  function theme(name, opt) {
    return MagicAudio.playTheme(name, opt);
  }
  // a recorded file of the activity's own (sound-poster spots): sound(url, { loop, volume })
  function sound(url, opt) {
    return MagicAudio.playSound(url, opt);
  }
  function stopSpeech() {
    MagicAudio.stop();
  }
  // Runs fn at least ms from now, and never while the voice or a picture's sound is still playing:
  // the next question waits for the answer line (and the animal's sound) to finish instead of
  // cutting them off or talking over them. Returns cancel().
  function whenSaid(ms, fn) {
    let id = 0,
      waited = 0,
      off = false;
    const tick = () => {
      if (off) return;
      if ((MagicAudio.speaking() || MagicAudio.themeBusy()) && waited < 8000) {
        waited += 150;
        id = setTimeout(tick, 150);
      } else if (waited > 0 && waited < 1e9) {
        waited = 1e9; // a short breath after the voice ends
        id = setTimeout(tick, 350);
      } else fn();
    };
    id = setTimeout(tick, ms);
    return () => {
      off = true;
      clearTimeout(id);
    };
  }
  // sounds, the sound switch, loops and device checks: see /shared/motion-engine.js
  const sfx = ME.sound;
  const soundOn = ME.sound.on;
  const setSound = ME.sound.set;
  const loop = ME.loop;
  const lowSpec = ME.lowSpec;
  const calm = ME.calm;
  let toastT = null;
  function toast(msg, kind) {
    const el = document.getElementById("mt-toast");
    el.textContent = msg;
    el.className = "show " + (kind || "");
    clearTimeout(toastT);
    toastT = setTimeout(function () {
      el.className = "";
    }, 1600);
  }
  // Design system: at most 60 confetti pieces, fewer on low-spec PCs, none with reduced motion.
  function confetti() {
    const c = ["#631654", "#CC3054", "#E96E24", "#F3A328", "#FBD064", "#2FA86A"];
    if (calm()) return;
    const n = lowSpec() ? 20 : 60;
    for (let i = 0; i < n; i++) {
      const e = document.createElement("div");
      e.className = "mt-confetti";
      e.style.cssText =
        "left:" +
        Math.random() * 100 +
        "vw;top:-20px;background:" +
        c[i % c.length] +
        ";animation-duration:" +
        (1.2 + Math.random() * 1.4) +
        "s;animation-delay:" +
        Math.random() * 0.4 +
        "s;";
      document.body.appendChild(e);
      setTimeout(
        (function (x) {
          return function () {
            x.remove();
          };
        })(e),
        3200,
      );
    }
  }
  // A short canvas confetti burst from the middle of `el` (1.2 s): at most 60 pieces, 24 on
  // low-spec PCs, none with reduced motion. One overlay canvas, removed when the burst ends.
  const burst = ME.burst;
  function score(t) {
    document.getElementById("mt-score").textContent = t || "";
  }
  function good(msg, say) {
    sfx.good();
    toast(msg || "Well done!", "good");
    if (say) speak(say);
  }
  function bad(msg, say) {
    sfx.bad();
    toast(msg || "Try again", "bad");
    if (say) speak(say);
  }
  // finish screen. extra: optional HTML under the message (e.g. a quiz review).
  // Inside a lesson pack, MT.next is set by the pack and adds a "Next step" button.
  function done(area, msg, onAgain, extra) {
    sfx.win();
    confetti();
    speak(msg);
    const d = document.createElement("div");
    d.className = "mt-done";
    d.innerHTML = "<div>" + msg + "</div>" + (extra ? '<div class="mt-done-x">' + extra + "</div>" : "");
    const row = document.createElement("div");
    row.className = "mt-done-b";
    d.appendChild(row);
    const b = document.createElement("button");
    b.className = "mt-btn" + (api.next ? " alt" : "");
    b.textContent = api.next ? "Do it again" : "Play again";
    b.addEventListener("click", onAgain);
    row.appendChild(b);
    if (api.next) {
      const n = document.createElement("button");
      n.className = "mt-btn";
      n.textContent = api.nextLabel || "Next step →";
      const go = api.next;
      n.addEventListener("click", function () {
        go();
      });
      row.appendChild(n);
    }
    area.appendChild(d);
  }
  // timers that belong to the current activity; cleared when another activity or the menu opens
  let timers = [];
  function later(fn, ms) {
    const t = setTimeout(fn, ms);
    timers.push(t);
    return t;
  }
  function clearLater() {
    timers.forEach(clearTimeout);
    timers = [];
  }
  // a picture box that keeps the SVG's shape, so % positions on it line up with the drawing
  function sceneBox(holder, svgText) {
    holder.style.display = "flex";
    holder.style.alignItems = "center";
    holder.style.justifyContent = "center";
    holder.style.minHeight = "0";
    holder.style.minWidth = "0";
    const box = document.createElement("div");
    box.style.position = "relative";
    box.innerHTML = svgText;
    holder.appendChild(box);
    const svg = box.querySelector("svg");
    let W = 400;
    let H = 400;
    if (svg) {
      const vb = (svg.getAttribute("viewBox") || "").split(/[ ,]+/).map(Number);
      if (vb.length === 4 && vb[2] > 0) {
        W = vb[2];
        H = vb[3];
      }
      svg.style.cssText += ";position:absolute;left:0;top:0;width:100%;height:100%;display:block;";
    }
    function fit() {
      const w = holder.clientWidth,
        h = holder.clientHeight;
      if (!w || !h) return;
      const k = Math.min(w / W, h / H);
      box.style.width = W * k + "px";
      box.style.height = H * k + "px";
    }
    fit();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(fit);
      ro.observe(holder);
    } else window.addEventListener("resize", fit);
    requestAnimationFrame(fit);
    return box;
  }
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }
  // an item's face: {icon:"🐦", text:"Bird"} or {fraction:[1,2]} or {svg:"<svg…>"}
  function face(it) {
    if (it.fraction)
      return (
        fractionSVG(it.fraction[0], it.fraction[1]) +
        '<div class="txt">' +
        it.fraction[0] +
        "/" +
        it.fraction[1] +
        "</div>"
      );
    if (it.dots) return dotsSVG(it.dots) + (it.text ? '<div class="txt">' + it.text + "</div>" : "");
    return (
      (it.svg || "") +
      (it.icon ? '<div class="ico">' + it.icon + "</div>" : "") +
      (it.text ? '<div class="txt">' + it.text + "</div>" : "")
    );
  }
  function fractionSVG(n, d) {
    let s = '<svg viewBox="-55 -55 110 110" width="96" height="96">';
    for (let i = 0; i < d; i++) {
      const a0 = (i / d) * 2 * Math.PI - Math.PI / 2,
        a1 = ((i + 1) / d) * 2 * Math.PI - Math.PI / 2;
      s +=
        '<path d="M0 0 L' +
        50 * Math.cos(a0) +
        " " +
        50 * Math.sin(a0) +
        " A50 50 0 0 1 " +
        50 * Math.cos(a1) +
        " " +
        50 * Math.sin(a1) +
        'Z" fill="' +
        (i < n ? "#E96E24" : "#FFF0D8") +
        '" stroke="#3D0E37" stroke-width="2.5"/>';
    }
    return s + "</svg>";
  }
  function dotsSVG(n) {
    const cols = 5;
    const rows = Math.ceil(n / cols);
    let s =
      '<svg viewBox="0 0 ' + cols * 22 + " " + rows * 22 + '" width="' + cols * 20 + '" height="' + rows * 20 + '">';
    for (let i = 0; i < n; i++)
      s +=
        '<circle cx="' +
        (11 + (i % cols) * 22) +
        '" cy="' +
        (11 + Math.floor(i / cols) * 22) +
        '" r="8" fill="' +
        (i < 10 ? "#CC3054" : "#E96E24") +
        '"/>';
    return s + "</svg>";
  }
  const api = {
    lowSpec: lowSpec,
    calm: calm,
    loop: loop,
    soundOn: soundOn,
    setSound: setSound,
    later: later,
    clearLater: clearLater,
    sceneBox: sceneBox,
    speak: speak,
    speakSequence: speakSequence,
    speakTemplate: speakTemplate,
    theme: theme,
    sound: sound,
    stopSpeech: stopSpeech,
    whenSaid: whenSaid,
    sfx: sfx,
    toast: toast,
    confetti: confetti,
    burst: burst,
    score: score,
    good: good,
    bad: bad,
    done: done,
    shuffle: shuffle,
    face: face,
    templates: {},
    next: null,
    nextLabel: null,
  };
  return api;
})();
