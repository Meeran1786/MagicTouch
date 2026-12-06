// MagicTeacher: a teacher's own edits to a period plan (pure functions, also used by the server
// and the tests). A teacher changes the words of a plan (outcomes, each phase's title, steps and
// questions, the recap) and adds notes of their own. The edit is kept per wall login beside the
// MagicTouch plan, which never changes, so "Go back to the MagicTouch plan" always works.
// Edit: { outcomes: [..], phases: [{ title, steps: [..], ask: [..] }], recap, notes }

export const EDIT_LIMITS = { line: 400, items: 15, phases: 5, recap: 800, notes: 2000 };

/** The editable words of a plan, as an edit (the starting point of the editor). */
export function editOf(plan, edit) {
  const base = {
    outcomes: plan.outcomes.slice(),
    phases: plan.phases.map((p) => ({ title: p.title, steps: p.steps.slice(), ask: (p.ask || []).slice() })),
    recap: plan.recap || "",
    notes: "",
  };
  return edit ? applyEditFields(base, edit) : base;
}
function applyEditFields(base, edit) {
  return {
    outcomes: edit.outcomes && edit.outcomes.length ? edit.outcomes.slice() : base.outcomes,
    phases: base.phases.map((p, i) => {
      const e = (edit.phases || [])[i] || {};
      return {
        title: e.title || p.title,
        steps: e.steps && e.steps.length ? e.steps.slice() : p.steps,
        ask: Array.isArray(e.ask) ? e.ask.slice() : p.ask,
      };
    }),
    recap: edit.recap || base.recap,
    notes: edit.notes || "",
  };
}

/** The plan with the teacher's edit applied (a new object; the MagicTouch plan is left as it is). */
export function applyPlanEdit(plan, edit) {
  if (!edit) return plan;
  const e = editOf(plan, edit);
  return {
    ...plan,
    outcomes: e.outcomes,
    recap: e.recap,
    notes: e.notes,
    edited: true,
    phases: plan.phases.map((p, i) => {
      const out = { ...p, title: e.phases[i].title, steps: e.phases[i].steps };
      if (e.phases[i].ask.length) out.ask = e.phases[i].ask;
      else delete out.ask;
      return out;
    }),
  };
}

/** Cleans a list typed in a box: one item per line, blank lines dropped, spaces trimmed. */
export function linesOf(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Problems with an edit sent to the server (empty = fine). */
export function planEditProblems(edit) {
  const L = EDIT_LIMITS;
  if (!edit || typeof edit !== "object" || Array.isArray(edit)) return ["edit is missing"];
  const out = [];
  const str = (v, max) => typeof v === "string" && v.length <= max;
  const strs = (v, min) =>
    Array.isArray(v) && v.length >= min && v.length <= L.items && v.every((s) => str(s, L.line) && s.trim());
  if (edit.outcomes !== undefined && !strs(edit.outcomes, 1)) out.push("outcomes must be 1 to 15 lines");
  if (!Array.isArray(edit.phases) || edit.phases.length > L.phases) out.push("phases must be a list of up to 5");
  else
    edit.phases.forEach((p, i) => {
      if (!p || typeof p !== "object") return out.push(`phase ${i + 1} is missing`);
      if (p.title !== undefined && !(str(p.title, 120) && p.title.trim())) out.push(`phase ${i + 1} title`);
      if (p.steps !== undefined && !strs(p.steps, 1)) out.push(`phase ${i + 1} steps must be 1 to 15 lines`);
      if (p.ask !== undefined && !strs(p.ask, 0)) out.push(`phase ${i + 1} questions must be up to 15 lines`);
    });
  if (edit.recap !== undefined && !str(edit.recap, L.recap)) out.push("recap is too long");
  if (edit.notes !== undefined && !str(edit.notes, L.notes)) out.push("notes are too long");
  const extra = Object.keys(edit).filter((k) => !["outcomes", "phases", "recap", "notes"].includes(k));
  if (extra.length) out.push("unknown fields: " + extra.join(", "));
  return out;
}
