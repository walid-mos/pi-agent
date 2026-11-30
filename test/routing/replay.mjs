// Replays Pi's logged group/router turns (JSON lines from check-live.sh on stdin) through the proven route() and
// fails on any turn Magpie sent elsewhere. A turn whose first try failed over is counted, not compared: route()
// says where a turn goes first.
import fs from "node:fs";
import policy from "./policy.mjs";

const MODELS = ["Deepseek", "Glm", "Sol", "Opus", "Fable"];
const INTENTS = ["Lookup", "Investigate", "SmallCode", "BigCode", "Plan"];
const modelByRef = new Map(MODELS.map(($) => [policy.ref_of({ $ }), { $ }]));
const intentByText = new Map(INTENTS.map(($) => [policy.text_of({ $ }), { $ }]));

const lines = fs.readFileSync(0, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const { since } = lines.pop();

const intentOf = (text, rec) => {
  const intent = intentByText.get(text);
  if (!intent) throw new Error(`replay.mjs: the classifier named an intent the policy does not have, at ${rec.time}: ${text}`);
  return intent;
};
const saidOf = (rec) => {
  const c = rec.classified;
  if (c?.intent) return { $: "Sure", intent: intentOf(c.intent, rec) };
  if (c?.said && c.said !== "none of these") return { $: "Unsure", intent: intentOf(c.said, rec) };
  return { $: "NoIntent" };
};

const turnModel = new Map(); // `${session} ${turn}` -> model of the turn's first request
const lastModel = new Map(); // session -> model of its latest turn
const count = { turns: 0, matched: 0, failover: 0, unknownHistory: 0, inside: 0 };
const wrong = [];
for (const rec of lines) {
  const key = `${rec.session} ${rec.turn}`;
  if (turnModel.has(key)) {
    count.inside++;
    if (rec.tries === 1 && rec.model !== turnModel.get(key)) wrong.push(`${rec.time} inside turn ${rec.turn}: ${rec.model}, the turn began on ${turnModel.get(key)}`);
    continue;
  }
  turnModel.set(key, rec.model);
  const previous = lastModel.get(rec.session);
  lastModel.set(rec.session, rec.model);
  count.turns++;
  if (rec.tries > 1) { count.failover++; continue; }
  if (rec.turn !== 1 && previous === undefined) { count.unknownHistory++; continue; }
  const previousModel = previous === undefined ? undefined : modelByRef.get(previous);
  if (previous !== undefined && !previousModel) { count.unknownHistory++; continue; }
  const session = previousModel ? { $: "On", model: previousModel } : { $: "Fresh" };
  const want = policy.ref_of(policy.route(policy.router(), { $: "Start", said: saidOf(rec), session }));
  if (want === rec.model) count.matched++;
  else wrong.push(`${rec.time} turn ${rec.turn} (${JSON.stringify(saidOf(rec))}): Magpie sent ${rec.model}, route() says ${want}`);
}

console.log(`Pi turns on group/router since ${since} UTC: ${count.turns}, as route() says: ${count.matched}, ` +
  `failed over: ${count.failover}, history before the window: ${count.unknownHistory}; ` +
  `requests inside a turn: ${count.inside}`);
if (wrong.length) {
  console.error(`${wrong.length} differ from route():\n${wrong.join("\n")}`);
  process.exit(1);
}
