// Render the proven policy in the format Magpie stores in providers.json.
import policy from "./policy.mjs";

const list = (l) => (l.$ === "Nil" ? [] : [l.head, ...list(l.tail)]);
const pick = (value, table, what) => {
  if (!(value.$ in table)) throw new Error(`render.mjs: no Magpie value for ${what} ${value.$}`);
  return table[value.$];
};

const g = policy.router();
const classifiers = list(policy.classifiers());
const group = {
  id: "router",
  name: "router",
  members: [g.first, ...list(g.rest)].map(policy.ref_of),
  routing: "order",
  affinity: pick(g.stays, { KeepSession: "session", EachTurn: "turn" }, "stays"),
  rules: list(g.rules).map((r) => ({ use: policy.ref_of(r.use), intent: policy.text_of(r.intent) })),
  classifier: classifiers[0],
  classifierMore: classifiers.slice(1),
  intentSure: policy.intent_sure() / 100,
  effort: pick(g.effort, { Auto: "auto", AsAgent: "agent" }, "effort"),
};

process.stdout.write(JSON.stringify(group, null, 1) + "\n");
