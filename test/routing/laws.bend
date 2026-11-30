import Base
import ./policy.bend as Policy

# The routing of group/router, the only model Pi uses. Each law below rejects a rule set we had or could write by
# mistake; together they fix where every new turn goes, so a set that sends everything to one model fails them.

# --- Each intent the classifier is sure of goes to its model, whatever the session was on.

law lookup_goes_to_deepseek:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Sure{Policy.Lookup{}}, session}) == Policy.Deepseek{} : Policy.Model}

law investigation_goes_to_glm:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Sure{Policy.Investigate{}}, session}) == Policy.Glm{} : Policy.Model}

law small_code_goes_to_sol:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Sure{Policy.SmallCode{}}, session}) == Policy.Sol{} : Policy.Model}

law big_code_goes_to_opus:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Sure{Policy.BigCode{}}, session}) == Policy.Opus{} : Policy.Model}

law planning_goes_to_fable:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Sure{Policy.Plan{}}, session}) == Policy.Fable{} : Policy.Model}

# --- A turn no intent claims keeps the session's model: "ok vas-y" after a plan stays where the work is.
# Rejects a catch-all rule (the old router's R7 sent such turns to one group whatever the session was on).

law no_intent_keeps_the_session_model:
  for model: Policy.Model
  {Policy.route(Policy.router(), Policy.Start{Policy.NoIntent{}, Policy.On{model}}) == model : Policy.Model}

law doubt_keeps_the_session_model:
  for intent: Policy.Intent
  for model: Policy.Model
  {Policy.route(Policy.router(), Policy.Start{Policy.Unsure{intent}, Policy.On{model}}) == model : Policy.Model}

law fresh_unclaimed_turn_goes_to_sol:
  {Policy.route(Policy.router(), Policy.Start{Policy.NoIntent{}, Policy.Fresh{}}) == Policy.Sol{} : Policy.Model}

# --- A tool result never moves the turn to another model.

law tool_result_stays:
  for model: Policy.Model
  {Policy.route(Policy.router(), Policy.Inside{model}) == model : Policy.Model}

# --- The table's shape: one rule per intent (no dead rule, no intent with two outcomes), every model a member once,
# and the reasoning level left to Magpie.

def count_if(hit: Bool, n: Nat) -> Nat:
  match hit:
    case True{}:
      1n+n
    case False{}:
      n

def rules_naming(rules: List<&2, Policy.When>, +i: Policy.Intent) -> Nat:
  match rules:
    case Nil{}:
      0n
    case Con{Policy.When{j, use}, rest}:
      count_if(Policy.same(j, i), rules_naming(rest, i))

def same_model(a: Policy.Model, b: Policy.Model) -> Bool:
  match a b:
    case Policy.Deepseek{} Policy.Deepseek{}:
      True{}
    case Policy.Glm{} Policy.Glm{}:
      True{}
    case Policy.Sol{} Policy.Sol{}:
      True{}
    case Policy.Opus{} Policy.Opus{}:
      True{}
    case Policy.Fable{} Policy.Fable{}:
      True{}
    case Policy.Luna{} Policy.Luna{}:
      True{}
    case _ _:
      False{}

def members_naming(models: List<&2, Policy.Model>, +m: Policy.Model) -> Nat:
  match models:
    case Nil{}:
      0n
    case Con{h, rest}:
      count_if(same_model(h, m), members_naming(rest, m))

def rules_of(g: Policy.Group) -> List<&2, Policy.When>:
  match g:
    case Policy.Group{first, rest, rules, stays, effort}:
      rules

def members_of(g: Policy.Group) -> List<&2, Policy.Model>:
  match g:
    case Policy.Group{first, rest, rules, stays, effort}:
      first <> rest

def effort_of(g: Policy.Group) -> Policy.Effort:
  match g:
    case Policy.Group{first, rest, rules, stays, effort}:
      effort

law one_rule_per_intent:
  for intent: Policy.Intent
  {rules_naming(rules_of(Policy.router()), intent) == 1n : Nat}

# Per intent group, and once for Luna, which serves `mini` alone.
def expected_members(model: Policy.Model) -> Nat:
  match model:
    case Policy.Luna{}:
      0n
    case _:
      1n

law every_router_model_in_one_group:
  for model: Policy.Model
  {members_naming(members_of(Policy.router()), model) == expected_members(model) : Nat}

def distinct_models(+primary: Policy.Model, +a: Policy.Model, +b: Policy.Model) -> Bool:
  Bool.not(Bool.or(same_model(primary, a), Bool.or(same_model(primary, b), same_model(a, b))))

def has_distinct_backups(primary: Policy.Model, backups: List<&2, Policy.Model>) -> Bool:
  match backups:
    case Con{a, Con{b, Nil{}}}:
      distinct_models(primary, a, b)
    case _:
      False{}

law every_primary_has_two_distinct_backups:
  for primary: Policy.Model
  {has_distinct_backups(primary, Policy.backups(primary)) == True{} : Bool}

law magpie_picks_the_reasoning:
  {effort_of(Policy.router()) == Policy.Auto{} : Policy.Effort}
