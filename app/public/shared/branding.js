// The school's own logo and name (School view → Teams and looks → School logo). Sign-in pages show
// them: the wall sign-in, the School view and teacher sign-ins, MagicTutor and the parent page. On the
// MagicTouch cloud copy the same call answers for the school whose page it is (base = "/s/<id>").
// Kept in localStorage too, so the logo is there at once on the next visit, even before the server answers.
const KEY = "mtBranding";

/** → { name, logo } (empty when the school has not set one, or the server cannot be reached). */
export async function loadBranding(base = "") {
  const cacheKey = KEY + (base || "");
  let b = null;
  try {
    b = JSON.parse(localStorage.getItem(cacheKey) || "null");
  } catch {
    b = null;
  }
  try {
    const r = await fetch(base + "/api/branding", { cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      b = { name: d.name || "", logo: d.logo || null };
      try {
        localStorage.setItem(cacheKey, JSON.stringify(b));
      } catch {
        /* a full localStorage only loses the cache */
      }
    }
  } catch {
    /* offline: keep what we had */
  }
  return b || { name: "", logo: null };
}

/**
 * Puts the logo and name into a page: logo → an <img> (hidden without a logo), name → any element,
 * box → the element around both (hidden when the school has set neither).
 * → the branding, so a page can use the name elsewhere (its title).
 */
export async function showBranding({ base = "", logo, name, box } = {}) {
  const b = await loadBranding(base);
  if (box) box.hidden = !b.logo && !b.name;
  if (logo) {
    if (b.logo) {
      logo.src = b.logo;
      logo.alt = b.name ? b.name + " logo" : "School logo";
    }
    logo.hidden = !b.logo;
  }
  if (name) {
    name.textContent = b.name || "";
    name.hidden = !b.name;
  }
  return b;
}
