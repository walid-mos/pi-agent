import Base

# Underlying upstream models referenced by Magpie groups.
type Model is Data:
  Deepseek{}
  Glm{}
  Sol{}
  Astra{}
  Sonnet{}
  Opus{}
  Fable{}
  Neon{}
  Luna{}
  Helium{}

# Named failover groups routed to by group/router.
type Target is Data:
  Write{}
  ThreeD{}
  FrontendBuild{}
  Build{}
  Think{}
  Review{}
  Search{}
  QuickBuild{}
  Quick{}
  Mini{}

# What the user's message asks for, as the classifier names it.
type Intent is Data:
  Plan{}
  Gen3D{}
  Frontend{}
  BigCode{}
  CodeReview{}
  Investigate{}
  SmallCode{}
  Lookup{}

# The classifier's answer as the turn begins, against the group's intent-sure threshold.
type Said is Data:
  NoIntent{}
  Unsure{intent: Intent}
  Sure{intent: Intent}

# The group the session's previous turn ran on, if any.
type Session is Data:
  Fresh{}
  On{target: Target}

# Reasoning override applied by a matched rule, or left to group/router's effort=auto.
type RuleEffort is Data:
  Inherit{}
  PinLow{}

# Request context size bands relative to rule guards (40k, 60k, 100k) and the 168k hard Inco model cap.
type ContextSize is Data:
  Under40k{}
  Between40kAnd60k{}
  Between60kAnd100k{}
  Between100kAnd168k{}
  Over168k{}

# Upper token bound attached to an Inco intent rule.
type TokenLimit is Data:
  Max40k{}
  Max60k{}
  Max100k{}

# Condition attached to a rule: a deterministic trigger or an intent (with optional guards).
type Match is Data:
  WhenCheckpoint{}
  WhenCompact{}
  WhenHighEffort{}
  WhenIntent{intent: Intent}
  WhenGuardedIntent{intent: Intent, limit: TokenLimit}

type Rule is Data:
  Rule{cond: Match, use: Target, effort: RuleEffort}

# What arrives at group/router when a request starts.
type Turn is Data:
  Checkpoint{}
  Compact{}
  User{said: Said, size: ContextSize, has_hc: Bool, high_effort: Bool}

type Request is Data:
  Inside{target: Target, size: ContextSize}
  Start{turn: Turn, session: Session}

type Outcome is Data:
  Outcome{target: Target, effort: RuleEffort}

type Stays is Data:
  KeepSession{}
  EachTurn{}

type Effort is Data:
  Auto{}
  AsAgent{}

# first and rest order the target groups. The first group takes a fresh session's unclaimed turn.
type Router is Data:
  Router{first: Target, rest: List<&2, Target>, rules: List<&2, Rule>, stays: Stays, effort: Effort}

def router() -> Router:
  Router{
    Write{},
    [ThreeD{}, FrontendBuild{}, Build{}, Think{}, Review{}, Search{}, QuickBuild{}, Quick{}, Mini{}],
    [
      Rule{WhenCompact{}, Mini{}, PinLow{}},
      Rule{WhenIntent{Plan{}}, Think{}, Inherit{}},
      Rule{WhenIntent{Gen3D{}}, ThreeD{}, Inherit{}},
      Rule{WhenIntent{Frontend{}}, FrontendBuild{}, Inherit{}},
      Rule{WhenIntent{BigCode{}}, Build{}, Inherit{}},
      Rule{WhenIntent{CodeReview{}}, Review{}, Inherit{}},
      Rule{WhenHighEffort{}, Think{}, Inherit{}},
      Rule{WhenGuardedIntent{Investigate{}, Max100k{}}, Search{}, Inherit{}},
      Rule{WhenGuardedIntent{SmallCode{}, Max60k{}}, QuickBuild{}, Inherit{}},
      Rule{WhenGuardedIntent{Lookup{}, Max40k{}}, Quick{}, PinLow{}}
    ],
    KeepSession{},
    Auto{}}

def primary_of(t: Target) -> Model:
  match t:
    case Write{}:
      Sol{}
    case ThreeD{}:
      Astra{}
    case FrontendBuild{}:
      Opus{}
    case Build{}:
      Neon{}
    case Think{}:
      Fable{}
    case Review{}:
      Sol{}
    case Search{}:
      Glm{}
    case QuickBuild{}:
      Glm{}
    case Quick{}:
      Deepseek{}
    case Mini{}:
      Luna{}

def backups_of(t: Target) -> List<&2, Model>:
  match t:
    case Write{}:
      [Opus{}, Neon{}]
    case ThreeD{}:
      [Opus{}, Neon{}]
    case FrontendBuild{}:
      [Neon{}, Sol{}]
    case Build{}:
      [Sol{}, Opus{}]
    case Think{}:
      [Opus{}, Sol{}]
    case Review{}:
      [Opus{}, Neon{}]
    case Search{}:
      [Sol{}, Opus{}]
    case QuickBuild{}:
      [Sonnet{}, Helium{}]
    case Quick{}:
      [Helium{}, Sol{}]
    case Mini{}:
      [Helium{}]

