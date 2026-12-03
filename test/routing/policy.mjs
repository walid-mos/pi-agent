function word_to_u32(w) {
  let x = 0;
  for (let i = 0; w.$ === "WCon"; i++) {
    x |= Number(w.head) << i;
    w = w.tail;
  }
  return x >>> 0;
}

function u32_to_word(x) {
  let w = {$: "WNil"};
  for (let i = 31; i >= 0; i--) {
    w = {$: "WCon", head: ((x >>> i) & 1) === 1, tail: w};
  }
  return w;
}

function cmp_new(a, b) {
  return {$: a < b ? "LT" : a === b ? "EQ" : "GT"};
}

function tup_new(a, b) {
  return {$: "Tuple", fst: a, snd: b};
}

function nat_divmod(a, b) {
  return tup_new(b && Math.trunc(a / b), b ? a % b : a);
}

function nat_chk(n) {
  if (n > 281474976710655) {
    throw "bend: a Nat past the largest immediate 2^48-1";
  }
  return n;
}

function nat_in(n) {
  if (!Number.isInteger(n) || n < 0 || n > 2 ** 53) {
    throw "bend: expected a Nat host number: an integer from 0 to 2^53";
  }
  return n;
}

function f32_show(x) {
  let s = "nan";
  for (let p = 1; x === x && p <= 9 && f32_round(s) !== x; p += 1) {
    s = String(Number(x.toExponential(p - 1)));
  }
  return (Object.is(x, -0) ? "-0" : s).replace("Infinity", "inf");
}

function f32_bits(x) {
  return new Uint32Array(new Float32Array([x]).buffer)[0];
}

function f32_from_bits(u) {
  return new Float32Array(new Uint32Array([u]).buffer)[0];
}

function f32_read(s) {
  const re = /^[\t\n\v\f\r ]*[+-]?((\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?|inf(inity)?|nan)$/i;
  return re.test(s) ? {$: "Some", value: f32_round(
    s.replace(/inf\w*/i, "Infinity"))} : {$: "None"};
}

const f32_round = function f32_round(s) {
  const d = Number(s);
  const a = Math.abs(d);
  const f = Math.fround(a);
  const g = 2 * a - Math.min(f, 2 ** 128);
  if (g === f || Math.fround(g) !== g || g === Infinity) {
    return Math.sign(d) * f;
  }
  let k = 0;
  while (a * 2 ** k % 1 !== 0) {
    k += 1;
  }
  const [, i, r, e] = /(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(s);
  const n = Number(e ?? 0) - r.length;
  const x = BigInt(i + r) * 2n ** BigInt(k) * 10n ** BigInt(Math.max(n, 0));
  const y = BigInt(a * 2 ** k) * 10n ** BigInt(Math.max(-n, 0));
  return Math.sign(d) * (x === y || x > y !== g > f ? f : g);
};

const char_new = function char_new(c) {
  return c < 55296 || c >= 57344 && c <= 1114111 ? String.fromCodePoint(c) : String.fromCharCode(56320, c >>> 22, c >>> 11 & 2047, c & 2047);
};

function char_len(s, at = 0) {
  return s[at] === "\uDC00" ? 4 : s.codePointAt(at) > 0xFFFF ? 2 : 1;
}

function char_code(s) {
  return s.length < 4 ? s.codePointAt(0)
    : (s.charCodeAt(1) << 22 | s.charCodeAt(2) << 11 | s.charCodeAt(3)) >>> 0;
}

function string_contains(s, p) {
  // A match starts at a Char, not inside a packed U32 code.
  for (let at = 0; at <= s.length; at += char_len(s, at)) {
    if (s.startsWith(p, at)) {
      return true;
    }
  }
  return false;
}

function str_out(s) {
  return s.replace(/\uDC00[^]{3}/gu, "\uFFFD");
}

function str_in(s) {
  return s.replace(/\p{Cs}/gu, "\uFFFD");
}

// Array
// =====

function array_new(d, v, lgs) {
  if (d > 31 - lgs) {
    throw "bend: an array past the deepest block class 31 (depth + log2 words per cell)";
  }
  return Array(2 ** d).fill(v);
}

function array_node(a, b) {
  if (a.length !== b.length) {
    throw "bend: runtime fail-stop";
  }
  return a.concat(b);
}

function array_rmw(a, i, f) {
  const old = a[i %= a.length];
  a[i] = f(old);
  return tup_new(a, old);
}

// Run
// ===

function run_tail(f, x) {
  return {$: "$JMP", f: f.j?.f === f ? f.j : f, x};
}

function run_clo(j) {
  const f = (x) => run_loop(j(x));
  f.j = j;
  j.f = f;
  return f;
}

function run_loop(r) {
  while (r !== null && typeof r === "object" && r.$ === "$JMP") {
    r = r.f(r.x);
  }
  return r;
}

function run_lib(f, n) {
  return (...a) => a.length < n ? run_lib((...b) => f(...a, ...b), n - a.length)
    : run_loop(f(...a));
}

// Effect
// ======

const $0eff = Object.create(null);
const io_file_append = new Set();

function io_eff(k, run) {
  if (arguments.length > 2) {
    throw new Error("bend: " + k + " takes no need: an effect that waits parks itself");
  }
  if (k in $0eff) {
    throw new Error("bend: two effects register " + k);
  }
  $0eff[k] = run;
}
// Program
// =======

function $router() {
  return {$: "Router", "first": {$: "Write"}, "rest": {$: "Con", "head": {$: "Build"}, "tail": {$: "Con", "head": {$: "Think"}, "tail": {$: "Con", "head": {$: "Review"}, "tail": {$: "Con", "head": {$: "Search"}, "tail": {$: "Con", "head": {$: "Quick"}, "tail": {$: "Con", "head": {$: "QuickBuild"}, "tail": {$: "Nil"}}}}}}}, "rules": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenCheckpoint"}, "use": {$: "Quick"}, "effort": {$: "PinLow"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenCompact"}, "use": {$: "Quick"}, "effort": {$: "PinLow"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "Plan"}}, "use": {$: "Think"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "BigCode"}}, "use": {$: "Build"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "CodeReview"}}, "use": {$: "Review"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "Investigate"}}, "use": {$: "Search"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "SmallCode"}}, "use": {$: "QuickBuild"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenShortUserIntent", "intent": {$: "Lookup"}}, "use": {$: "Quick"}, "effort": {$: "PinLow"}}, "tail": {$: "Nil"}}}}}}}}}, "stays": {$: "KeepSession"}, "effort": {$: "Auto"}};
}

