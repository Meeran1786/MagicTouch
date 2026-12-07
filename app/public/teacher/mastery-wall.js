// MagicTeacher on the wall: the Class mastery tab of the lesson screen (teacher/wall.html).
// The class answers the period plan's multiple-choice questions together on the wall, or a Learning
// Path practice set of any chapter (practice-wall.js: questions from the question bank, with hints);
// the result goes to POST /api/mastery and the class's level for every period of the subject is
// drawn from GET /api/mastery with the rules in shared/curriculum-schema.js (masteryLevel). The
// chapter map doubles as the Learning Path: tap a chapter to pick it for practice. Nothing per child.
// Gold Standard (CLAUDE.md §7): ME.split, .st-opt answers, ME.sound good/bad/win, ME.solved, ME.roll.
import { ME } from "/shared/motion-engine.js";
import { MASTERY_LEVELS, masteryLevel, masterySummary } from "/shared/curriculum-schema.js";
import { chapterPool, practiceSet, practiceResult, PRACTICE_SIZE } from "/shared/practice.js";
import { runPractice } from "./practice-wall.js";
import { loadBankWithOwn } from "/shared/own-questions.js";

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

  // Learning Path practice: the chapter picked on the map (this lesson's chapter at first)
  let pick = ref.chapter - 1;
  let bank; // the pack's question bank, loaded on first use; null when there is none
  const lastSet = {}; // chapter index → the keys of its last set, so the next set brings new questions
  const prac = el("div", "st-card lw-now lp-card");
  const pracCh = el("p", "lp-ch");
  const pracLv = el("div", "lw-badge");
  const pracGo = el("button", "st-btn lw-start", "Start practice");
  pracGo.type = "button";
  pracGo.addEventListener("click", () => {
    ME.sound.tap();
    practise();
  });
  // a student's turn (MagicTutor): one child practises at the wall; the result goes to their own record
  const turnGo = el("button", "st-btn lp-quiet lw-start", "Student turn");
  turnGo.type = "button";
  turnGo.hidden = true;
  turnGo.addEventListener("click", () => {
    ME.sound.tap();
    pickStudent();
  });
  let students = [];
  let houses = []; // this week's house points of the class (phase 7)
  // the two buttons share one row, so the card fits a 768-px-high wall
  const pracActs = el("div", "lp-acts");
  pracActs.append(pracGo, turnGo);
  prac.append(el("div", "st-info-tag", "Practice a chapter"), pracCh, pracLv, pracActs);
  s.panel.append(now, prac, key);

  const levelOf = (k) => masteryLevel(periods[k] || []);
  // a chapter's level: its weakest period (practice counts for period 1)
  const chapterLevel = (ci) => {
    const c = pack.chapters[ci];
    const n = Math.max(1, c.topics.length);
    let lv = 4;
    for (let t = 1; t <= n; t++) lv = Math.min(lv, levelOf(`${ci + 1}.${t}`));
    return lv;
  };

  function drawPanel() {
    const plv = chapterLevel(pick);
    pracCh.textContent = `${pick + 1}. ${pack.chapters[pick].title}`;
    pracLv.className = "lw-badge lp-badge lw-l" + plv;
    pracLv.textContent = MASTERY_LEVELS[plv].label;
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
    const list = el(
      "ol",
      "lw-m-list lp-map" + (pack.chapters.length > 16 ? " lp-three" : pack.chapters.length > 8 ? " lp-two" : ""),
    );
    pack.chapters.forEach((c, ci) => {
      // tap a chapter to pick it for practice
      const li = el("li", c.topics.length ? "" : "lw-m-wait");
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      li.setAttribute("aria-pressed", String(ci === pick));
      if (ci + 1 === ref.chapter) li.classList.add("here");
      if (ci === pick) li.classList.add("lp-pick");
      li.addEventListener("click", () => {
        if (pick === ci) return;
        ME.sound.tap();
        pick = ci;
        list.querySelectorAll("li").forEach((x, k) => {
          x.classList.toggle("lp-pick", k === ci);
          x.setAttribute("aria-pressed", String(k === ci));
        });
        drawPanel();
        ME.pop(prac);
      });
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
    start.hidden = pracGo.hidden = true;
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
        start.hidden = pracGo.hidden = false;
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

  // ── a Learning Path practice set for the picked chapter ──
  // ── student turn: whose turn? (the class list of this wall's sections, parents agreed) ──
  async function loadStudents() {
    try {
      const r = await api("GET", "/api/wall/students?pack=" + encodeURIComponent(packKey));
      students = r.students || [];
      houses = r.houses || [];
    } catch {
      students = [];
      houses = [];
    }
    turnGo.hidden = !students.length || pracGo.hidden;
  }
  function pickStudent() {
    const c = pack.chapters[pick];
    board.replaceChildren();
    s.goal.textContent = "Student turn: " + c.title;
    start.hidden = pracGo.hidden = turnGo.hidden = true;
    const head = el("div", "lw-head");
    head.append(el("span", "lw-count", `Whose turn? · ${c.title}`));
    const grid = el("div", "lp-names");
    const hb = el("div", "lp-houses");
    const lead = Math.max(0, ...houses.map((h) => h.points));
    houses.forEach((h) => {
      const x = el("span", "lp-house" + (lead && h.points === lead ? " top" : ""));
      x.append(el("b", "", `${h.mascot} ${h.name}`), el("span", "", ` ${h.points}`));
      hb.append(x);
    });
    students.forEach((st) => {
      const lv = st.levels[c.id] || 0;
      const b = el("button", "st-btn lp-quiet lp-name");
      b.type = "button";
      b.append(el("span", "lp-name-n", st.name), el("span", "lw-badge lp-mini lw-l" + lv, MASTERY_LEVELS[lv].label));
      b.addEventListener("click", () => {
        ME.sound.tap();
        practise(st);
      });
      grid.append(b);
    });
    const back = el("button", "st-btn lp-quiet", "Back to the chapters");
    back.type = "button";
    back.addEventListener("click", () => {
      ME.sound.tap();
      start.hidden = pracGo.hidden = false;
      turnGo.hidden = !students.length;
      s.goal.textContent = "Class quiz: " + topic.title;
      overview();
    });
    const row = el("div", "lp-row");
    row.append(back);
    board.append(head, ...(houses.length ? [hb] : []), grid, row);
  }

  async function practise(student = null) {
    if (bank === undefined) {
      bank = await loadBankWithOwn(pack, `${ref.board}.${ref.pack}`, localStorage.getItem(TOKEN_KEY));
    }
    const ci = pick;
    const c = pack.chapters[ci];
    const pool = chapterPool(pack, bank, c.id);
    if (pool.length < 3) {
      note = `${c.title} has no practice questions yet.`;
      overview();
      return;
    }
    const set = practiceSet(pool, {
      size: Math.min(PRACTICE_SIZE, pool.length),
      seed: Date.now() % 1000000007,
      avoid: lastSet[ci] || [],
      board: pack.board,
    });
    lastSet[ci] = set.map((q) => q.key);
    start.hidden = pracGo.hidden = turnGo.hidden = true;
    s.goal.textContent = (student ? student.name + ": " : "Practice: ") + c.title;
    const back = () => {
      start.hidden = pracGo.hidden = false;
      turnGo.hidden = !students.length;
      s.goal.textContent = "Class quiz: " + topic.title;
      overview();
    };
    const began = Date.now();
    runPractice(board, {
      set,
      title: student ? `${c.title} · ${student.name}` : c.title,
      exit: back,
      finish: (answers) =>
        student ? studentDone(student, ci, set, answers, back, began) : practiceDone(ci, set, answers, back),
    });
  }

  async function studentDone(student, ci, set, answers, back, began) {
    const c = pack.chapters[ci];
    const result = practiceResult(set, answers);
    const hints = answers.reduce((n, a) => n + ((a && a.hints) || 0), 0);
    board.replaceChildren();
    const done = el("div", "lw-done");
    done.append(
      el("p", "lw-done-k", `${student.name} · ${c.title}`),
      el("p", "lw-done-n", `${result.score} of ${result.total} right`),
      el("p", "lw-last", hints ? `Hints used: ${hints}.` : "No hints used."),
    );
    const lvLine = el("p", "lw-done-l");
    const next = el("button", "st-btn lp-quiet", "Next student");
    next.type = "button";
    next.addEventListener("click", () => {
      ME.sound.tap();
      pickStudent();
    });
    const map = el("button", "st-btn", "Back to the chapters");
    map.type = "button";
    map.addEventListener("click", () => {
      ME.sound.tap();
      back();
    });
    const row = el("div", "lp-row");
    row.append(next, map);
    done.append(lvLine, row);
    board.append(done);
    try {
      const r = await api("POST", "/api/wall/student-practice", {
        student: student.id,
        pack: packKey,
        chapter: c.id,
        ...result,
        hints,
        seconds: Math.min(3600, Math.round((Date.now() - began) / 1000)),
      });
      student.levels[c.id] = r.level;
      if (r.house && r.points) {
        const h = houses.find((x) => x.house === r.house.index);
        if (h) h.points += r.points;
        done.insertBefore(el("p", "lw-last", `+${r.points} points for ${r.house.mascot} ${r.house.name}`), lvLine);
      }
      const up = r.level > r.before && r.level >= 2;
      lvLine.textContent =
        (up ? `Level up for ${student.name.split(" ")[0]}: ` : `${student.name.split(" ")[0]}'s level: `) +
        MASTERY_LEVELS[r.level].label +
        (up ? "!" : "");
      if (up) {
        ME.sound.win();
        ME.solved(done);
      }
    } catch (e) {
      lvLine.textContent = e.message;
    }
  }

  async function practiceDone(ci, set, answers, back) {
    const before = chapterLevel(ci);
    const result = practiceResult(set, answers);
    const used = answers.filter((a) => a && a.hints).length;
    board.replaceChildren();
    const done = el("div", "lw-done");
    done.append(
      el("p", "lw-done-k", "Practice result · " + pack.chapters[ci].title),
      el("p", "lw-done-n", `${result.score} of ${result.total} right`),
      el("p", "lw-last", used ? `Hints used on ${used} ${used === 1 ? "question" : "questions"}.` : "No hints used."),
    );
    const lvLine = el("p", "lw-done-l");
    const again = el("button", "st-btn lp-quiet", "Practise again");
    again.type = "button";
    again.addEventListener("click", () => {
      ME.sound.tap();
      practise();
    });
    const map = el("button", "st-btn", "Back to the chapters");
    map.type = "button";
    map.addEventListener("click", () => {
      ME.sound.tap();
      back();
    });
    const row = el("div", "lp-row");
    row.append(again, map);
    done.append(lvLine, row);
    board.append(done);
    try {
      const r = await api("POST", "/api/mastery", { lesson: `${packKey}.${ci + 1}.1`, ...result });
      periods[`${ci + 1}.1`] = r.quizzes;
      note = "";
      const after = chapterLevel(ci);
      const up = after > before && after >= 2;
      lvLine.textContent = (up ? "Level up: " : "Chapter level: ") + MASTERY_LEVELS[after].label + (up ? "!" : "");
      if (up) {
        ME.sound.win();
        ME.solved(done);
      }
    } catch (e) {
      lvLine.textContent = e.message;
    }
    drawPanel();
  }

  async function refresh() {
    loadStudents();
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
