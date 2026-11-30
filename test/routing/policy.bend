import Base

# The primary models selected by group/router. Each primary has an ordered group of backup models.
# Only the root classifies turns and sets reasoning effort.
type Model is Data:
  Deepseek{}
  Glm{}
  Sol{}
  Opus{}
  Fable{}
  Luna{}

# What the user's message asks for, as the classifier names it.
type Intent is Data:
  Lookup{}
  Investigate{}
  SmallCode{}
  BigCode{}
  Plan{}

# The classifier's answer as the turn begins, against the group's intent-sure threshold.
type Said is Data:
  NoIntent{}
  Unsure{intent: Intent}
  Sure{intent: Intent}

# The model the session's previous turn ran on, if any.
type Session is Data:
  Fresh{}
  On{model: Model}

type Request is Data:
  Inside{model: Model}
  Start{said: Said, session: Session}

type Stays is Data:
  KeepSession{}
  EachTurn{}

type Effort is Data:
  Auto{}
  AsAgent{}

type When is Data:
  When{intent: Intent, use: Model}

# first and rest order the primary models' groups. The first group takes a fresh session's unclaimed turn.
type Group is Data:
  Group{first: Model, rest: List<&2, Model>, rules: List<&2, When>, stays: Stays, effort: Effort}

def router() -> Group:
  Group{
    Sol{},
    [Opus{}, Fable{}, Glm{}, Deepseek{}],
    [When{Plan{}, Fable{}}, When{BigCode{}, Opus{}}, When{Investigate{}, Glm{}}, When{SmallCode{}, Sol{}}, When{Lookup{}, Deepseek{}}],
    KeepSession{},
    Auto{}}

def mini() -> Group:
  Group{Luna{}, [Deepseek{}], [], EachTurn{}, AsAgent{}}

def backups(primary: Model) -> List<&2, Model>:
  match primary:
    case Deepseek{}:
      [Glm{}, Sol{}]
    case Glm{}:
      [Sol{}, Opus{}]
    case Sol{}:
      [Glm{}, Opus{}]
    case Opus{}:
      [Sol{}, Fable{}]
    case Fable{}:
      [Opus{}, Sol{}]
    case Luna{}:
      [Deepseek{}, Sol{}]

# Percent: an intent counts when the classifier is at least this sure.
def intent_sure() -> Nat:
  60n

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
    case Opus{}:
      "claude/claude-opus-5-5"
    case Fable{}:
      "claude/claude-fable-5-2"
    case Luna{}:
      "codex/gpt-6-luna"

def text_of(i: Intent) -> String:
  match i:
    case Lookup{}:
      "A question to answer or information to find, with no code to write: what something means, how code or a tool works, where something is, a status, a fact to look up."
    case Investigate{}:
      "Find out why something fails or behaves wrongly, debug it, design or write a state machine, or research a question that takes several steps to pin down."
    case SmallCode{}:
      "Write or change code for a quick feature or a quick fix, in a few places of code that is already understood."
    case BigCode{}:
      "Write or change code for a complex feature: many files or modules, a design still to settle, a new program, a deep refactor."
    case Plan{}:
      "Plan before any code is written: choose an approach or an architecture, write a plan or a spec, split a project into steps."

def same(a: Intent, b: Intent) -> Bool:
  match a b:
    case Lookup{} Lookup{}:
      True{}
    case Investigate{} Investigate{}:
      True{}
    case SmallCode{} SmallCode{}:
      True{}
    case BigCode{} BigCode{}:
      True{}
    case Plan{} Plan{}:
      True{}
    case _ _:
      False{}

type Found is Data:
  Missing{}
  Found{model: Model}

def choose(hit: Bool, use: Model, later: Found) -> Found:
  match hit:
    case True{}:
      Found{use}
    case False{}:
      later

# The first rule naming the intent: Magpie reads the rules top first.
def find(rules: List<&2, When>, +i: Intent) -> Found:
  match rules:
    case Nil{}:
      Missing{}
    case Con{When{j, use}, rest}:
      choose(same(j, i), use, find(rest, i))

def counted(said: Said, rules: List<&2, When>) -> Found:
  match said:
    case Sure{i}:
      find(rules, i)
    case _:
      Missing{}

# No rule claims the turn: with stays=session the session keeps its model, else routing order takes the first member.
def unclaimed(stays: Stays, session: Session, first: Model) -> Model:
  match stays session:
    case KeepSession{} On{m}:
      m
    case _ _:
      first

def settle(found: Found, stays: Stays, session: Session, first: Model) -> Model:
  match found:
    case Found{m}:
      m
    case Missing{}:
      unclaimed(stays, session, first)

# The model a request goes to first, as `magpie group rule help` describes Magpie's procedure.
def route(g: Group, r: Request) -> Model:
  match g r:
    case Group{first, rest, rules, stays, effort} Inside{m}:
      m
    case Group{first, rest, rules, stays, effort} Start{said, session}:
      settle(counted(said, rules), stays, session, first)
