// MagicTeacher on the wall: the Class mastery tab of the lesson screen (teacher/wall.html).
// The class answers the period plan's multiple-choice questions together on the wall; the result
// goes to POST /api/mastery and the class's level for every period of the subject is drawn from
// GET /api/mastery with the rules in shared/curriculum-schema.js (masteryLevel). Nothing per child.
// Gold Standard (CLAUDE.md §7): ME.split, .st-opt answers, ME.sound good/bad/win, ME.solved, ME.roll.
import { ME } from "/shared/motion-engine.js";
import { MASTERY_LEVELS, masteryLevel, masterySummary } from "/shared/curriculum-schema.js";

const TOKEN_KEY = "wallAuthToken";
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const LETTERS = ["A", "B", "C", "D"];

async function api(method, url, body) {
  let token = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {
    token = null;
  }
  if (!token) throw new Error("This screen is not signed in to the wall, so the class's progress is not saved.");
  const r = await fetch(url, {
    method,
    headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "The wall server did not answer (" + r.status + ").");
  return data;
}

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Mounts the tab in view. ctx: { pack, ref, chapter, topic } as loaded by lesson-wall.js.
 * Returns { refresh() } (called each time the tab is shown).
 */
export function mountMastery(view, ctx) {
  const { pack, ref, topic } = ctx;
  const packKey = `${ref.board}.${ref.pack}`;
  const lessonKey = `${packKey}.${ref.chapter}.${ref.topic}`;
  const questions = (topic.plan.homework && topic.plan.homework.mcq) || [];
  let periods = {};
  let note = "";

  const s = ME.split(view, { goal: "" });
  s.goal.hidden = false;
  s.goal.classList.add("lw-goal");
  s.goal.textContent = "Class quiz: " + topic.title;
  const board = el("article", "lw-board lw-mastery st-card");
  s.holder.append(board);

  // right panel: this period's level, the quiz button and the level key
  const now = el("div", "st-card lw-now");
  const nowK = el("div", "st-info-tag", "This period");
  const badge = el("div", "lw-badge");
  const last = el("p", "lw-last");
  const start = el("button", "st-btn lw-start", "Start class quiz");
  start.type = "button";
  start.disabled = !questions.length;
  start.addEventListener("click", () => {
    ME.sound.tap();
    quiz();
  });
  now.append(nowK, badge, last, start);
  const key = el("div", "st-card lw-key");
  key.append(el("div", "st-info-tag", "How the class levels up"));
  const keyList = el("ul");
  [
    "Tried: the class has taken a quiz.",
    "Familiar: 60% or more right.",
    "Proficient: 80% or more, with every hard question right.",
    "Mastered: Proficient again on a later day.",
  ].forEach((t, i) => {
    const li = el("li");
    li.append(el("span", "lw-sw lw-l" + (i + 1)), document.createTextNode(t));
    keyList.append(li);
  });
  key.append(keyList);
  s.panel.append(now, key);

  const levelOf = (k) => masteryLevel(periods[k] || []);

  function drawPanel() {
    const lv = levelOf(`${ref.chapter}.${ref.topic}`);
    badge.className = "lw-badge lw-l" + lv;
    badge.textContent = MASTERY_LEVELS[lv].label;
    const qs = periods[`${ref.chapter}.${ref.topic}`] || [];
    const q = qs[qs.length - 1];
    last.textContent = q
      ? `Last quiz: ${q.score} of ${q.total} right (${q.day}) · ${qs.length} ${qs.length === 1 ? "quiz" : "quizzes"}`
      : questions.length
        ? `${questions.length} questions, answered together as a class.`
        : "This period has no quiz questions yet.";
  }

  // ── overview: the subject's chapters and the class's level for every period ──
  function overview() {
    const all = [];
    pack.chapters.forEach((c, ci) => c.topics.forEach((t, ti) => all.push(levelOf(`${ci + 1}.${ti + 1}`))));
    const sum = masterySummary(all);
    board.replaceChildren();
    const head = el("div", "lw-m-head");
    const big = el("div", "lw-m-big");
    const pct = el("b");
    big.append(pct, el("span", null, "% class mastery"));
    const hText = el("div", "lw-m-htext");
    hText.append(
      el("h1", "lw-title", `${pack.subjectName}: class mastery`),
      el("p", "lw-m-sub", `${all.length} ${all.length === 1 ? "period plan" : "period plans"} written so far`),
    );
    head.append(hText, big);
    const bar = el("div", "lw-m-bar");
    sum.levels.forEach((n, i) => {
      if (!n) return;
      const seg = el("span", "lw-l" + i);
      seg.style.flexGrow = n;
      seg.title = `${MASTERY_LEVELS[i].label}: ${n}`;
      bar.append(seg);
    });
    const legend = el("div", "lw-m-legend");
    MASTERY_LEVELS.forEach((l, i) => {
      const it = el("span");
      it.append(el("span", "lw-sw lw-l" + i), document.createTextNode(`${l.label} ${sum.levels[i]}`));
      legend.append(it);
    });
    const list = el("ol", "lw-m-list");
    pack.chapters.forEach((c, ci) => {
      const li = el("li", c.topics.length ? "" : "lw-m-wait");
      if (ci + 1 === ref.chapter) li.classList.add("here");
      li.append(el("span", "lw-m-no", String(ci + 1)), el("span", "lw-m-ch", c.title));
      const cells = el("span", "lw-m-cells");
      if (!c.topics.length) cells.append(el("small", null, "plans coming"));
      c.topics.forEach((t, ti) => {
        const lv = levelOf(`${ci + 1}.${ti + 1}`);
        const cell = el("span", "lw-cell lw-l" + lv);
        cell.title = `Period ${ti + 1}: ${t.title} · ${MASTERY_LEVELS[lv].label}`;
        if (ci + 1 === ref.chapter && ti + 1 === ref.topic) cell.classList.add("here");
        cells.append(cell);
      });
      li.append(cells);
      list.append(li);
    });
    board.append(head, bar, legend, list);
    if (note) board.append(el("p", "lw-m-note", note));
    ME.roll(pct, sum.percent);
    drawPanel();
  }

  // ── the class quiz ──
  function quiz() {
    const qs = shuffled(questions).map((q) => {
      const order = shuffled([0, 1, 2, 3]);
      return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
    });
    let i = 0;
    let score = 0;
    let hard = 0;
    start.hidden = true;
    function ask() {
      const q = qs[i];
      board.replaceChildren();
      const head = el("div", "lw-head");
      head.append(
        el("span", "st-info-tag lw-tag lw-q-" + q.level, q.level),
        el("span", "lw-count", `Question ${i + 1} of ${qs.length}`),
      );
      const text = el("p", "lw-q", q.q);
      const opts = el("div", "st-opts lw-opts");
      const why = el("p", "lw-why");
      why.hidden = true;
      const next = el("button", "st-btn lw-next", i + 1 < qs.length ? "Next question →" : "See the result →");
      next.type = "button";
      next.hidden = true;
      next.addEventListener("click", () => {
        ME.sound.tap();
        i++;
        if (i < qs.length) ask();
        else finish();
      });
      q.options.forEach((o, j) => {
        const b = el("button", "st-opt");
        b.type = "button";
        b.append(el("span", "st-opt-l", LETTERS[j]), el("span", null, o));
        b.addEventListener("click", () => {
          const right = j === q.answer;
          [...opts.children].forEach((x, k) => {
            x.disabled = true;
            if (k === q.answer) x.classList.add("right");
          });
          if (right) {
            score++;
            if (q.level === "hard") hard++;
            ME.sound.good();
            ME.pop(b);
          } else {
            b.classList.add("wrong");
            ME.sound.bad();
            ME.nudge(b);
          }
          if (q.why) {
            why.textContent = q.why;
            why.hidden = false;
          }
          next.hidden = false;
        });
        opts.append(b);
      });
      const nav = el("div", "lw-nav");
      nav.append(el("span"), next);
      board.append(head, text, opts, why, nav);
    }
    async function finish() {
      const before = levelOf(`${ref.chapter}.${ref.topic}`);
      const result = {
        lesson: lessonKey,
        score,
        total: qs.length,
        hard,
        hardTotal: qs.filter((q) => q.level === "hard").length,
      };
      board.replaceChildren();
      const done = el("div", "lw-done");
      done.append(el("p", "lw-done-k", "Class result"), el("p", "lw-done-n", `${score} of ${qs.length} right`));
      const lvLine = el("p", "lw-done-l");
      done.append(lvLine);
      const back = el("button", "st-btn", "See class mastery");
      back.type = "button";
      back.addEventListener("click", () => {
        ME.sound.tap();
        start.hidden = false;
        overview();
      });
      done.append(back);
      board.append(done);
      try {
        const r = await api("POST", "/api/mastery", result);
        periods[`${ref.chapter}.${ref.topic}`] = r.quizzes;
        note = "";
        // a level up to Familiar or higher is celebrated; Tried is only the first step
        const up = r.level > before && r.level >= 2;
        lvLine.textContent = (up ? "Level up: " : "Level: ") + MASTERY_LEVELS[r.level].label + (up ? "!" : "");
        if (up) {
          ME.sound.win();
          ME.solved(done);
        }
      } catch (e) {
        lvLine.textContent = e.message;
      }
      drawPanel();
    }
    ask();
  }

  async function refresh() {
    try {
      periods = (await api("GET", "/api/mastery?pack=" + encodeURIComponent(packKey))).periods || {};
      note = "";
    } catch (e) {
      note = e.message;
    }
    if (!board.querySelector(".lw-opts") && !board.querySelector(".lw-done")) overview();
    else drawPanel();
  }
  overview();
  return { refresh };
}