def members_of_target(+t: Target) -> List<&2, Model>:
  primary_of(t) <> backups_of(t)

# Standalone orchestration group (outside Target and group/router): Neon-only, pinned to high effort, no fallback.
def orchestrate_group_id() -> String:
  "orchestrate"

def orchestrate_members() -> List<&2, Model>:
  [Neon{}]

def orchestrate_member_suffix(m: Model) -> String:
  match m:
    case Neon{}:
      ":high"
    case _:
      ""

# Percent: an intent counts when the classifier is at least this sure.
def intent_sure() -> Nat:
  50n

# Token string for each rule's upper bound.
def token_limit_value(lim: TokenLimit) -> String:
  match lim:
    case Max40k{}:
      "40000"
    case Max60k{}:
      "60000"
    case Max100k{}:
      "100000"

# Per-model hard Magpie context caps (in tokens). Empty string means no custom cap (vendor default).
def model_context_cap(m: Model) -> String:
  match m:
    case Deepseek{}:
      "168000"
    case Glm{}:
      "168000"
    case _:
      ""

# Models whose custom Magpie context cap is managed by apply.sh and verified by check-live.sh.
def capped_models() -> List<&2, Model>:
  [Deepseek{}, Glm{}]

# Prefix identifying Pi's checkpoint harness requests and substring identifying herdr-core notifications.
def checkpoint_prefix() -> String:
  "[Checkpoint request"

def hc_marker() -> String:
  "<hc"

# The classifier, then the one asked when it cannot answer.
def classifiers() -> List<&2, String>:
  ["group/decide", "inco/deepseek-v4.1-flash:fast"]

def is_inco(m: Model) -> Bool:
  match m:
    case Deepseek{}:
      True{}
    case Glm{}:
      True{}
    case _:
      False{}

def ref_of(m: Model) -> String:
  match m:
    case Deepseek{}:
      "inco/deepseek-v4.1-flash:fast"
    case Glm{}:
      "inco/glm-5.3-flash:fast"
    case Sol{}:
      "codex/gpt-6.2-sol"
    case Astra{}:
      "codex/gpt-6.3-astra"
    case Sonnet{}:
      "claude/claude-sonnet-5-5"
    case Opus{}:
      "claude/claude-opus-5-5"
    case Fable{}:
      "claude/claude-fable-5-2"
    case Neon{}:
      "agy-tui/gemini-4-neon"
    case Luna{}:
      "codex/gpt-6-luna"
    case Helium{}:
      "agy-tui/gemini-helium"

# Effort suffix attached to a member inside a specific group in providers.json.
def member_suffix(t: Target, m: Model) -> String:
  match t m:
    case Think{} _:
      ":high+xhigh+max"
    case Build{} Neon{}:
      ":xhigh"
    case FrontendBuild{} Neon{}:
      ":high"
    case ThreeD{} Neon{}:
      ":high"
    case _ _:
      ""

def group_id_of(t: Target) -> String:
  match t:
    case Write{}:
      "write"
    case ThreeD{}:
      "3d"
    case FrontendBuild{}:
      "frontend-build"
    case Build{}:
      "build"
    case Think{}:
      "think"
    case Review{}:
      "review"
    case Search{}:
      "search"
    case QuickBuild{}:
      "quick-build"
    case Quick{}:
      "quick"
    case Mini{}:
      "mini"

def text_of(i: Intent) -> String:
  match i:
    case Plan{}:
      "Plan before coding (architecture, spec, state machine, steps), or deeply analyze a hard problem: elusive bug (race condition, subtle state/cache issue, fix still failing) or complex trade-off."
    case Gen3D{}:
      "Create, edit, or animate 3D scenes, models, meshes, materials, shaders, or procedural 3D assets (Blender/bpy, Three.js, React Three Fiber, WebGL/WebGPU, GLSL/WGSL, OpenSCAD/CAD, 3D rendering or physics animation)."
    case Frontend{}:
      "Write or change frontend/UI code (pages, components, styles, CSS, HTML, React/Astro)."
    case BigCode{}:
      "Build a complex feature, multi-file refactor, new program, or production architecture/infra, or start/resume a multi-step ticket or handoff."
    case CodeReview{}:
      "Review or audit existing code, a diff, a pull request, or a branch for bugs, regressions, security issues, or code quality without rewriting it from scratch."
    case Investigate{}:
      "Routine debugging and investigation: inspect logs, errors, stack traces, config, or code paths to find why something fails, trace a flow, or research a routine technical question."
    case SmallCode{}:
      "Write or change code for a small, self-contained quick fix in known code, or a single operational command (git commit, PR, merge, install/configure tools, edit dotfiles/config) - not starting or resuming a ticket, feature, or handoff."
    case Lookup{}:
      "A question to answer or information to find, with no code to write and no changes to make: what something means, how code or a tool works, where something is, a status, a fact to look up."

