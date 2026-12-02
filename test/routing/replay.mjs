// Replays Pi's logged group/router turns (JSON lines from check-live.sh on stdin) through the proven route() and
// fails on any turn Magpie sent elsewhere. A turn whose first try failed over is counted, not compared: route()
// says where a turn goes first.
import fs from "node:fs";
import policy from "./policy.mjs";

const TARGETS = ["Write", "Build", "Think", "Review", "Search", "Quick", "QuickBuild"];
const INTENTS = ["Plan", "BigCode", "CodeReview", "Investigate", "SmallCode", "Lookup"];
const targetByGroup = new Map(TARGETS.map(($) => [`group/${policy.group_id_of({ $ })}`, { $ }]));
const targetByPrimaryRef = new Map(TARGETS.map(($) => [policy.ref_of(policy.primary_of({ $ })), { $ }]));
const intentByText = new Map(INTENTS.map(($) => [policy.text_of({ $ }), { $ }]));
const MAX_QUICK_TOKENS = Number(policy.quick_max_tokens());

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
const turnOf = (rec) => {
  const when = rec.when || [];
  if (when.some((w) => w.includes(policy.checkpoint_prefix()))) return { $: "Checkpoint" };
  if (rec.compact) return { $: "Compact" };
  const under40k = (rec.tokens ?? 0) < MAX_QUICK_TOKENS;
  const said = saidOf(rec);
  // Routing logs do not store raw user messages; if Lookup was not offered despite tokens < 40k, <hc was present.
  const offered = rec.classified?.intents || [];
  const lookupOffered = offered.includes(policy.text_of({ $: "Lookup" }));
  const hasHc = under40k && offered.length > 0 && !lookupOffered;
  return { $: "User", said, under_40k: under40k ? { $: "True" } : { $: "False" }, has_hc: hasHc ? { $: "True" } : { $: "False" } };
};

const turnModel = new Map(); // `${session} ${turn}` -> model of the turn's first request
const lastTarget = new Map(); // session -> target of its latest turn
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
  const previous = lastTarget.get(rec.session);
  const actualTarget = targetByGroup.get(rec.use) || targetByPrimaryRef.get(rec.model);
  if (actualTarget) lastTarget.set(rec.session, actualTarget);
  count.turns++;
  if (rec.tries > 1) { count.failover++; continue; }
  if (rec.turn !== 1 && previous === undefined) { count.unknownHistory++; continue; }
  const session = previous ? { $: "On", target: previous } : { $: "Fresh" };
  const outcome = policy.route(policy.router(), { $: "Start", turn: turnOf(rec), session });
  const want = policy.ref_of(policy.primary_of(outcome.target));
  if (want === rec.model) count.matched++;
  else wrong.push(`${rec.time} turn ${rec.turn} (${JSON.stringify(turnOf(rec))}): Magpie sent ${rec.model}, route() says ${want}`);
}

console.log(`Pi turns on group/router since ${since} UTC: ${count.turns}, as route() says: ${count.matched}, ` +
  `failed over: ${count.failover}, history before the window: ${count.unknownHistory}; ` +
  `requests inside a turn: ${count.inside}`);
if (wrong.length) {
  console.error(`${wrong.length} differ from route():\n${wrong.join("\n")}`);
  process.exit(1);
}
