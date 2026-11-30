// MagicTouch screen text: the English | हिंदी | తెలుగు switch changes the words on screen as well
// as the voice. One shared layer, driven by the same tables as the voice (the activity's
// translations.json, the phrases' translations and shared/ui-text.js), so what is shown and what is
// said always match. English is kept and put back when English is chosen again. Formulas such as
// "x² + 2x + 5 = 0" stay as written; a line with no translation stays in English.
//
//   import { ScreenText } from "/shared/screen-text.js";
//   ScreenText.watch(document.body);   // the engine does this for every activity
import { MagicAudio } from "/shared/audio-engine.js";

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "CODE", "PRE", "svg"]);
const ATTRS = ["aria-label", "title", "placeholder"];
const original = new WeakMap(); // text node → its English
const origAttr = new WeakMap(); // element → { attr: English }
let observer = null;
let busy = false;
let lang = "en-IN";
const ARABIC = /[\u0600-\u06FF]/;
// one small rule for Urdu labels (see doText); added once, by this shared layer only
if (typeof document !== "undefined" && !document.getElementById("mt-rtl-style")) {
  const st = document.createElement("style");
  st.id = "mt-rtl-style";
  st.textContent = "[data-mt-rtl]{direction:rtl;unicode-bidi:plaintext;line-height:1.9}";
  (document.head || document.documentElement).appendChild(st);
}

function skipped(el) {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || (e.dataset && e.dataset.noTranslate !== undefined) || e.classList?.contains("st-langs"))
      return true;
  }
  return false;
}
function doText(n) {
  const raw = n.nodeValue;
  if (!raw || (!/[A-Za-z]/.test(raw) && !original.has(n))) return;
  let en = original.get(n);
  // the page changed the text since we translated it: that is its new English
  if (en === undefined || (n.__mtShown !== undefined && raw !== n.__mtShown)) {
    en = raw;
    original.set(n, en);
  }
  let out = en;
  if (lang !== "en-IN") {
    const lead = en.match(/^\s*/)[0],
      tail = en.match(/\s*$/)[0];
    const t = MagicAudio.displayText(en.trim(), lang);
    if (t) out = lead + t + tail;
  }
  const host = n.parentElement;
  // Urdu reads right to left: a label whose words are now Urdu runs right to left, in Nastaliq with
  // room for its tall letters (the page layout itself stays as it is)
  if (host) {
    const rtl =
      ARABIC.test(out) &&
      !/[A-Za-z]/.test(out) &&
      [...host.childNodes].every((c) => c.nodeType === 3 || c.tagName === "BR");
    if (rtl) host.setAttribute("data-mt-rtl", "");
    else if (host.hasAttribute("data-mt-rtl")) host.removeAttribute("data-mt-rtl");
  }
  // a two-line label (an early-years picture word in English and its second language) breaks there
  if (host && out.includes("\n")) {
    if (host.__mtWs === undefined) host.__mtWs = host.style.whiteSpace;
    host.style.whiteSpace = "pre-line";
  } else if (host && host.__mtWs !== undefined) {
    host.style.whiteSpace = host.__mtWs;
    delete host.__mtWs;
  }
  n.__mtShown = out;
  if (out !== raw) n.nodeValue = out;
}
function doAttrs(el) {
  let o = origAttr.get(el);
  for (const a of ATTRS) {
    if (!el.hasAttribute || !el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    if (!o) origAttr.set(el, (o = {}));
    if (o[a] === undefined || (o["_" + a] !== undefined && cur !== o["_" + a])) o[a] = cur;
    const t = lang !== "en-IN" ? MagicAudio.displayText(o[a], lang) : null;
    const out = t || o[a];
    o["_" + a] = out;
    if (out !== cur) el.setAttribute(a, out);
  }
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) {
    if (!skipped(root.parentElement)) doText(root);
    return;
  }
  if (root.nodeType !== 1 || skipped(root)) return;
  doAttrs(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) =>
      n.nodeType === 1 &&
      (SKIP.has(n.tagName) || n.classList.contains("st-langs") || n.dataset.noTranslate !== undefined)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = it.nextNode(); n; n = it.nextNode()) n.nodeType === 3 ? doText(n) : doAttrs(n);
}
function run(fn) {
  busy = true;
  try {
    fn();
  } finally {
    observer && observer.takeRecords();
    busy = false;
  }
}
let root = null;
export const ScreenText = {
  /** Keeps the words under root in the chosen language from now on. */
  watch(r = document.body) {
    root = r;
    lang = MagicAudio.speakingLang();
    if (!observer) {
      observer = new MutationObserver((list) => {
        if (busy) return;
        run(() => {
          for (const m of list) {
            if (m.type === "characterData") doText(m.target);
            else if (m.type === "attributes") doAttrs(m.target);
            else m.addedNodes.forEach(walk);
          }
        });
      });
      MagicAudio.onVoiceLang(() => ScreenText.refresh());
    }
    observer.disconnect();
    observer.observe(r, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
    run(() => walk(r));
  },
  /** Puts every watched word into the language chosen now. */
  refresh() {
    lang = MagicAudio.speakingLang();
    if (root) run(() => walk(root));
  },
};
window.MagicScreenText = ScreenText;