function $mini_members() {
  return {$: "Con", "head": {$: "Luna"}, "tail": {$: "Con", "head": {$: "Hydrogen"}, "tail": {$: "Nil"}}};
}

function $primary_of(_t_0) {
  if (_t_0.$ === "Write") {
    return {$: "Sol"};
  } else if (_t_0.$ === "Build") {
    return {$: "Opus"};
  } else if (_t_0.$ === "Think") {
    return {$: "Fable"};
  } else if (_t_0.$ === "Review") {
    return {$: "Sol"};
  } else if (_t_0.$ === "Search") {
    return {$: "Glm"};
  } else if (_t_0.$ === "Quick") {
    return {$: "Deepseek"};
  } else {
    return {$: "Glm"};
  }
}

function $backups_of(_t_0) {
  if (_t_0.$ === "Write") {
    return {$: "Con", "head": {$: "Glm"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Build") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Fable"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Think") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Review") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Glm"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Search") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Quick") {
    return {$: "Con", "head": {$: "Glm"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else {
    return {$: "Con", "head": {$: "Sonnet"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  }
}

function $intent_sure() {
  return 45;
}

function $quick_max_tokens() {
  return "40000";
}

function $checkpoint_prefix() {
  return "[Checkpoint request";
}

function $hc_marker() {
  return "<hc";
}

function $classifiers() {
  return {$: "Con", "head": "group/decide", "tail": {$: "Con", "head": "inco/deepseek-v4.1-flash:fast", "tail": {$: "Nil"}}};
}

function $ref_of(_m_0) {
  if (_m_0.$ === "Deepseek") {
    return "inco/deepseek-v4.1-flash:fast";
  } else if (_m_0.$ === "Glm") {
    return "inco/glm-5.3-flash:fast";
  } else if (_m_0.$ === "Sol") {
    return "codex/gpt-6.2-sol";
  } else if (_m_0.$ === "Sonnet") {
    return "claude/claude-sonnet-5-5";
  } else if (_m_0.$ === "Opus") {
    return "claude/claude-opus-5-5";
  } else if (_m_0.$ === "Fable") {
    return "claude/claude-fable-5-2";
  } else if (_m_0.$ === "Luna") {
    return "codex/gpt-6-luna";
  } else {
    return "agy-tui/gemini-4-hydrogen";
  }
}

function $group_id_of(_t_0) {
  if (_t_0.$ === "Write") {
    return "write";
  } else if (_t_0.$ === "Build") {
    return "build";
  } else if (_t_0.$ === "Think") {
    return "think";
  } else if (_t_0.$ === "Review") {
    return "review";
  } else if (_t_0.$ === "Search") {
    return "search";
  } else if (_t_0.$ === "Quick") {
    return "quick";
  } else {
    return "quick-build";
  }
}

function $text_of(_i_0) {
  if (_i_0.$ === "Plan") {
    return "Plan before any code is written: choose an approach or an architecture, write a plan or a spec, split a project into steps.";
  } else if (_i_0.$ === "BigCode") {
    return "Write or change frontend or UI code (pages, components, styles, layouts, CSS, HTML, React or Astro views), or build a complex feature, multi-file refactor, new program, or production architecture/infra change.";
  } else if (_i_0.$ === "CodeReview") {
    return "Review or audit existing code, a diff, a pull request, or a branch for bugs, regressions, security issues, or code quality without rewriting it from scratch.";
  } else if (_i_0.$ === "Investigate") {
    return "Find out why something fails or behaves wrongly, trace state or logs to debug a bug, design a state machine, or research a technical question that takes several steps to pin down.";
  } else if (_i_0.$ === "SmallCode") {
    return "Write or change code for a quick feature or a quick fix in known code, or run operational tasks (git commit, PR, merge, install or configure tools, edit dotfiles or config files, run scripts or shell actions).";
  } else {
    return "A question to answer or information to find, with no code to write and no changes to make: what something means, how code or a tool works, where something is, a status, a fact to look up.";
  }
}

function $same_intent(_a_0, _b_0) {
  if (_a_0.$ === "Plan") {
    if (_b_0.$ === "Plan") {
      return true;
    } else {
      return false;
    }
  } else if (_a_0.$ === "BigCode") {
    if (_b_0.$ === "BigCode") {
      return true;
    } else {
      return false;
    }
  } else if (_a_0.$ === "CodeReview") {
    if (_b_0.$ === "CodeReview") {
      return true;
    } else {
      return false;
    }
  } else if (_a_0.$ === "Investigate") {
    if (_b_0.$ === "Investigate") {
      return true;
    } else {
      return false;
    }
  } else if (_a_0.$ === "SmallCode") {
    if (_b_0.$ === "SmallCode") {
      return true;
    } else {
      return false;
    }
  } else {
    if (_b_0.$ === "Lookup") {
      return true;
    } else {
      return false;
    }
  }
}

function $intent_is(_said_0, _want_0) {
  if (_said_0.$ === "Sure") {
    const _got_0 = _said_0["intent"];
    return $same_intent(_got_0, _want_0);
  } else {
    return false;
  }
}

function $short_non_hc(_under_40k_0, _has_hc_0) {
  if (_under_40k_0) {
    if (!_has_hc_0) {
      return true;
    } else {
      return false;
    }
  } else {
    return false;
  }
}

function $rule_matches(_cond_0, _turn_0) {
  if (_cond_0.$ === "WhenCheckpoint") {
    if (_turn_0.$ === "Checkpoint") {
      return true;
    } else {
      return false;
    }
  } else if (_cond_0.$ === "WhenCompact") {
    if (_turn_0.$ === "Compact") {
      return true;
    } else {
      return false;
    }
  } else if (_cond_0.$ === "WhenIntent") {
    const _want_0 = _cond_0["intent"];
    if (_turn_0.$ === "User") {
      const _said_0 = _turn_0["said"];
      return $intent_is(_said_0, _want_0);
    } else {
      return false;
    }
  } else {
    const _want_1 = _cond_0["intent"];
    if (_turn_0.$ === "User") {
      const _said_1 = _turn_0["said"];
      const _under_40k_1 = _turn_0["under_40k"];
      const _has_hc_1 = _turn_0["has_hc"];
      return $Bool_and($$short_non_hc(_under_40k_1, _has_hc_1), $$intent_is(_said_1, _want_1));
    } else {
      return false;
    }
  }
}

function $choose(_hit_0, _out_0, _later_0) {
  if (_hit_0) {
    return {$: "Found", "outcome": _out_0};
  } else {
    return _later_0;
  }
}

function $find(_rules_0, _turn_0) {
  if (_rules_0.$ === "Nil") {
    return {$: "Missing"};
  } else {
    const _t_0 = _rules_0["head"];
    const _cond_0 = _t_0["cond"];
    const _use_0 = _t_0["use"];
    const _effort_0 = _t_0["effort"];
    const _rest_0 = _rules_0["tail"];
    return $choose($$rule_matches(_cond_0, _turn_0), {$: "Outcome", "target": _use_0, "effort": _effort_0}, $$find(_rest_0, _turn_0));
  }
}

function $unclaimed(_stays_0, _session_0, _first_0) {
  if (_stays_0.$ === "KeepSession") {
    if (_session_0.$ === "On") {
      const _t_0 = _session_0["target"];
      return {$: "Outcome", "target": _t_0, "effort": {$: "Inherit"}};
    } else {
      return {$: "Outcome", "target": _first_0, "effort": {$: "Inherit"}};
    }
  } else {
    return {$: "Outcome", "target": _first_0, "effort": {$: "Inherit"}};
  }
}

function $settle(_found_0, _stays_0, _session_0, _first_0) {
  if (_found_0.$ === "Found") {
    const _out_0 = _found_0["outcome"];
    return _out_0;
  } else {
    return $unclaimed(_stays_0, _session_0, _first_0);
  }
}

function $route(_r_0, _req_0) {
  const _first_0 = _r_0["first"];
  const _rules_0 = _r_0["rules"];
  const _stays_0 = _r_0["stays"];
  if (_req_0.$ === "Inside") {
    const _t_0 = _req_0["target"];
    return {$: "Outcome", "target": _t_0, "effort": {$: "Inherit"}};
  } else {
    const _turn_0 = _req_0["turn"];
    const _session_0 = _req_0["session"];
    return $settle($$find(_rules_0, _turn_0), _stays_0, _session_0, _first_0);
  }
}

function $Bool_and(_a_0, _b_0) {
  if (!_a_0) {
    return false;
  } else {
    return _b_0;
  }
}

const $$short_non_hc = $short_non_hc;
const $$intent_is = $intent_is;
const $$rule_matches = $rule_matches;
const $$find = $find;export default {
  "router": run_lib(() => run_loop($router()), 0),
  "mini_members": run_lib(() => run_loop($mini_members()), 0),
  "primary_of": run_lib((a0) => run_loop($primary_of(a0)), 1),
  "backups_of": run_lib((a0) => run_loop($backups_of(a0)), 1),
  "intent_sure": run_lib(() => run_loop($intent_sure()), 0),
  "quick_max_tokens": run_lib(() => str_out(run_loop($quick_max_tokens())), 0),
  "checkpoint_prefix": run_lib(() => str_out(run_loop($checkpoint_prefix())), 0),
  "hc_marker": run_lib(() => str_out(run_loop($hc_marker())), 0),
  "classifiers": run_lib(() => run_loop($classifiers()), 0),
  "ref_of": run_lib((a0) => str_out(run_loop($ref_of(a0))), 1),
  "group_id_of": run_lib((a0) => str_out(run_loop($group_id_of(a0))), 1),
  "text_of": run_lib((a0) => str_out(run_loop($text_of(a0))), 1),
  "same_intent": run_lib((a0,a1) => run_loop($same_intent(a0,a1)), 2),
  "intent_is": run_lib((a0,a1) => run_loop($intent_is(a0,a1)), 2),
  "short_non_hc": run_lib((a0,a1) => run_loop($short_non_hc(a0,a1)), 2),
  "rule_matches": run_lib((a0,a1) => run_loop($rule_matches(a0,a1)), 2),
  "choose": run_lib((a0,a1,a2) => run_loop($choose(a0,a1,a2)), 3),
  "find": run_lib((a0,a1) => run_loop($find(a0,a1)), 2),
  "unclaimed": run_lib((a0,a1,a2) => run_loop($unclaimed(a0,a1,a2)), 3),
  "settle": run_lib((a0,a1,a2,a3) => run_loop($settle(a0,a1,a2,a3)), 4),
  "route": run_lib((a0,a1) => run_loop($route(a0,a1)), 2),
};
