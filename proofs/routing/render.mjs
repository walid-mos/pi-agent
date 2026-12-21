// Render the proven policy in the format Magpie stores in providers.json.
import policy from "./policy.mjs";

const list = (l) => (l.$ === "Nil" ? [] : [l.head, ...list(l.tail)]);
const pick = (value, table, what) => {
  if (!(value.$ in table)) throw new Error(`render.mjs: no Magpie value for ${what} ${value.$}`);
  return table[value.$];
};

const renderRule = (rule) => {
  const out = { use: `group/${policy.group_id_of(rule.use)}` };
  const effort = pick(rule.effort, { Inherit: null, PinLow: "low" }, "rule effort");
  if (effort) out.useEffort = effort;
  const notCheckpoint = { field: "last", op: "excludes", value: policy.checkpoint_prefix() };
  switch (rule.cond.$) {
    case "WhenCheckpoint":
      out.where = [{ field: "last", op: "starts", value: policy.checkpoint_prefix() }];
      break;
    case "WhenCompact":
      out.compact = true;
      break;
    case "WhenHighEffort":
      out.where = [
        notCheckpoint,
        { field: "effort", op: "gte", value: "high" },
      ];
      break;
    case "WhenIntent":
      out.intent = policy.text_of(rule.cond.intent);
      out.where = [notCheckpoint];
      break;
    case "WhenGuardedIntent":
      out.intent = policy.text_of(rule.cond.intent);
      out.where = [
        notCheckpoint,
        { field: "tokens", op: "lt", value: policy.token_limit_value(rule.cond.limit) },
        { field: "message", op: "excludes", value: policy.hc_marker() },
      ];
      break;
    default:
      throw new Error(`render.mjs: unknown rule condition ${rule.cond.$}`);
  }
  return out;
};

const r = policy.router();
const classifiers = list(policy.classifiers());
const targets = [r.first, ...list(r.rest)];

const routerGroup = {
  id: "router",
  name: "router",
  members: targets.map((t) => `group/${policy.group_id_of(t)}`),
  routing: "order",
  affinity: pick(r.stays, { KeepSession: "session", EachTurn: "turn" }, "stays"),
  rules: list(r.rules).map(renderRule),
  classifier: classifiers[0],
  classifierMore: classifiers.slice(1),
  intentSure: policy.intent_sure() / 100,
  effort: pick(r.effort, { Auto: "auto", AsAgent: "agent" }, "effort"),
};

const targetGroups = targets.map((t) => {
  const id = policy.group_id_of(t);
  return {
    id,
    name: id,
    members: list(policy.members_of_target(t)).map((m) => `${policy.ref_of(m)}${policy.member_suffix(t, m)}`),
    routing: "order",
  };
});

const orchestrateId = policy.orchestrate_group_id();
const orchestrateGroup = {
  id: orchestrateId,
  name: orchestrateId,
  members: list(policy.orchestrate_members()).map((m) => `${policy.ref_of(m)}${policy.orchestrate_member_suffix(m)}`),
  routing: "order",
};

process.stdout.write(JSON.stringify([routerGroup, ...targetGroups, orchestrateGroup], null, 1) + "\n");
