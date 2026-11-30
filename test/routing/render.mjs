// Render the proven policy in the format Magpie stores in providers.json.
import policy from "./policy.mjs";

const list = (l) => (l.$ === "Nil" ? [] : [l.head, ...list(l.tail)]);
const pick = (value, table, what) => {
  if (!(value.$ in table)) throw new Error(`render.mjs: no Magpie value for ${what} ${value.$}`);
  return table[value.$];
};

const g = policy.router();
const classifiers = list(policy.classifiers());
const groupId = (model) => pick(model, {
  Deepseek: "quick",
  Glm: "review",
  Sol: "write",
  Opus: "build",
  Fable: "think",
}, "model group");
const primaries = [g.first, ...list(g.rest)];
const group = {
  id: "router",
  name: "router",
  members: primaries.map((model) => `group/${groupId(model)}`),
  routing: "order",
  affinity: pick(g.stays, { KeepSession: "session", EachTurn: "turn" }, "stays"),
  rules: list(g.rules).map((r) => ({ use: `group/${groupId(r.use)}`, intent: policy.text_of(r.intent) })),
  classifier: classifiers[0],
  classifierMore: classifiers.slice(1),
  intentSure: policy.intent_sure() / 100,
  effort: pick(g.effort, { Auto: "auto", AsAgent: "agent" }, "effort"),
};

const miniGroup = () => {
  const m = policy.mini();
  return {
    id: "mini",
    name: "mini",
    members: [m.first, ...list(m.rest)].map(policy.ref_of),
    routing: "order",
  };
};
const modelGroups = primaries.map((primary) => ({
  id: groupId(primary),
  name: groupId(primary),
  members: [primary, ...list(policy.backups(primary))].map(policy.ref_of),
  routing: "order",
}));

process.stdout.write(JSON.stringify([group, ...modelGroups, miniGroup()], null, 1) + "\n");
