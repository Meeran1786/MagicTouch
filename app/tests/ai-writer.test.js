import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../server/api.js";
import { createFileStore } from "../server/store-file.js";
import {
  createAiWriter,
  aiRequestProblems,
  aiPrompt,
  aiSchema,
  aiToQuestions,
  chapterContext,
  licenceHasAi,
} from "../server/ai-writer.js";

const PACK = "cbse.class-10-science";
const CH = "chemical-reactions-and-equations";
const good = {
  q: "Rahul heats copper powder in a china dish and it turns black. What substance is formed?",
  options: ["Copper oxide", "Copper sulphate", "Copper carbonate", "Copper chloride"],
  answer: 0,
  level: "easy",
  objective: "understand",
};

// A stand-in for the Anthropic SDK client: records each request and answers with the given JSON.
function fakeClient(answer, extra = {}) {
  const calls = [];
  const reply = async (params) => {
    calls.push(params);
    return {
      model: params.model,
      stop_reason: "end_turn",
      usage: { input_tokens: 900, output_tokens: 400 },
      content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
      ...extra,
    };
  };
  return { calls, messages: { create: reply }, beta: { messages: { create: reply } } };
}

async function setup({ client, licence = { school: "Test", levels: "all", addons: ["ai-writer"] }, apiKey = "k" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-ai-"));
  const store = createFileStore(path.join(dir, "store.json"));
  const ai = createAiWriter({
    apiKey,
    client,
    usageFile: path.join(dir, "ai-usage.json"),
    perDay: 2,
    log: { error() {} },
  });
  const api = createApi({ store, licence, ai, log: { error() {} } });
  const call = (method, p, body, token) =>
    api.handle({ method, path: p, body, ip: "1.1.1.1", headers: token ? { authorization: "Bearer " + token } : {} });
  const { token } = (await call("POST", "/api/auth/signup", { username: "office", password: "classroom1" })).body;
  return { call, token, dir };
}

test("requests are checked before anything is sent", () => {
  const ok = { pack: PACK, chapter: CH, type: "mcq", count: 5, level: "mix", objective: "apply", focus: "rust" };
  assert.deepEqual(aiRequestProblems(ok), []);
  assert.ok(aiRequestProblems({ ...ok, count: 11 }).length);
  assert.ok(aiRequestProblems({ ...ok, type: "poem" }).length);
  assert.ok(aiRequestProblems({ ...ok, chapter: "../x" }).length);
  assert.ok(aiRequestProblems({ ...ok, objective: "experiment" }).length, "a CBSE pack uses CBSE skills");
  assert.ok(aiRequestProblems({ ...ok, focus: "x".repeat(400) }).length);
});

test("the prompt carries the chapter's syllabus and the questions to avoid, never student data", () => {
  const ctx = chapterContext(PACK, CH, "mcq");
  assert.equal(ctx.title, "Chemical Reactions and Equations");
  assert.ok(ctx.examples.length > 0 && ctx.examples.every((q) => q.type === "mcq"));
  const { system, user } = aiPrompt(ctx, { type: "mcq", count: 3, level: "hard", objective: "apply", focus: "rust" });
  assert.match(system, /ORIGINAL/);
  assert.match(user, /Class 10, Science/);
  assert.match(user, /Balance a chemical equation/);
  assert.match(user, /Every question must be hard/);
  assert.match(user, /"rust"/);
  assert.ok(user.includes(ctx.existing[0]));
  assert.equal(chapterContext(PACK, "no-such-chapter", "mcq"), null);
});

test("the answer schema follows the question type and the board's skills", () => {
  const mcq = aiSchema("mcq", "cbse").properties.questions.items;
  assert.deepEqual(mcq.required.sort(), ["answer", "level", "objective", "options", "q"]);
  assert.equal(mcq.additionalProperties, false);
  assert.ok(aiSchema("sa", "bse-tg").properties.questions.items.properties.objective.enum.includes("experiment"));
  assert.ok(aiSchema("case", "cbse").properties.questions.items.properties.parts);
});

test("drafts that break the bank's rules or repeat a question are dropped", () => {
  const parsed = {
    questions: [
      good,
      { ...good }, // a repeat
      { ...good, q: "Another one?", options: ["a", "a", "b", "c"] }, // options not different
      { ...good, q: "What does a chemical equation show?" }, // already in the bank
      { ...good, q: "Which gas turns lime water milky?", objective: "fly" }, // unknown skill
      { ...good, q: "A fine question?", options: ["w", "x", "y", "z"], answer: 2, extra: "dropped field" },
    ],
  };
  const r = aiToQuestions("mcq", "cbse", parsed, ["What does a chemical equation show?"]);
  assert.equal(r.questions.length, 2);
  assert.equal(r.dropped, 4);
  assert.equal(r.questions[1].extra, undefined);
  assert.equal(r.questions[0].topic, "own");
  assert.equal(aiToQuestions("mcq", "cbse", null).questions.length, 0);
});

test("the licence add-on gates the writer; the demo licence has it", () => {
  assert.equal(licenceHasAi({ addons: ["ai-writer"] }), true);
  assert.equal(licenceHasAi({ demo: true }), true);
  assert.equal(licenceHasAi({ school: "X", levels: "all" }), false);
  assert.equal(licenceHasAi(null), false);
});

test("without a key the writer is hidden and refuses to write", async () => {
  const { call, token } = await setup({ client: fakeClient({ questions: [] }), apiKey: "" });
  const s = await call("GET", "/api/ai/status", null, token);
  assert.deepEqual(s.body, { available: false, reason: "no-key" });
  const w = await call("POST", "/api/ai/write-questions", { pack: PACK, chapter: CH, type: "mcq", count: 1 }, token);
  assert.equal(w.status, 403);
  assert.equal((await call("GET", "/api/ai/status")).status, 401);
});

test("without the add-on in the licence the writer is hidden", async () => {
  const { call, token } = await setup({
    client: fakeClient({ questions: [] }),
    licence: { school: "X", levels: "all" },
  });
  assert.equal((await call("GET", "/api/ai/status", null, token)).body.reason, "not-in-licence");
});

test("a teacher gets checked drafts, the model gets structured output, and the day's limit holds", async () => {
  const client = fakeClient({ questions: [good] });
  const { call, token, dir } = await setup({ client });
  const s = await call("GET", "/api/ai/status", null, token);
  assert.equal(s.body.available, true);
  assert.equal(s.body.left, 2);
  const req = { pack: PACK, chapter: CH, type: "mcq", count: 3, level: "easy", objective: "mix" };
  const w = await call("POST", "/api/ai/write-questions", req, token);
  assert.equal(w.status, 200);
  assert.equal(w.body.questions.length, 1);
  assert.equal(w.body.questions[0].q, good.q);
  const sent = client.calls[0];
  assert.equal(sent.model, "claude-opus-5-5");
  assert.equal(sent.output_config.format.type, "json_schema");
  assert.equal(sent.fallbacks, "default");
  assert.equal(sent.thinking, undefined);
  assert.ok(fs.existsSync(path.join(dir, "ai-usage.json")));
  assert.equal((await call("GET", "/api/ai/status", null, token)).body.month.requests, 1, "the office sees the month");
  assert.equal((await call("POST", "/api/ai/write-questions", req, token)).status, 200);
  const third = await call("POST", "/api/ai/write-questions", req, token);
  assert.equal(third.status, 429);
  assert.equal(client.calls.length, 2, "nothing is sent once the day's drafts are used up");
  // a kept draft saves as an own question
  const keep = await call(
    "POST",
    "/api/my-questions",
    { pack: PACK, chapter: CH, question: w.body.questions[0] },
    token,
  );
  assert.equal(keep.status, 200);
});

test("refusals, unreadable answers and failures come back as plain messages", async () => {
  const req = { pack: PACK, chapter: CH, type: "mcq", count: 1 };
  let t = await setup({ client: fakeClient("", { stop_reason: "refusal" }) });
  assert.equal((await t.call("POST", "/api/ai/write-questions", req, t.token)).status, 422);
  t = await setup({ client: fakeClient("not json") });
  assert.equal((await t.call("POST", "/api/ai/write-questions", req, t.token)).status, 502);
  const broken = {
    messages: {
      create: async () => {
        throw new Error("offline");
      },
    },
  };
  broken.beta = { messages: broken.messages };
  t = await setup({ client: broken });
  const out = await t.call("POST", "/api/ai/write-questions", req, t.token);
  assert.equal(out.status, 502);
  assert.match(out.body.error, /could not answer/);
});

test("an online school on the cloud gets the AI writer when the owner ticks it", async () => {
  const { createCloud } = await import("../server/cloud.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-ai-cloud-"));
  const cloud = createCloud({ dir, domain: "magictouch.maqsusi.education", log: {} });
  const call = (method, p, body, token) =>
    cloud.handle({
      method,
      path: p,
      body: body || {},
      headers: token ? { authorization: "Bearer " + token } : {},
      ip: "7.7.7.7",
    });
  cloud.setOwner("meeran", "a-long-owner-pass");
  const T = (await call("POST", "/api/owner/login", { username: "meeran", password: "a-long-owner-pass" })).body.token;
  const { id } = (await call("POST", "/api/owner/schools", { name: "Maqsusi Kids", slug: "mk", hosting: "online" }, T))
    .body;
  assert.ok(id);
  assert.equal(licenceHasAi(cloud.hosted(id).licence()), false, "off until the owner ticks it");
  const r = await call("POST", "/api/owner/school", { id, ai: true }, T);
  assert.equal(r.status, 200);
  assert.equal(r.body.school.ai, true);
  assert.equal(licenceHasAi(cloud.hosted(id).licence()), true);
  assert.match(cloud.hosted(id).aiUsageFile, /hosted.+ai-usage\.json$/);
  await call("POST", "/api/owner/school", { id, ai: false }, T);
  assert.equal(licenceHasAi(cloud.hosted(id).licence()), false);
});
