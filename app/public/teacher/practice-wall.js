// MagicTeacher on the wall: a Learning Path practice set (Class mastery tab, teacher/wall.html).
// The class works through 5 to 7 questions of one chapter, drawn from the question bank and the
// period plans' homework (shared/practice.js). Like a Khan Academy practice set: pick an answer, then
// Check; Hint shows the topic, then takes away two wrong choices; Skip moves on. Say-it questions
// (fill in the blank) are said aloud by the class, then the teacher shows the answer and taps
// whether the class got it. The result is sent to POST /api/mastery by the caller.
// Gold Standard (CLAUDE.md §7): .st-opt answers, .st-btn, ME.sound, ME.pop, ME.nudge.
import { ME } from "/shared/motion-engine.js";

const LETTERS = ["A", "B", "C", "D"];
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = (cls, text, onClick) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", () => {
    ME.sound.tap();
    onClick(b);
  });
  return b;
};

/**
 * Runs one practice set inside board. set: from practiceSet(). title: the chapter's name.
 * finish(answers) is called with [{ right, hints, skipped }] when the last question is done.
 */
export function runPractice(board, { set, title, finish, exit }) {
  const answers = [];
  let i = 0;

  function ask() {
    const q = set[i];
    let hints = 0;
    let chosen = -1;
    board.replaceChildren();

    const head = el("div", "lw-head");
    const dots = el("div", "lp-dots");
    set.forEach((_, k) => {
      const d = el("span", "lp-dot");
      const a = answers[k];
      if (a) d.classList.add(a.right ? "right" : "wrong");
      if (k === i) d.classList.add("here");
      dots.append(d);
    });
    head.append(
      el("span", "st-info-tag lw-tag lw-q-" + q.level, q.level),
      el("span", "lw-count", `Practice · ${title}`),
      dots,
    );

    const text = el("p", "lw-q", q.q);
    const hintBox = el("div", "lp-hint");
    hintBox.hidden = true;
    const why = el("p", "lw-why");
    why.hidden = true;
    const nav = el("div", "lw-nav lp-nav");
    const left = el("div", "lp-left");
    const right = el("div", "lp-right");
    nav.append(left, right);

    const next = button("st-btn lw-next", i + 1 < set.length ? "Next question →" : "See the result →", () => {
      i++;
      if (i < set.length) ask();
      else finish(answers);
    });
    const done = (a) => {
      answers[i] = { ...a, hints };
      left.replaceChildren(button("st-btn lp-quiet", "End practice", exit));
      right.replaceChildren(next);
    };
    const skip = button("st-btn lp-quiet", "Skip", () => {
      ME.sound.bad();
      if (q.kind === "choice")
        opts.querySelectorAll(".st-opt").forEach((x, k) => {
          x.disabled = true;
          if (k === q.answer) x.classList.add("right");
        });
      else showSay();
      done({ right: false, skipped: true });
    });
    const hint = button("st-btn lp-quiet lp-hint-btn", "Hint", () => {
      const h = q.hints[hints];
      if (!h) return;
      hints++;
      hintBox.hidden = false;
      const line = el("p", null, `Hint ${hints}: ` + (typeof h === "string" ? h : "two wrong answers are gone."));
      hintBox.append(line);
      if (typeof h !== "string") {
        h.remove.forEach((k) => {
          const o = opts.children[k];
          o.disabled = true;
          o.classList.add("lp-gone");
          if (chosen === k) chosen = -1;
        });
        check.disabled = chosen < 0;
      }
      ME.pop(line);
      if (hints >= q.hints.length) hint.disabled = true;
      hint.textContent = hints >= q.hints.length ? "No more hints" : "Another hint";
    });

    const opts = el("div", "st-opts lw-opts");
    const check = button("st-btn lw-next", "Check", () => {
      if (chosen < 0) return;
      const ok = chosen === q.answer;
      [...opts.children].forEach((x, k) => {
        x.disabled = true;
        x.classList.remove("lp-chosen");
        if (k === q.answer) x.classList.add("right");
      });
      const b = opts.children[chosen];
      if (ok) {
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
      done({ right: ok });
    });

    let showSay = () => {};
    if (q.kind === "choice") {
      check.disabled = true;
      q.options.forEach((o, j) => {
        const b = el("button", "st-opt");
        b.type = "button";
        b.append(el("span", "st-opt-l", LETTERS[j]), el("span", null, o));
        b.addEventListener("click", () => {
          ME.sound.tap();
          chosen = j;
          [...opts.children].forEach((x) => x.classList.toggle("lp-chosen", x === b));
          check.disabled = false;
        });
        opts.append(b);
      });
      left.append(hint, skip);
      right.append(check);
    } else {
      // say it together, then the teacher shows the answer and says whether the class got it
      const said = el("div", "lp-say");
      said.append(el("p", "lp-say-k", "Say the answer together, then show it."));
      opts.append(said);
      const answer = el("p", "lp-say-a", q.say);
      showSay = () => {
        said.replaceChildren(el("p", "lp-say-k", "Answer"), answer);
        ME.pop(answer);
      };
      const show = button("st-btn lw-next", "Show the answer", () => {
        showSay();
        hint.disabled = true;
        skip.remove();
        const got = button("st-btn lp-got", "Class got it ✓", () => {
          ME.sound.good();
          done({ right: true });
        });
        const not = button("st-btn lp-quiet", "Not yet", () => {
          ME.sound.bad();
          done({ right: false });
        });
        right.replaceChildren(not, got);
      });
      left.append(hint, skip);
      right.append(show);
    }
    board.append(head, text, opts, hintBox, why, nav);
  }
  ask();
}
