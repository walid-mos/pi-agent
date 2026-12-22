// Check Magpie's rule, first candidate and actual attempts separately. The gateway records account affinity and
// the candidates it could plan for each request. The Bend policy supplies the rules and configured model order.
import fs from "node:fs";
import policy from "./policy.mjs";

const list = (value) => value.$ === "Nil" ? [] : [value.head, ...list(value.tail)];
const router = policy.router();
const rules = list(router.rules);
const members = new Map([router.first, ...list(router.rest)].map((target) => [
  policy.group_id_of(target), list(policy.members_of_target(target)).map((model) => policy.ref_of(model)),
]));
const intentByText = new Map(rules.filter(({ cond }) => cond.intent).map(({ cond: { intent } }) => [
  policy.text_of(intent), intent,
]));
const HIGH_EFFORTS = new Set(["high", "xhigh", "max"]);
const modelCaps = new Map(list(policy.capped_models()).map((model) => [
  policy.ref_of(model), Number(policy.model_context_cap(model)),
]));
const MAX_40K = Number(policy.token_limit_value({ $: "Max40k" }));
const MAX_60K = Number(policy.token_limit_value({ $: "Max60k" }));
const MAX_100K = Number(policy.token_limit_value({ $: "Max100k" }));
const INCO_CAP = Number(policy.model_context_cap({ $: "Glm" }));

const lines = fs.readFileSync(0, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const { since } = lines.pop() ?? {};
if (!since || lines.length === 0) throw new Error("replay.mjs: no Pi routing records in the verification window");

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

const count = { starts: 0, continuations: 0, checkedPriority: 0, absentGroup: 0, noAttempts: 0, affinity: 0, retries: 0 };
const skipped = new Map();
const wrong = [];
for (const rec of lines) {
  const { order, attempts, keptProvider } = rec;
  const first = order[0];
  const mismatch = (message) => wrong.push(`${rec.time} turn ${rec.turn}: ${message}`);

  // Turn numbers can repeat within a session. Only the gateway's continuation markers identify a held turn.
  if (rec.inside) count.continuations++;
  else {
    count.starts++;
    const found = policy.find(router.rules, turnOf(rec));
    const group = found.$ === "Found" ? policy.group_id_of(found.outcome.target) : null;
    const wantRule = group && `group/${group}`;
    if (rec.use !== wantRule) mismatch(`logged rule ${rec.use ?? "none"}, policy expects ${wantRule ?? "none"}`);

    const priority = group ?? (rec.affinity === "first" ? policy.group_id_of(router.first) : null);
    if (priority) {
      const candidates = new Set(order.filter(({ via }) => via.includes(priority)).map(({ ref }) => ref));
      const wantFirst = members.get(priority).find((ref) => candidates.has(ref));
      if (wantFirst) {
        count.checkedPriority++;
        if (first.ref !== wantFirst || !first.via.includes(priority)) {
          mismatch(`plan starts with ${first.ref} via ${first.via.join("/")}, policy expects ${wantFirst} via ${priority}`);
        }
      } else count.absentGroup++;
    }
  }

  for (const { ref, via } of order) {
    if (!via.length || via.some((group) => !members.get(group)?.includes(ref))) {
      mismatch(`plan contains ${ref} via ${via.join("/") || "no group"}, outside policy membership`);
    }
  }
  if (keptProvider && first) {
    count.affinity++;
    if (!first.ref.startsWith(`${keptProvider}/`)) mismatch(`plan does not start with the retained provider ${keptProvider}`);
  }
  for (const attempt of attempts) {
    if (!order.some(({ ref }) => ref === attempt)) mismatch(`attempted ${attempt} outside the logged plan`);
    const cap = modelCaps.get(attempt);
    if (cap && rec.tokens > cap) mismatch(`attempted ${attempt} at ${rec.tokens} tokens above its ${cap} cap`);
  }
  if (attempts.length === 0) count.noAttempts++;
  else if (first && first.ref !== attempts[0]) skipped.set(first.ref, (skipped.get(first.ref) ?? 0) + 1);
  if (attempts.length > 1) count.retries++;
}

if (count.starts === 0) wrong.push("No turn starts in the verification window. Rule selection could not be checked.");
console.log(`Pi on group/router since ${since} UTC: ${count.starts} turn starts, ${count.continuations} continuations`);
console.log(`Candidate priority checked: ${count.checkedPriority}; selected group absent from plan: ${count.absentGroup}; retained provider checked: ${count.affinity}`);
console.log(`Requests with multiple attempts: ${count.retries}; without any attempt: ${count.noAttempts}`);
if (skipped.size) {
  const detail = [...skipped].map(([model, total]) => `${model} (${total})`).join(", ");
  console.log(`First planned model skipped before any logged attempt, reason unavailable: ${detail}`);
}
if (wrong.length) {
  console.error(`${wrong.length} routing discrepancies:\n${wrong.join("\n")}`);
  process.exit(1);
}
console.log("Logged rules, checked priorities, affinity and plan membership match");
