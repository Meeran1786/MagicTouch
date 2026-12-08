// The one menu bar of every MagicTouch page read on a laptop, tablet or phone (not the projector wall):
// the MagicTouch mark and the school's name on the left, the menu of this kind of user in the middle,
// who is signed in and Sign out on the right. A page only writes
//
//   <header class="mt-appbar" data-app="teacher" data-active="week">
//     <span data-slot="who" id="…"></span>              (optional: the page fills it, the bar places it)
//     <button data-slot="out" id="…">Sign out</button>  (optional: the page's own sign-out button)
//     <nav data-slot="tabs">…</nav>                      (optional: the page's own tabs, a second row)
//     <span data-slot="extra">…</span>                   (optional: shown beside Sign out)
//     <span data-slot="keep">…</span>                    (optional: kept, hidden, for the page's script)
//   </header>
//
// and imports this module. The page keeps its own ids and handlers; the bar only lays them out.
// Apps: "home" (the school's front door), "teacher" (MagicTeacher; a school login sees the admin menu),
// "admin" (School view), "tutor" (MagicTutor), "parent" (the parent page), "owner" (the cloud's
// owner console for Maqsusi EduTech).
import { loadBranding } from "/shared/branding.js";

const TOKEN_KEY = "wallAuthToken";

const MENUS = {
  teacher: [
    { id: "plans", label: "Lesson plans", href: "/teacher/" },
    { id: "week", label: "My week", href: "/teacher/week.html" },
    { id: "papers", label: "Question papers", href: "/teacher/paper.html" },
    { id: "questions", label: "Question bank", href: "/teacher/questions.html" },
    { id: "classes", label: "Classes and students", href: "/teacher/classes.html" },
    { id: "wall", label: "Classroom wall", href: "/wall/" },
  ],
  admin: [
    { id: "school", label: "Dashboard", href: "/school/" },
    { id: "classes", label: "Classes and students", href: "/teacher/classes.html" },
    { id: "plans", label: "Lesson plans", href: "/teacher/" },
    { id: "papers", label: "Question papers", href: "/teacher/paper.html" },
    { id: "questions", label: "Question bank", href: "/teacher/questions.html" },
    { id: "wall", label: "Classroom wall", href: "/wall/" },
  ],
  owner: [{ id: "schools", label: "All schools", href: "/owner/" }],
  home: [],
  tutor: [],
  parent: [],
};
const APP_NAME = {
  home: "",
  teacher: "MagicTeacher",
  admin: "School admin",
  tutor: "MagicTutor",
  parent: "For parents",
  owner: "Owner console",
};

const MARK =
  '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#631654"/>' +
  '<circle cx="20" cy="20" r="11" fill="none" stroke="#F3A328" stroke-width="2.4" opacity=".7"/>' +
  '<circle cx="20" cy="20" r="5" fill="#FBD064"/>' +
  '<path d="M26 8l1.4 3.2L30.6 12.6 27.4 14 26 17.2 24.6 14 21.4 12.6 24.6 11.2z" fill="#E96E24"/></svg>';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function role() {
  let token = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
  if (!token) return null;
  try {
    const r = await fetch("/api/auth/me", { headers: { authorization: "Bearer " + token }, cache: "no-store" });
    return r.ok ? (await r.json()).role || null : null;
  } catch {
    return null;
  }
}

async function signOut() {
  let token = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked */
  }
  if (token)
    await fetch("/api/auth/logout", { method: "POST", headers: { authorization: "Bearer " + token } }).catch(() => {});
  location.href = "/";
}

function drawMenu(bar, app) {
  const nav = bar.querySelector(".mt-menu");
  const items = MENUS[app] || [];
  const active = bar.dataset.active || "";
  nav.innerHTML = items
    .map(
      (m) =>
        `<a href="${m.href}"${m.id === active ? ' aria-current="page"' : ""}${m.id === "wall" ? ' class="mt-menu-wall"' : ""}>${esc(m.label)}</a>`,
    )
    .join("");
  nav.hidden = !items.length;
  bar.querySelector(".mt-app").textContent = APP_NAME[app] || "";
  bar.querySelector(".mt-app").hidden = !APP_NAME[app];
}

function mount(bar) {
  if (bar.dataset.ready) return;
  bar.dataset.ready = "1";
  const slots = {};
  for (const el of [...bar.querySelectorAll(":scope > [data-slot]")]) slots[el.dataset.slot] = el;
  bar.textContent = "";
  bar.insertAdjacentHTML(
    "afterbegin",
    `<div class="mt-row">
      <a class="mt-brand" href="/" aria-label="School home">${MARK}<span class="mt-word">MagicTouch</span></a>
      <span class="mt-school" hidden><img class="mt-logo" alt="" hidden /><span class="mt-school-name"></span></span>
      <span class="mt-app" hidden></span>
      <nav class="mt-menu" aria-label="Main menu" hidden></nav>
      <span class="mt-right"></span>
    </div>`,
  );
  const right = bar.querySelector(".mt-right");
  if (slots.who) {
    slots.who.classList.add("mt-who");
    right.appendChild(slots.who);
  }
  if (slots.extra) right.appendChild(slots.extra);
  if (slots.out) {
    slots.out.classList.add("mt-out");
    right.appendChild(slots.out);
  } else if (bar.dataset.app === "teacher" || bar.dataset.app === "admin") {
    // MagicTeacher pages without their own button: the same sign-out, back to the school home
    const out = document.createElement("button");
    out.type = "button";
    out.className = "mt-out";
    out.textContent = "Sign out";
    out.addEventListener("click", signOut);
    right.appendChild(out);
  }
  if (slots.keep) {
    // elements the page's script still looks up (its old logo and name), kept out of sight
    slots.keep.hidden = true;
    bar.appendChild(slots.keep);
  }
  if (slots.tabs) {
    const row = document.createElement("div");
    row.className = "mt-tabs";
    row.appendChild(slots.tabs);
    bar.appendChild(row);
  }
  const app = bar.dataset.app || "home";
  drawMenu(bar, app);
  // MagicTeacher pages: a school (office) login gets the admin menu
  if (app === "teacher")
    role().then((r) => {
      if (r === "school") drawMenu(bar, "admin");
    });
  // the owner console runs on the cloud's main address, where no school's name belongs
  if (app !== "owner")
    loadBranding().then((b) => {
      const box = bar.querySelector(".mt-school");
      bar.querySelector(".mt-school-name").textContent = b.name || "";
      const logo = bar.querySelector(".mt-logo");
      if (b.logo) {
        logo.src = b.logo;
        logo.hidden = false;
      }
      box.hidden = !b.name && !b.logo;
    });
}

document.querySelectorAll(".mt-appbar").forEach(mount);
export const AppBar = { mount };
