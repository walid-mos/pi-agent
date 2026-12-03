import Base

# Underlying upstream models referenced by Magpie groups.
type Model is Data:
  Deepseek{}
  Glm{}
  Sol{}
  Sonnet{}
  Opus{}
  Fable{}
  Luna{}
  Hydrogen{}

# Named failover groups routed to by group/router.
type Target is Data:
  Write{}
  Build{}
  Think{}
  Review{}
  Search{}
  Quick{}
  QuickBuild{}

# What the user's message asks for, as the classifier names it.
type Intent is Data:
  Plan{}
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

# Condition attached to a rule: either a deterministic harness trigger or an intent (with optional guards).
type Match is Data:
  WhenCheckpoint{}
  WhenCompact{}
  WhenIntent{intent: Intent}
  WhenShortUserIntent{intent: Intent}

type Rule is Data:
  Rule{cond: Match, use: Target, effort: RuleEffort}

# What arrives at group/router when a request starts.
type Turn is Data:
  Checkpoint{}
  Compact{}
  User{said: Said, under_40k: Bool, has_hc: Bool}

type Request is Data:
  Inside{target: Target}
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
    [Build{}, Think{}, Review{}, Search{}, Quick{}, QuickBuild{}],
    [
      Rule{WhenCheckpoint{}, Quick{}, PinLow{}},
      Rule{WhenCompact{}, Quick{}, PinLow{}},
      Rule{WhenIntent{Plan{}}, Think{}, Inherit{}},
      Rule{WhenIntent{BigCode{}}, Build{}, Inherit{}},
      Rule{WhenIntent{CodeReview{}}, Review{}, Inherit{}},
      Rule{WhenIntent{Investigate{}}, Search{}, Inherit{}},
      Rule{WhenIntent{SmallCode{}}, QuickBuild{}, Inherit{}},
      Rule{WhenShortUserIntent{Lookup{}}, Quick{}, PinLow{}}
    ],
    KeepSession{},
    Auto{}}

def mini_members() -> List<&2, Model>:
  [Luna{}, Hydrogen{}]

def primary_of(t: Target) -> Model:
  match t:
    case Write{}:
      Sol{}
    case Build{}:
      Opus{}
    case Think{}:
      Fable{}
    case Review{}:
      Sol{}
    case Search{}:
      Glm{}
    case Quick{}:
      Deepseek{}
    case QuickBuild{}:
      Glm{}

def backups_of(t: Target) -> List<&2, Model>:
  match t:
    case Write{}:
      [Glm{}, Opus{}]
    case Build{}:
      [Sol{}, Fable{}]
    case Think{}:
      [Opus{}, Sol{}]
    case Review{}:
      [Opus{}, Glm{}]
    case Search{}:
      [Sol{}, Opus{}]
    case Quick{}:
      [Glm{}, Sol{}]
    case QuickBuild{}:
      [Sonnet{}, Opus{}]

# Percent: an intent counts when the classifier is at least this sure.
def intent_sure() -> Nat:
  45n

# Context cap (in tokens) above which Lookup stays on the session's warm model instead of switching to Quick.
def quick_max_tokens() -> String:
  "40000"

# Prefix identifying Pi's checkpoint harness requests and substring identifying herdr-core notifications.
def checkpoint_prefix() -> String:
  "[Checkpoint request"

def hc_marker() -> String:
  "<hc"

# The classifier, then the one asked when it cannot answer.
def classifiers() -> List<&2, String>:
  ["group/decide", "inco/deepseek-v4.1-flash:fast"]

def ref_of(m: Model) -> String:
  match m:
    case Deepseek{}:
      "inco/deepseek-v4.1-flash:fast"
    case Glm{}:
      "inco/glm-5.3-flash:fast"
    case Sol{}:
      "codex/gpt-6.2-sol"
    case Sonnet{}:
      "claude/claude-sonnet-5-5"
    case Opus{}:
      "claude/claude-opus-5-5"
    case Fable{}:
      "claude/claude-fable-5-2"
    case Luna{}:
      "codex/gpt-6-luna"
    case Hydrogen{}:
      "agy-tui/gemini-4-hydrogen"

def group_id_of(t: Target) -> String:
  match t:
    case Write{}:
      "write"
    case Build{}:
      "build"
    case Think{}:
      "think"
    case Review{}:
      "review"
    case Search{}:
      "search"
    case Quick{}:
      "quick"
    case QuickBuild{}:
      "quick-build"

def text_of(i: Intent) -> String:
  match i:
    case Plan{}:
      "Plan before any code is written: choose an approach or an architecture, write a plan or a spec, split a project into steps."
    case BigCode{}:
      "Write or change frontend or UI code (pages, components, styles, layouts, CSS, HTML, React or Astro views), or build a complex feature, multi-file refactor, new program, or production architecture/infra change."
    case CodeReview{}:
      "Review or audit existing code, a diff, a pull request, or a branch for bugs, regressions, security issues, or code quality without rewriting it from scratch."
    case Investigate{}:
      "Find out why something fails or behaves wrongly, trace state or logs to debug a bug, design a state machine, or research a technical question that takes several steps to pin down."
    case SmallCode{}:
      "Write or change code for a quick feature or a quick fix in known code, or run operational tasks (git commit, PR, merge, install or configure tools, edit dotfiles or config files, run scripts or shell actions)."
    case Lookup{}:
      "A question to answer or information to find, with no code to write and no changes to make: what something means, how code or a tool works, where something is, a status, a fact to look up."

def same_intent(a: Intent, b: Intent) -> Bool:
  match a b:
    case Plan{} Plan{}:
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

def short_non_hc(under_40k: Bool, has_hc: Bool) -> Bool:
  match under_40k has_hc:
    case True{} False{}:
      True{}
    case _ _:
      False{}

def rule_matches(cond: Match, turn: Turn) -> Bool:
  match cond turn:
    case WhenCheckpoint{} Checkpoint{}:
      True{}
    case WhenCompact{} Compact{}:
      True{}
    case WhenIntent{want} User{said, under_40k, has_hc}:
      intent_is(said, want)
    case WhenShortUserIntent{want} User{said, under_40k, has_hc}:
      Bool.and(short_non_hc(under_40k, has_hc), intent_is(said, want))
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
    case Router{first, rest, rules, stays, effort} Inside{t}:
      Outcome{t, Inherit{}}
    case Router{first, rest, rules, stays, effort} Start{turn, session}:
      settle(find(rules, turn), stays, session, first)
