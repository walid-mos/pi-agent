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
  return c < 55296 ? String.fromCharCode(c) : c >= 57344 && c <= 1114111 ? String.fromCodePoint(c) : String.fromCharCode(56320, c >>> 22, c >>> 11 & 2047, c & 2047);
};

function char_len(s, at = 0) {
  const c = s.codePointAt(at);
  return c === 0xDC00 ? 4 : c > 0xFFFF ? 2 : 1;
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

function array_swap(a, i, v) {
  const old = a[i &= a.length - 1];
  a[i] = v;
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
  return {$: "Router", "first": {$: "Write"}, "rest": {$: "Con", "head": {$: "ThreeD"}, "tail": {$: "Con", "head": {$: "FrontendBuild"}, "tail": {$: "Con", "head": {$: "Build"}, "tail": {$: "Con", "head": {$: "Think"}, "tail": {$: "Con", "head": {$: "Review"}, "tail": {$: "Con", "head": {$: "Search"}, "tail": {$: "Con", "head": {$: "QuickBuild"}, "tail": {$: "Con", "head": {$: "Quick"}, "tail": {$: "Con", "head": {$: "Mini"}, "tail": {$: "Nil"}}}}}}}}}}, "rules": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenCompact"}, "use": {$: "Mini"}, "effort": {$: "PinLow"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "Plan"}}, "use": {$: "Think"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "Gen3D"}}, "use": {$: "ThreeD"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "Frontend"}}, "use": {$: "FrontendBuild"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "BigCode"}}, "use": {$: "Build"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenIntent", "intent": {$: "CodeReview"}}, "use": {$: "Review"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenHighEffort"}, "use": {$: "Think"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenGuardedIntent", "intent": {$: "Investigate"}, "limit": {$: "Max100k"}}, "use": {$: "Search"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenGuardedIntent", "intent": {$: "SmallCode"}, "limit": {$: "Max60k"}}, "use": {$: "QuickBuild"}, "effort": {$: "Inherit"}}, "tail": {$: "Con", "head": {$: "Rule", "cond": {$: "WhenGuardedIntent", "intent": {$: "Lookup"}, "limit": {$: "Max40k"}}, "use": {$: "Quick"}, "effort": {$: "PinLow"}}, "tail": {$: "Nil"}}}}}}}}}}}, "stays": {$: "KeepSession"}, "effort": {$: "Auto"}};
}

function $primary_of(_t_0) {
  if (_t_0.$ === "Write") {
    return {$: "Sol"};
  } else if (_t_0.$ === "ThreeD") {
    return {$: "Astra"};
  } else if (_t_0.$ === "FrontendBuild") {
    return {$: "Opus"};
  } else if (_t_0.$ === "Build") {
    return {$: "Neon"};
  } else if (_t_0.$ === "Think") {
    return {$: "Fable"};
  } else if (_t_0.$ === "Review") {
    return {$: "Sol"};
  } else if (_t_0.$ === "Search") {
    return {$: "Glm"};
  } else if (_t_0.$ === "QuickBuild") {
    return {$: "Glm"};
  } else if (_t_0.$ === "Quick") {
    return {$: "Deepseek"};
  } else {
    return {$: "Luna"};
  }
}

function $backups_of(_t_0) {
  if (_t_0.$ === "Write") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Neon"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "ThreeD") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Neon"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "FrontendBuild") {
    return {$: "Con", "head": {$: "Neon"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Build") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Think") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Review") {
    return {$: "Con", "head": {$: "Opus"}, "tail": {$: "Con", "head": {$: "Neon"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Search") {
    return {$: "Con", "head": {$: "Sol"}, "tail": {$: "Con", "head": {$: "Opus"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "QuickBuild") {
    return {$: "Con", "head": {$: "Sonnet"}, "tail": {$: "Con", "head": {$: "Helium"}, "tail": {$: "Nil"}}};
  } else if (_t_0.$ === "Quick") {
    return {$: "Con", "head": {$: "Helium"}, "tail": {$: "Con", "head": {$: "Sol"}, "tail": {$: "Nil"}}};
  } else {
    return {$: "Con", "head": {$: "Helium"}, "tail": {$: "Nil"}};
  }
}

function $members_of_target(_t_0) {
  return {$: "Con", "head": $$primary_of(_t_0), "tail": $$backups_of(_t_0)};
}

function $orchestrate_group_id() {
  return "orchestrate";
}

function $orchestrate_members() {
  return {$: "Con", "head": {$: "Neon"}, "tail": {$: "Nil"}};
}

function $orchestrate_member_suffix(_m_0) {
  if (_m_0.$ === "Neon") {
    return ":high";
  } else {
    return "";
  }
}

function $intent_sure() {
  return 50;
}

function $token_limit_value(_lim_0) {
  if (_lim_0.$ === "Max40k") {
    return "40000";
  } else if (_lim_0.$ === "Max60k") {
    return "60000";
  } else {
    return "100000";
  }
}

function $model_context_cap(_m_0) {
  if (_m_0.$ === "Deepseek") {
    return "168000";
  } else if (_m_0.$ === "Glm") {
    return "168000";
  } else {
    return "";
  }
}

function $capped_models() {
  return {$: "Con", "head": {$: "Deepseek"}, "tail": {$: "Con", "head": {$: "Glm"}, "tail": {$: "Nil"}}};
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

function $is_inco(_m_0) {
  if (_m_0.$ === "Deepseek") {
    return true;
  } else if (_m_0.$ === "Glm") {
    return true;
  } else {
    return false;
  }
}

function $ref_of(_m_0) {
  if (_m_0.$ === "Deepseek") {
    return "inco/deepseek-v4.1-flash:fast";
  } else if (_m_0.$ === "Glm") {
    return "inco/glm-5.3-flash:fast";
  } else if (_m_0.$ === "Sol") {
    return "codex/gpt-6.2-sol";
  } else if (_m_0.$ === "Astra") {
    return "codex/gpt-6.3-astra";
  } else if (_m_0.$ === "Sonnet") {
    return "claude/claude-sonnet-5-5";
  } else if (_m_0.$ === "Opus") {
    return "claude/claude-opus-5-5";
  } else if (_m_0.$ === "Fable") {
    return "claude/claude-fable-5-2";
  } else if (_m_0.$ === "Neon") {
    return "agy-tui/gemini-4-neon";
  } else if (_m_0.$ === "Luna") {
    return "codex/gpt-6-luna";
  } else {
    return "agy-tui/gemini-helium";
  }
}

function $member_suffix(_t_0, _m_0) {
  if (_t_0.$ === "Think") {
    return ":high+xhigh+max";
  } else if (_t_0.$ === "Build") {
    if (_m_0.$ === "Neon") {
      return ":xhigh";
    } else {
      return "";
    }
  } else if (_t_0.$ === "FrontendBuild") {
    if (_m_0.$ === "Neon") {
      return ":high";
    } else {
      return "";
    }
  } else if (_t_0.$ === "ThreeD") {
    if (_m_0.$ === "Neon") {
      return ":high";
    } else {
      return "";
    }
  } else {
    return "";
  }
}

function $group_id_of(_t_0) {
  if (_t_0.$ === "Write") {
    return "write";
  } else if (_t_0.$ === "ThreeD") {
    return "3d";
  } else if (_t_0.$ === "FrontendBuild") {
    return "frontend-build";
  } else if (_t_0.$ === "Build") {
    return "build";
  } else if (_t_0.$ === "Think") {
    return "think";
  } else if (_t_0.$ === "Review") {
    return "review";
  } else if (_t_0.$ === "Search") {
    return "search";
  } else if (_t_0.$ === "QuickBuild") {
    return "quick-build";
  } else if (_t_0.$ === "Quick") {
    return "quick";
  } else {
    return "mini";
  }
}

function $text_of(_i_0) {
  if (_i_0.$ === "Plan") {
    return "Plan before coding (architecture, spec, state machine, steps), or deeply analyze a hard problem: elusive bug (race condition, subtle state/cache issue, fix still failing) or complex trade-off.";
  } else if (_i_0.$ === "Gen3D") {
    return "Create, edit, or animate 3D scenes, models, meshes, materials, shaders, or procedural 3D assets (Blender/bpy, Three.js, React Three Fiber, WebGL/WebGPU, GLSL/WGSL, OpenSCAD/CAD, 3D rendering or physics animation).";
  } else if (_i_0.$ === "Frontend") {
    return "Write or change frontend/UI code (pages, components, styles, CSS, HTML, React/Astro).";
  } else if (_i_0.$ === "BigCode") {
    return "Build a complex feature, multi-file refactor, new program, or production architecture/infra, or start/resume a multi-step ticket or handoff.";
  } else if (_i_0.$ === "CodeReview") {
    return "Review or audit existing code, a diff, a pull request, or a branch for bugs, regressions, security issues, or code quality without rewriting it from scratch.";
  } else if (_i_0.$ === "Investigate") {
    return "Routine debugging and investigation: inspect logs, errors, stack traces, config, or code paths to find why something fails, trace a flow, or research a routine technical question.";
  } else if (_i_0.$ === "SmallCode") {
    return "Write or change code for a small, self-contained quick fix in known code, or a single operational command (git commit, PR, merge, install/configure tools, edit dotfiles/config) - not starting or resuming a ticket, feature, or handoff.";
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
  } else if (_a_0.$ === "Gen3D") {
    if (_b_0.$ === "Gen3D") {
      return true;
    } else {
      return false;
    }
  } else if (_a_0.$ === "Frontend") {
    if (_b_0.$ === "Frontend") {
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

function $under_limit(_lim_0, _s_0) {
  if (_lim_0.$ === "Max40k") {
    if (_s_0.$ === "Under40k") {
      return true;
    } else {
      return false;
    }
  } else if (_lim_0.$ === "Max60k") {
    if (_s_0.$ === "Under40k") {
      return true;
    } else if (_s_0.$ === "Between40kAnd60k") {
      return true;
    } else {
      return false;
    }
  } else {
    if (_s_0.$ === "Under40k") {
      return true;
    } else if (_s_0.$ === "Between40kAnd60k") {
      return true;
    } else if (_s_0.$ === "Between60kAnd100k") {
      return true;
    } else {
      return false;
    }
  }
}

function $fits_context_flag(_inco_0, _s_0) {
  if (_inco_0) {
    if (_s_0.$ === "Over168k") {
      return false;
    } else {
      return true;
    }
  } else {
    return true;
  }
}

function $fits_context(_m_0, _s_0) {
  return $fits_context_flag($$is_inco(_m_0), _s_0);
}

function $guarded_ok_flag(_within_0, _has_hc_0) {
  if (_within_0) {
    if (!_has_hc_0) {
      return true;
    } else {
      return false;
    }
  } else {
    return false;
  }
}

function $guarded_ok(_s_0, _lim_0, _has_hc_0) {
  return $guarded_ok_flag($$under_limit(_lim_0, _s_0), _has_hc_0);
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
  } else if (_cond_0.$ === "WhenHighEffort") {
    if (_turn_0.$ === "User") {
      const _high_effort_0 = _turn_0["high_effort"];
      return _high_effort_0;
    } else {
      return false;
    }
  } else if (_cond_0.$ === "WhenIntent") {
    const _want_0 = _cond_0["intent"];
    if (_turn_0.$ === "User") {
      const _said_1 = _turn_0["said"];
      return $intent_is(_said_1, _want_0);
    } else {
      return false;
    }
  } else {
    const _want_1 = _cond_0["intent"];
    const _lim_0 = _cond_0["limit"];
    if (_turn_0.$ === "User") {
      const _said_2 = _turn_0["said"];
      const _size_2 = _turn_0["size"];
      const _has_hc_2 = _turn_0["has_hc"];
      return $Bool_and($$guarded_ok(_size_2, _lim_0, _has_hc_2), $$intent_is(_said_2, _want_1));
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

function $choose_model(_fits_0, _m_0, _later_0) {
  if (_fits_0) {
    return _m_0;
  } else {
    return _later_0;
  }
}

function $pick_fitting(_models_0, _s_0, _fallback_0) {
  if (_models_0.$ === "Nil") {
    return _fallback_0;
  } else {
    const _m_0 = _models_0["head"];
    const _rest_0 = _models_0["tail"];
    return $choose_model($$fits_context(_m_0, _s_0), _m_0, $$pick_fitting(_rest_0, _s_0, _fallback_0));
  }
}

function $size_of_turn(_turn_0) {
  if (_turn_0.$ === "User") {
    const _size_0 = _turn_0["size"];
    return _size_0;
  } else {
    return {$: "Over168k"};
  }
}

function $size_of_request(_req_0) {
  if (_req_0.$ === "Inside") {
    const _size_0 = _req_0["size"];
    return _size_0;
  } else {
    const _turn_0 = _req_0["turn"];
    return $size_of_turn(_turn_0);
  }
}

function $target_of_outcome(_o_0) {
  const _t_0 = _o_0["target"];
  return _t_0;
}

function $served_model(_r_0, _req_0) {
  const _t_0 = $$target_of_outcome($$route(_r_0, _req_0));
  const _s_0 = $$size_of_request(_req_0);
  return $pick_fitting($$members_of_target(_t_0), _s_0, $$primary_of({$: "Write"}));
}

function $Bool_and(_a_0, _b_0) {
  if (!_a_0) {
    return false;
  } else {
    return _b_0;
  }
}

const $$primary_of = $primary_of;
const $$backups_of = $backups_of;
const $$is_inco = $is_inco;
const $$under_limit = $under_limit;
const $$guarded_ok = $guarded_ok;
const $$intent_is = $intent_is;
const $$rule_matches = $rule_matches;
const $$find = $find;
const $$fits_context = $fits_context;
const $$pick_fitting = $pick_fitting;
const $$route = $route;
const $$target_of_outcome = $target_of_outcome;
const $$size_of_request = $size_of_request;
const $$members_of_target = $members_of_target;export default {
  "router": run_lib(() => run_loop($router()), 0),
  "primary_of": run_lib((a0) => run_loop($primary_of(a0)), 1),
  "backups_of": run_lib((a0) => run_loop($backups_of(a0)), 1),
  "members_of_target": run_lib((a0) => run_loop($members_of_target(a0)), 1),
  "orchestrate_group_id": run_lib(() => str_out(run_loop($orchestrate_group_id())), 0),
  "orchestrate_members": run_lib(() => run_loop($orchestrate_members()), 0),
  "orchestrate_member_suffix": run_lib((a0) => str_out(run_loop($orchestrate_member_suffix(a0))), 1),
  "intent_sure": run_lib(() => run_loop($intent_sure()), 0),
  "token_limit_value": run_lib((a0) => str_out(run_loop($token_limit_value(a0))), 1),
  "model_context_cap": run_lib((a0) => str_out(run_loop($model_context_cap(a0))), 1),
  "capped_models": run_lib(() => run_loop($capped_models()), 0),
  "checkpoint_prefix": run_lib(() => str_out(run_loop($checkpoint_prefix())), 0),
  "hc_marker": run_lib(() => str_out(run_loop($hc_marker())), 0),
  "classifiers": run_lib(() => run_loop($classifiers()), 0),
  "is_inco": run_lib((a0) => run_loop($is_inco(a0)), 1),
  "ref_of": run_lib((a0) => str_out(run_loop($ref_of(a0))), 1),
  "member_suffix": run_lib((a0,a1) => str_out(run_loop($member_suffix(a0,a1))), 2),
  "group_id_of": run_lib((a0) => str_out(run_loop($group_id_of(a0))), 1),
  "text_of": run_lib((a0) => str_out(run_loop($text_of(a0))), 1),
  "same_intent": run_lib((a0,a1) => run_loop($same_intent(a0,a1)), 2),
  "intent_is": run_lib((a0,a1) => run_loop($intent_is(a0,a1)), 2),
  "under_limit": run_lib((a0,a1) => run_loop($under_limit(a0,a1)), 2),
  "fits_context_flag": run_lib((a0,a1) => run_loop($fits_context_flag(a0,a1)), 2),
  "fits_context": run_lib((a0,a1) => run_loop($fits_context(a0,a1)), 2),
  "guarded_ok_flag": run_lib((a0,a1) => run_loop($guarded_ok_flag(a0,a1)), 2),
  "guarded_ok": run_lib((a0,a1,a2) => run_loop($guarded_ok(a0,a1,a2)), 3),
  "rule_matches": run_lib((a0,a1) => run_loop($rule_matches(a0,a1)), 2),
  "choose": run_lib((a0,a1,a2) => run_loop($choose(a0,a1,a2)), 3),
  "find": run_lib((a0,a1) => run_loop($find(a0,a1)), 2),
  "unclaimed": run_lib((a0,a1,a2) => run_loop($unclaimed(a0,a1,a2)), 3),
  "settle": run_lib((a0,a1,a2,a3) => run_loop($settle(a0,a1,a2,a3)), 4),
  "route": run_lib((a0,a1) => run_loop($route(a0,a1)), 2),
  "choose_model": run_lib((a0,a1,a2) => run_loop($choose_model(a0,a1,a2)), 3),
  "pick_fitting": run_lib((a0,a1,a2) => run_loop($pick_fitting(a0,a1,a2)), 3),
  "size_of_turn": run_lib((a0) => run_loop($size_of_turn(a0)), 1),
  "size_of_request": run_lib((a0) => run_loop($size_of_request(a0)), 1),
  "target_of_outcome": run_lib((a0) => run_loop($target_of_outcome(a0)), 1),
  "served_model": run_lib((a0,a1) => run_loop($served_model(a0,a1)), 2),
};
