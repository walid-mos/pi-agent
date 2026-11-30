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
  return {$: "Group", "first": {$: "Sol"}, "rest": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Fable"}, "tail": {$: "Con", "head": {$: "Glm"}, "tail": {$: "Con", "head": {$: "Deepseek"}, "tail": {$: "Nil"}}}}}, "rules": {$: "Con", "head": {$: "When", "intent": {$: "Plan"}, "use": {$: "Fable"}}, "tail": {$: "Con", "head": {$: "When", "intent": {$: "BigCode"}, "use": {$: "Opus"}}, "tail": {$: "Con", "head": {$: "When", "intent": {$: "Investigate"}, "use": {$: "Glm"}}, "tail": {$: "Con", "head": {$: "When", "intent": {$: "SmallCode"}, "use": {$: "Sol"}}, "tail": {$: "Con", "head": {$: "When", "intent": {$: "Lookup"}, "use": {$: "Deepseek"}}, "tail": {$: "Nil"}}}}}}, "stays": {$: "KeepSession"}, "effort": {$: "Auto"}};
}

function $mini() {
  return {$: "Group", "first": {$: "Luna"}, "rest": {$: "Con", "head": {$: "Deepseek"}, "tail": {$: "Nil"}}, "rules": {$: "Nil"}, "stays": {$: "EachTurn"}, "effort": {$: "AsAgent"}};
}

function $backups(_primary_0) {
  if (_primary_0.$ === "Deepseek") {
    return {$: "Con", "head": {$: "Glm"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else if (_primary_0.$ === "Glm") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_primary_0.$ === "Sol") {
    return {$: "Con", "head": {$: "Glm"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_primary_0.$ === "Opus") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Fable"}, "tail": {$: "Nil"}}};
  } else if (_primary_0.$ === "Fable") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else {
    return {$: "Con", "head": {$: "Deepseek"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  }
}

function $intent_sure() {
  return 60;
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
  } else if (_m_0.$ === "Opus") {
    return "claude/claude-opus-5-5";
  } else if (_m_0.$ === "Fable") {
    return "claude/claude-fable-5-2";
  } else {
    return "codex/gpt-6-luna";
  }
}

function $text_of(_i_0) {
  if (_i_0.$ === "Lookup") {
    return "A question to answer or information to find, with no code to write: what something means, how code or a tool works, where something is, a status, a fact to look up.";
  } else if (_i_0.$ === "Investigate") {
    return "Find out why something fails or behaves wrongly, debug it, design or write a state machine, or research a question that takes several steps to pin down.";
  } else if (_i_0.$ === "SmallCode") {
    return "Write or change code for a quick feature or a quick fix, in a few places of code that is already understood.";
  } else if (_i_0.$ === "BigCode") {
    return "Write or change code for a complex feature: many files or modules, a design still to settle, a new program, a deep refactor.";
  } else {
    return "Plan before any code is written: choose an approach or an architecture, write a plan or a spec, split a project into steps.";
  }
}

function $same(_a_0, _b_0) {
  if (_a_0.$ === "Lookup") {
    if (_b_0.$ === "Lookup") {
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
  } else if (_a_0.$ === "BigCode") {
    if (_b_0.$ === "BigCode") {
      return true;
    } else {
      return false;
    }
  } else {
    if (_b_0.$ === "Plan") {
      return true;
    } else {
      return false;
    }
  }
}

function $choose(_hit_0, _use_0, _later_0) {
  if (_hit_0) {
    return {$: "Found", "model": _use_0};
  } else {
    return _later_0;
  }
}

function $find(_rules_0, _i_0) {
  if (_rules_0.$ === "Nil") {
    return {$: "Missing"};
  } else {
    const _t_0 = _rules_0["head"];
    const _j_0 = _t_0["intent"];
    const _use_0 = _t_0["use"];
    const _rest_0 = _rules_0["tail"];
    return $choose($$same(_j_0, _i_0), _use_0, $$find(_rest_0, _i_0));
  }
}

function $counted(_said_0, _rules_0) {
  if (_said_0.$ === "Sure") {
    const _i_0 = _said_0["intent"];
    return $find(_rules_0, _i_0);
  } else {
    return {$: "Missing"};
  }
}

function $unclaimed(_stays_0, _session_0, _first_0) {
  if (_stays_0.$ === "KeepSession") {
    if (_session_0.$ === "On") {
      const _m_0 = _session_0["model"];
      return _m_0;
    } else {
      return _first_0;
    }
  } else {
    return _first_0;
  }
}

function $settle(_found_0, _stays_0, _session_0, _first_0) {
  if (_found_0.$ === "Found") {
    const _m_0 = _found_0["model"];
    return _m_0;
  } else {
    return $unclaimed(_stays_0, _session_0, _first_0);
  }
}

function $route(_g_0, _r_0) {
  const _first_0 = _g_0["first"];
  const _rules_0 = _g_0["rules"];
  const _stays_0 = _g_0["stays"];
  if (_r_0.$ === "Inside") {
    const _m_0 = _r_0["model"];
    return _m_0;
  } else {
    const _said_0 = _r_0["said"];
    const _session_0 = _r_0["session"];
    return $settle($$counted(_said_0, _rules_0), _stays_0, _session_0, _first_0);
  }
}

const $$same = $same;
const $$find = $find;
const $$counted = $counted;export default {
  "router": run_lib(() => run_loop($router()), 0),
  "mini": run_lib(() => run_loop($mini()), 0),
  "backups": run_lib((a0) => run_loop($backups(a0)), 1),
  "intent_sure": run_lib(() => run_loop($intent_sure()), 0),
  "classifiers": run_lib(() => run_loop($classifiers()), 0),
  "ref_of": run_lib((a0) => str_out(run_loop($ref_of(a0))), 1),
  "text_of": run_lib((a0) => str_out(run_loop($text_of(a0))), 1),
  "same": run_lib((a0,a1) => run_loop($same(a0,a1)), 2),
  "choose": run_lib((a0,a1,a2) => run_loop($choose(a0,a1,a2)), 3),
  "find": run_lib((a0,a1) => run_loop($find(a0,a1)), 2),
  "counted": run_lib((a0,a1) => run_loop($counted(a0,a1)), 2),
  "unclaimed": run_lib((a0,a1,a2) => run_loop($unclaimed(a0,a1,a2)), 3),
  "settle": run_lib((a0,a1,a2,a3) => run_loop($settle(a0,a1,a2,a3)), 4),
  "route": run_lib((a0,a1) => run_loop($route(a0,a1)), 2),
};
