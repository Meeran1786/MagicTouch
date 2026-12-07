// Classes page, phase 4: Homework, Class report and Test marks for the chosen section.
// Server: /api/class/… (server/roster-api.js); rules: shared/classwork.js.
import { MASTERY_LEVELS } from "/shared/curriculum-schema.js";
import { CLASSWORK, needsHelpFirst, toCsv, markPercent } from "/shared/classwork.js";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const SHORT = ["–", "T", "F", "P", "M"]; // Not started, Tried, Familiar, Proficient, Mastered
const when = (d) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : "";
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const plusDays = (n) => {
  const d = new Date(today() + "T00:00:00");
  d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const keyOf = (p) =>
  `${p.board}.${p.file
    .split("/")
    .pop()
    .replace(/\.json$/, "")}`;

export function mountClasswork(api) {
  let section = null;
  let students = [];
  let packs = [];
  let index = null;
  const packCache = new Map();
  let tab = "hw";
  let report = null;
  let tests = [];

  const say = (id, text, bad = false) => {
    $(id).textContent = text;
    $(id).classList.toggle("bad", bad);
  };
  async function packData(p) {
    if (!packCache.has(p.file))
      packCache.set(
        p.file,
        fetch(p.file, { cache: "no-cache" }).then((r) => r.json()),
      );
    return packCache.get(p.file);
  }
  const packByKey = (k) => packs.find((p) => keyOf(p) === k);
  const chapterTitle = (pk, ch) => {
    const p = packByKey(pk);
    const c = p && p.chapters.find((x) => x.id === ch);
    return c ? c.title : ch;
  };

  // ── tabs ──
  document.querySelector("#clWork .cl-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    drawTabs();
    load();
  });
  function drawTabs() {
    document
      .querySelectorAll("#clWork [data-tab]")
      .forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    document
      .querySelectorAll("#clWork [data-pane]")
      .forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== tab));
  }

  // ── homework ──
  $("clHwSets").innerHTML = Array.from({ length: CLASSWORK.setsMax }, (_, i) => `<option>${i + 1}</option>`).join("");
  $("clHwPack").addEventListener("change", fillChapters);
  function fillChapters() {
    const p = packByKey($("clHwPack").value);
    $("clHwChapter").innerHTML = p
      ? p.chapters.map((c, i) => `<option value="${esc(c.id)}">${i + 1}. ${esc(c.title)}</option>`).join("")
      : "";
  }
  $("clHwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/class/homework", {
        section: section.id,
        homework: {
          pack: $("clHwPack").value,
          chapter: $("clHwChapter").value,
          sets: Number($("clHwSets").value),
          due: $("clHwDue").value,
          note: $("clHwNote").value,
        },
      });
      $("clHwNote").value = "";
      say("clHwMsg", "Homework set. Students see it in MagicTutor.");
      loadHomework();
    } catch (err) {
      say("clHwMsg", err.message, true);
    }
  });
  async function loadHomework() {
    const { homework } = await api(`/api/class/homework?section=${encodeURIComponent(section.id)}`);
    $("clHwList").innerHTML = homework.length
      ? homework
          .map((h) => {
            const late = h.due < today() && h.done < h.of;
            const p = packByKey(h.pack);
            return `<li data-id="${esc(h.id)}">
              <div><strong>${esc(chapterTitle(h.pack, h.chapter))}</strong>
              <span>${esc(p ? p.subjectName : h.pack)} · ${h.sets} ${h.sets === 1 ? "set" : "sets"} · due ${esc(when(h.due))}${h.note ? " · " + esc(h.note) : ""}</span></div>
              <span class="cl-pill ${h.done === h.of && h.of ? "given" : late ? "refused" : "pending"}">${h.done} of ${h.of} done</span>
              <button type="button" class="btn btn-line cl-small" data-del="${esc(h.id)}">Remove</button></li>`;
          })
          .join("")
      : `<li class="cl-none">No homework yet.</li>`;
  }
  $("clHwList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-del]");
    if (!b) return;
    if (!b.dataset.sure) {
      b.dataset.sure = "1";
      b.textContent = "Sure? Remove";
      b.classList.add("btn-danger");
      return;
    }
    await api("/api/class/homework/delete", { section: section.id, id: b.dataset.del });
    loadHomework();
  });

  // ── class report ──
  $("clRepPack").addEventListener("change", loadReport);
  $("clRepHelp").addEventListener("change", drawReport);
  $("clRepLegend").innerHTML =
    MASTERY_LEVELS.map((l, i) => `<span><b class="cl-lv l${i}">${SHORT[i]}</b> ${esc(l.label)}</span>`).join("") +
    "<span>Number under a level: sets done</span>";
  async function loadReport() {
    const pk = $("clRepPack").value;
    if (!pk) return;
    report = await api(`/api/class/report?section=${encodeURIComponent(section.id)}&pack=${encodeURIComponent(pk)}`);
    report.chapters = (await packData(packByKey(pk))).chapters;
    drawReport();
  }
  function rows() {
    const ids = report.chapters.map((c) => c.id);
    const list = report.students.map((s) => ({ ...s }));
    return $("clRepHelp").checked ? needsHelpFirst(list, ids) : list;
  }
  function drawReport() {
    if (!report) return;
    const hw = report.homework.slice(-4);
    const chs = report.chapters;
    $("clRepInfo").textContent =
      `${report.students.length} students with a parent's consent` +
      (report.waiting ? ` · ${report.waiting} waiting for consent are not shown` : "") +
      ". This week = from Monday.";
    $("clRepHouses").innerHTML = (report.houses || [])
      .slice()
      .sort((a, b) => b.points - a.points)
      .map(
        (h, i) =>
          `<span class="cl-hp${i === 0 && h.points ? " top" : ""}"><b>${esc(h.mascot)} ${esc(h.name)}</b> ${h.points} points <small>${h.members} students</small></span>`,
      )
      .join("");
    const head = `<thead><tr><th>Roll</th><th>Name</th>${chs
      .map((c, i) => `<th title="${esc(c.title)}">${i + 1}</th>`)
      .join(
        "",
      )}<th>This week</th>${hw.map((h) => `<th title="${esc(chapterTitle(h.pack, h.chapter))}">HW ${esc(when(h.due))}</th>`).join("")}</tr></thead>`;
    const body = rows()
      .map((s) => {
        const cells = chs
          .map((c) => {
            const lv = s.levels[c.id] || 0;
            return `<td><b class="cl-lv l${lv}" title="${esc(c.title)}: ${esc(MASTERY_LEVELS[lv].label)}">${SHORT[lv]}</b>${s.sets[c.id] ? `<small>${s.sets[c.id]}</small>` : ""}</td>`;
          })
          .join("");
        const mins = Math.round(s.week.seconds / 60);
        const hwCells = hw
          .map((h) => {
            const st = s.homework[h.id];
            return `<td>${st.done ? (st.late ? '<span class="cl-pill pending">late</span>' : '<span class="cl-pill given">done</span>') : st.overdue ? '<span class="cl-pill refused">not done</span>' : `${st.sets}/${st.need}`}</td>`;
          })
          .join("");
        return `<tr><td>${esc(s.roll)}</td><th scope="row">${esc(s.name)}</th>${cells}<td class="cl-wk">${s.week.sets} ${s.week.sets === 1 ? "set" : "sets"} · ${mins} min${s.streak ? ` · 🔥${s.streak}` : ""}${s.points ? `<small>${s.points} pts</small>` : ""}</td>${hwCells}</tr>`;
      })
      .join("");
    $("clRep").innerHTML = head + `<tbody>${body}</tbody>`;
  }
  $("clRepCsv").addEventListener("click", () => {
    if (!report) return;
    const chs = report.chapters;
    const lines = [
      ["Roll", "Name", ...chs.map((c, i) => `${i + 1}. ${c.title}`), "Sets this week", "Minutes this week"],
      ...rows().map((s) => [
        s.roll,
        s.name,
        ...chs.map((c) => MASTERY_LEVELS[s.levels[c.id] || 0].label),
        s.week.sets,
        Math.round(s.week.seconds / 60),
      ]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toCsv(lines)], { type: "text/csv" }));
    a.download = `${section.name}-${$("clRepPack").value}-report.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ── test marks ──
  $("clTestForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/class/tests", {
        section: section.id,
        test: {
          name: $("clTestName").value,
          date: $("clTestDate").value,
          max: Number($("clTestMax").value),
          marks: {},
        },
      });
      $("clTestName").value = "";
      say("clTestMsg", "Test added. Type the marks below and press Save marks.");
      loadTests();
    } catch (err) {
      say("clTestMsg", err.message, true);
    }
  });
  async function loadTests() {
    tests = (await api(`/api/class/tests?section=${encodeURIComponent(section.id)}`)).tests;
    const ready = students.filter((s) => s.consent && s.consent.status === "given");
    $("clTests").innerHTML = tests.length
      ? tests
          .map((t) => {
            const vals = Object.values(t.marks).filter((m) => typeof m === "number");
            const avg = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length / t.max) * 100) : null;
            return `<details class="cl-test" data-id="${esc(t.id)}"><summary><strong>${esc(t.name)}</strong>
              <span>${esc(when(t.date))} · out of ${t.max} · ${vals.length} marked${avg !== null ? ` · class average ${avg}%` : ""}</span></summary>
              <table class="pp-table cl-marks"><thead><tr><th>Roll</th><th>Name</th><th>Marks (AB = absent)</th><th>%</th></tr></thead><tbody>
              ${ready
                .map((s) => {
                  const m = t.marks[s.id];
                  const pc = markPercent(m, t.max);
                  return `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td><input type="text" inputmode="decimal" class="cl-mark" data-student="${esc(s.id)}" value="${m === undefined ? "" : esc(m)}" aria-label="Marks for ${esc(s.name)}" /></td><td>${pc === null ? "" : pc + "%"}</td></tr>`;
                })
                .join("")}
              </tbody></table>
              ${ready.length < students.length ? `<p class="pp-help">${students.length - ready.length} students are not listed: marks are kept only after a parent agrees.</p>` : ""}
              <div class="tc-actions"><button type="button" class="btn btn-primary" data-save>Save marks</button>
              <button type="button" class="btn btn-line" data-remove>Remove test</button><span class="cl-msg" data-msg></span></div></details>`;
          })
          .join("")
      : `<p class="cl-none">No tests yet.</p>`;
  }
  $("clTests").addEventListener("click", async (e) => {
    const box = e.target.closest(".cl-test");
    if (!box) return;
    const t = tests.find((x) => x.id === box.dataset.id);
    const msg = box.querySelector("[data-msg]");
    if (e.target.closest("[data-save]")) {
      const marks = {};
      for (const inp of box.querySelectorAll(".cl-mark")) {
        const v = inp.value.trim().toUpperCase();
        if (!v) continue;
        marks[inp.dataset.student] = v === "AB" ? "AB" : Number(v);
      }
      try {
        await api("/api/class/tests", { section: section.id, test: { ...t, marks } });
        await loadTests();
        const again = document.querySelector(`.cl-test[data-id="${CSS.escape(t.id)}"]`);
        if (again) {
          again.open = true;
          again.querySelector("[data-msg]").textContent = "Saved.";
        }
      } catch (err) {
        msg.textContent = err.message;
        msg.classList.add("bad");
      }
    } else if (e.target.closest("[data-remove]")) {
      const b = e.target.closest("[data-remove]");
      if (!b.dataset.sure) {
        b.dataset.sure = "1";
        b.textContent = "Sure? Remove the test and its marks";
        b.classList.add("btn-danger");
        return;
      }
      await api("/api/class/tests/delete", { section: section.id, id: t.id });
      loadTests();
    }
  });

  function load() {
    if (!section) return;
    const job = tab === "hw" ? loadHomework() : tab === "report" ? loadReport() : loadTests();
    job.catch((err) => say(tab === "marks" ? "clTestMsg" : "clHwMsg", err.message, true));
  }

  return {
    async show(sec, list) {
      const changed = !section || section.id !== sec.id;
      section = sec;
      students = list;
      if (!index) index = await fetch("/curriculum/index.json", { cache: "no-cache" }).then((r) => r.json());
      if (changed) {
        packs = index.packs.filter((p) => p.board === sec.board && p.level === sec.level);
        const opts = packs.map((p) => `<option value="${esc(keyOf(p))}">${esc(p.subjectName)}</option>`).join("");
        $("clHwPack").innerHTML = opts;
        $("clRepPack").innerHTML = opts;
        fillChapters();
        $("clHwDue").value = plusDays(3);
        $("clTestDate").value = today();
        report = null;
        $("clRep").innerHTML = "";
      }
      $("clWork").classList.toggle("hidden", !packs.length);
      drawTabs();
      load();
    },
  };
}
