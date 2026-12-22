// Replays Pi's logged group/router turns (JSON lines from check-live.sh on stdin) through the proven served_model()
// and fails on any turn Magpie sent elsewhere. A turn whose first try failed over, or whose model Magpie set aside
// because its account was at its quota cap, is counted, not compared, and so are the later requests of that turn:
// served_model() says where a turn goes first after applying rules and per-model context caps. Requests inside a
// turn that began before the window are counted, not compared, since the turn's target is unknown.
import fs from "node:fs";
import policy from "./policy.mjs";

const TARGETS = ["Write", "ThreeD", "FrontendBuild", "Build", "Think", "Review", "Search", "QuickBuild", "Quick", "Mini"];
const INTENTS = ["Plan", "Gen3D", "Frontend", "BigCode", "CodeReview", "Investigate", "SmallCode", "Lookup"];
const HIGH_EFFORTS = new Set(["high", "xhigh", "max"]);
const targetByGroup = new Map(TARGETS.map(($) => [`group/${policy.group_id_of({ $ })}`, { $ }]));
const targetByPrimaryRef = new Map();
for (const $ of TARGETS) {
  const ref = policy.ref_of(policy.primary_of({ $ }));
  if (!targetByPrimaryRef.has(ref)) targetByPrimaryRef.set(ref, { $ });
}
const intentByText = new Map(INTENTS.map(($) => [policy.text_of({ $ }), { $ }]));
const MAX_40K = Number(policy.token_limit_value({ $: "Max40k" }));
const MAX_60K = Number(policy.token_limit_value({ $: "Max60k" }));
const MAX_100K = Number(policy.token_limit_value({ $: "Max100k" }));
const INCO_CAP = Number(policy.model_context_cap({ $: "Glm" }));

const lines = fs.readFileSync(0, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const { since } = lines.pop();

const sizeOf = (tokens) => {
  const n = tokens ?? 0;
  if (n < MAX_40K) return { $: "Under40k" };
  if (n < MAX_60K) return { $: "Between40kAnd60k" };
  if (n < MAX_100K) return { $: "Between60kAnd100k" };
  if (n <= INCO_CAP) return { $: "Between100kAnd168k" };
  return { $: "Over168k" };
};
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
  // Every rule also logs the negative condition `last doesn't contain "[Checkpoint request"`; only a positive one
  // marks a checkpoint.
  const prefix = policy.checkpoint_prefix();
  if (when.some((w) => w.includes(prefix) && !w.startsWith("last doesn't contain"))) return { $: "Checkpoint" };
  if (rec.compact) return { $: "Compact" };
  const size = sizeOf(rec.tokens);
  const said = saidOf(rec);
  const highEffort = HIGH_EFFORTS.has(rec.effort);
  // Routing logs do not store raw user messages; if Investigate was not offered despite tokens < 100k and non-high
  // effort, <hc was present.
  const offered = rec.classified?.intents || [];
  const searchOffered = offered.includes(policy.text_of({ $: "Investigate" }));
  const under100k = (rec.tokens ?? 0) < MAX_100K;
  const hasHc = under100k && !highEffort && offered.length > 0 && !searchOffered;
  return {
    $: "User",
    said,
    size,
    // Bend compiles Bool to a JS boolean: an object here would always be truthy.
    has_hc: hasHc,
    high_effort: highEffort,
  };
};

const turnTarget = new Map(); // `${session} ${turn}` -> target of the turn's first request
const lastTarget = new Map(); // session -> target of its latest turn
const failedOver = new Set(); // keys of turns that failed over or skipped a capped model
const count = { turns: 0, matched: 0, failover: 0, unknownHistory: 0, inside: 0 };
const wrong = [];
for (const rec of lines) {
  const key = `${rec.session} ${rec.turn}`;
  if (rec.inside && !turnTarget.has(key)) { count.inside++; continue; }
  if (turnTarget.has(key)) {
    count.inside++;
    if (rec.tries === 1 && !failedOver.has(key)) {
      const wantInside = policy.ref_of(policy.served_model(policy.router(), {
        $: "Inside",
        target: turnTarget.get(key),
        size: sizeOf(rec.tokens),
      }));
      if (rec.model !== wantInside && !rec.capped.includes(wantInside)) {
        wrong.push(`${rec.time} inside turn ${rec.turn}: Magpie sent ${rec.model}, served_model() says ${wantInside}`);
      }
    }
    continue;
  }
  const previous = lastTarget.get(rec.session);
  const actualTarget = targetByGroup.get(rec.use) || targetByPrimaryRef.get(rec.model);
  if (actualTarget) {
    turnTarget.set(key, actualTarget);
    if (!rec.compact) lastTarget.set(rec.session, actualTarget);
  }
  count.turns++;
  if (rec.tries > 1) { count.failover++; failedOver.add(key); continue; }
  if (rec.turn !== 1 && previous === undefined) { count.unknownHistory++; continue; }
  const session = previous ? { $: "On", target: previous } : { $: "Fresh" };
  const turn = turnOf(rec);
  const req = { $: "Start", turn, session };
  const outcome = policy.route(policy.router(), req);
  if (!turnTarget.has(key)) turnTarget.set(key, outcome.target);
  const want = policy.ref_of(policy.served_model(policy.router(), req));
  if (want === rec.model) count.matched++;
  else if (rec.capped.includes(want)) { count.failover++; failedOver.add(key); }
  else wrong.push(`${rec.time} turn ${rec.turn} (${JSON.stringify(turn)}): Magpie sent ${rec.model}, served_model() says ${want}`);
}

console.log(`Pi turns on group/router since ${since} UTC: ${count.turns}, as served_model() says: ${count.matched}, ` +
  `failed over: ${count.failover}, history before the window: ${count.unknownHistory}; ` +
  `requests inside a turn: ${count.inside}`);
if (wrong.length) {
  console.error(`${wrong.length} differ from served_model():\n${wrong.join("\n")}`);
  process.exit(1);
}