def same_intent(a: Intent, b: Intent) -> Bool:
  match a b:
    case Plan{} Plan{}:
      True{}
    case Gen3D{} Gen3D{}:
      True{}
    case Frontend{} Frontend{}:
      True{}
    case BigCode{} BigCode{}:
      True{}
    case CodeReview{} CodeReview{}:
      True{}
    case Investigate{} Investigate{}:
      True{}
    case SmallCode{} SmallCode{}:
      True{}
    case Lookup{} Lookup{}:
      True{}
    case _ _:
      False{}

def intent_is(said: Said, want: Intent) -> Bool:
  match said:
    case Sure{got}:
      same_intent(got, want)
    case _:
      False{}

def under_limit(lim: TokenLimit, s: ContextSize) -> Bool:
  match lim s:
    case Max40k{} Under40k{}:
      True{}
    case Max40k{} _:
      False{}
    case Max60k{} Under40k{}:
      True{}
    case Max60k{} Between40kAnd60k{}:
      True{}
    case Max60k{} _:
      False{}
    case Max100k{} Under40k{}:
      True{}
    case Max100k{} Between40kAnd60k{}:
      True{}
    case Max100k{} Between60kAnd100k{}:
      True{}
    case Max100k{} _:
      False{}

def fits_context_flag(inco: Bool, s: ContextSize) -> Bool:
  match inco s:
    case True{} Over168k{}:
      False{}
    case _ _:
      True{}

def fits_context(m: Model, s: ContextSize) -> Bool:
  fits_context_flag(is_inco(m), s)

def guarded_ok_flag(within: Bool, has_hc: Bool) -> Bool:
  match within has_hc:
    case True{} False{}:
      True{}
    case _ _:
      False{}

def guarded_ok(s: ContextSize, lim: TokenLimit, has_hc: Bool) -> Bool:
  guarded_ok_flag(under_limit(lim, s), has_hc)

def rule_matches(cond: Match, turn: Turn) -> Bool:
  match cond turn:
    case WhenCheckpoint{} Checkpoint{}:
      True{}
    case WhenCompact{} Compact{}:
      True{}
    case WhenHighEffort{} User{said, size, has_hc, high_effort}:
      high_effort
    case WhenIntent{want} User{said, size, has_hc, high_effort}:
      intent_is(said, want)
    case WhenGuardedIntent{want, lim} User{said, size, has_hc, high_effort}:
      Bool.and(guarded_ok(size, lim, has_hc), intent_is(said, want))
    case _ _:
      False{}

type Found is Data:
  Missing{}
  Found{outcome: Outcome}

def choose(hit: Bool, out: Outcome, later: Found) -> Found:
  match hit:
    case True{}:
      Found{out}
    case False{}:
      later

# Top-first rule evaluation, matching Magpie's documented rule procedure.
def find(rules: List<&2, Rule>, +turn: Turn) -> Found:
  match rules:
    case Nil{}:
      Missing{}
    case Con{Rule{cond, use, effort}, rest}:
      choose(rule_matches(cond, turn), Outcome{use, effort}, find(rest, turn))

# No rule claims the turn: with stays=session the session keeps its group, else routing order takes the first member.
def unclaimed(stays: Stays, session: Session, first: Target) -> Outcome:
  match stays session:
    case KeepSession{} On{t}:
      Outcome{t, Inherit{}}
    case _ _:
      Outcome{first, Inherit{}}

def settle(found: Found, stays: Stays, session: Session, first: Target) -> Outcome:
  match found:
    case Found{out}:
      out
    case Missing{}:
      unclaimed(stays, session, first)

# The group and rule-effort override a request goes to first, as `magpie group rule help` describes Magpie's procedure.
def route(r: Router, req: Request) -> Outcome:
  match r req:
    case Router{first, rest, rules, stays, effort} Inside{t, size}:
      Outcome{t, Inherit{}}
    case Router{first, rest, rules, stays, effort} Start{turn, session}:
      settle(find(rules, turn), stays, session, first)

def choose_model(fits: Bool, m: Model, later: Model) -> Model:
  match fits:
    case True{}:
      m
    case False{}:
      later

def pick_fitting(models: List<&2, Model>, +s: ContextSize, fallback: Model) -> Model:
  match models:
    case Nil{}:
      fallback
    case Con{+m, rest}:
      choose_model(fits_context(m, s), m, pick_fitting(rest, s, fallback))

def size_of_turn(turn: Turn) -> ContextSize:
  match turn:
    case User{said, size, has_hc, high_effort}:
      size
    case _:
      Over168k{}

def size_of_request(req: Request) -> ContextSize:
  match req:
    case Inside{t, size}:
      size
    case Start{turn, session}:
      size_of_turn(turn)

def target_of_outcome(o: Outcome) -> Target:
  match o:
    case Outcome{t, eff}:
      t

# Effective first upstream model Magpie tries after filtering models whose context window is smaller than the request.
def served_model(r: Router, +req: Request) -> Model:
  t = target_of_outcome(route(r, req))
  s = size_of_request(req)
  pick_fitting(members_of_target(t), s, primary_of(Write{}))
