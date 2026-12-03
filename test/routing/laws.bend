import Base
import ./policy.bend as Policy

# The routing contract of group/router. Each law rejects a concrete regression or past failure mode observed in
# production logs (the DeepSeek session-affinity trap, <hc> evictions, high-reasoning checkpoints, Inco failovers).

# --- Harness checkpoints and compactions go to Quick at low effort, never calling the classifier or burning high reasoning.

law checkpoint_goes_to_quick_at_low:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Checkpoint{}, session}) == Policy.Outcome{Policy.Quick{}, Policy.PinLow{}} : Policy.Outcome}

law compact_goes_to_quick_at_low:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Compact{}, session}) == Policy.Outcome{Policy.Quick{}, Policy.PinLow{}} : Policy.Outcome}

# --- Each non-guarded intent goes to its target group with the right effort policy, whatever the session was on.

law plan_goes_to_think:
  for session: Policy.Session
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Plan{}}, under_40k, has_hc}, session}) == Policy.Outcome{Policy.Think{}, Policy.Inherit{}} : Policy.Outcome}

law build_goes_to_build:
  for session: Policy.Session
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.BigCode{}}, under_40k, has_hc}, session}) == Policy.Outcome{Policy.Build{}, Policy.Inherit{}} : Policy.Outcome}

law code_review_goes_to_review:
  for session: Policy.Session
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.CodeReview{}}, under_40k, has_hc}, session}) == Policy.Outcome{Policy.Review{}, Policy.Inherit{}} : Policy.Outcome}

law search_goes_to_search:
  for session: Policy.Session
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Investigate{}}, under_40k, has_hc}, session}) == Policy.Outcome{Policy.Search{}, Policy.Inherit{}} : Policy.Outcome}

law small_code_goes_to_quick_build:
  for session: Policy.Session
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.SmallCode{}}, under_40k, has_hc}, session}) == Policy.Outcome{Policy.QuickBuild{}, Policy.Inherit{}} : Policy.Outcome}

# --- Lookup acceptance AND rejection: short non-<hc> questions go to Quick at low effort; long sessions (>= 40k)
# and <hc> notifications stay on the session's warm model instead of busting cache onto DeepSeek.

law short_user_lookup_goes_to_quick_at_low:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, True{}, False{}}, session}) == Policy.Outcome{Policy.Quick{}, Policy.PinLow{}} : Policy.Outcome}

law long_session_lookup_keeps_session:
  for target: Policy.Target
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, False{}, has_hc}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law hc_lookup_keeps_session:
  for target: Policy.Target
  for under_40k: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, under_40k, True{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

# --- Unclaimed turns keep the session's group; fresh unclaimed turns start on Write (Sol).

law no_intent_keeps_session:
  for target: Policy.Target
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.NoIntent{}, under_40k, has_hc}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law doubt_keeps_session:
  for intent: Policy.Intent
  for target: Policy.Target
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Unsure{intent}, under_40k, has_hc}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law fresh_unclaimed_turn_goes_to_write:
  for under_40k: Bool
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.NoIntent{}, under_40k, has_hc}, Policy.Fresh{}}) == Policy.Outcome{Policy.Write{}, Policy.Inherit{}} : Policy.Outcome}

# --- A tool result inside a turn never moves the turn to another group.

law tool_result_stays:
  for target: Policy.Target
  {Policy.route(Policy.router(), Policy.Inside{target}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

# --- Table shape, failover order (subscriptions before Inco on Write and Review), threshold and auto effort.

def count_if(hit: Bool, n: Nat) -> Nat:
  match hit:
    case True{}:
      1n+n
    case False{}:
      n

def match_names_intent(cond: Policy.Match, i: Policy.Intent) -> Bool:
  match cond:
    case Policy.WhenIntent{j}:
      Policy.same_intent(j, i)
    case Policy.WhenShortUserIntent{j}:
      Policy.same_intent(j, i)
    case _:
      False{}

def rules_naming(rules: List<&2, Policy.Rule>, +i: Policy.Intent) -> Nat:
  match rules:
    case Nil{}:
      0n
    case Con{Policy.Rule{cond, use, effort}, rest}:
      count_if(match_names_intent(cond, i), rules_naming(rest, i))

def same_target(a: Policy.Target, b: Policy.Target) -> Bool:
  match a b:
    case Policy.Write{} Policy.Write{}:
      True{}
    case Policy.Build{} Policy.Build{}:
      True{}
    case Policy.Think{} Policy.Think{}:
      True{}
    case Policy.Review{} Policy.Review{}:
      True{}
    case Policy.Search{} Policy.Search{}:
      True{}
    case Policy.Quick{} Policy.Quick{}:
      True{}
    case Policy.QuickBuild{} Policy.QuickBuild{}:
      True{}
    case _ _:
      False{}

def same_model(a: Policy.Model, b: Policy.Model) -> Bool:
  match a b:
    case Policy.Deepseek{} Policy.Deepseek{}:
      True{}
    case Policy.Glm{} Policy.Glm{}:
      True{}
    case Policy.Sol{} Policy.Sol{}:
      True{}
    case Policy.Sonnet{} Policy.Sonnet{}:
      True{}
    case Policy.Opus{} Policy.Opus{}:
      True{}
    case Policy.Fable{} Policy.Fable{}:
      True{}
    case Policy.Luna{} Policy.Luna{}:
      True{}
    case Policy.Hydrogen{} Policy.Hydrogen{}:
      True{}
    case _ _:
      False{}

def members_naming(targets: List<&2, Policy.Target>, +t: Policy.Target) -> Nat:
  match targets:
    case Nil{}:
      0n
    case Con{h, rest}:
      count_if(same_target(h, t), members_naming(rest, t))

def rules_of(r: Policy.Router) -> List<&2, Policy.Rule>:
  match r:
    case Policy.Router{first, rest, rules, stays, effort}:
      rules

def members_of(r: Policy.Router) -> List<&2, Policy.Target>:
  match r:
    case Policy.Router{first, rest, rules, stays, effort}:
      first <> rest

def effort_of(r: Policy.Router) -> Policy.Effort:
  match r:
    case Policy.Router{first, rest, rules, stays, effort}:
      effort

law one_rule_per_intent:
  for intent: Policy.Intent
  {rules_naming(rules_of(Policy.router()), intent) == 1n : Nat}

law every_target_is_a_member_once:
  for target: Policy.Target
  {members_naming(members_of(Policy.router()), target) == 1n : Nat}

def distinct_models(+primary: Policy.Model, +a: Policy.Model, +b: Policy.Model) -> Bool:
  Bool.not(Bool.or(same_model(primary, a), Bool.or(same_model(primary, b), same_model(a, b))))

def has_two_distinct_backups(primary: Policy.Model, backups: List<&2, Policy.Model>) -> Bool:
  match backups:
    case Con{a, Con{b, Nil{}}}:
      distinct_models(primary, a, b)
    case _:
      False{}

law every_target_has_two_distinct_backups:
  for target: Policy.Target
  {has_two_distinct_backups(Policy.primary_of(target), Policy.backups_of(target)) == True{} : Bool}

def first_backup(backups: List<&2, Policy.Model>) -> Policy.Model:
  match backups:
    case Con{a, rest}:
      a
    case Nil{}:
      Policy.Deepseek{}

law write_uses_sol_and_fails_over_to_glm_first:
  {Bool.and(same_model(Policy.primary_of(Policy.Write{}), Policy.Sol{}), same_model(first_backup(Policy.backups_of(Policy.Write{})), Policy.Glm{})) == True{} : Bool}

law quick_build_uses_glm_and_fails_over_to_sonnet_first:
  {Bool.and(same_model(Policy.primary_of(Policy.QuickBuild{}), Policy.Glm{}), same_model(first_backup(Policy.backups_of(Policy.QuickBuild{})), Policy.Sonnet{})) == True{} : Bool}

law review_uses_sol_and_fails_over_to_opus_first:
  {Bool.and(same_model(Policy.primary_of(Policy.Review{}), Policy.Sol{}), same_model(first_backup(Policy.backups_of(Policy.Review{})), Policy.Opus{})) == True{} : Bool}

law search_uses_glm:
  {Policy.primary_of(Policy.Search{}) == Policy.Glm{} : Policy.Model}

law mini_uses_luna_then_hydrogen:
  {Policy.mini_members() == [Policy.Luna{}, Policy.Hydrogen{}] : List<&2, Policy.Model>}

law magpie_picks_the_reasoning:
  {effort_of(Policy.router()) == Policy.Auto{} : Policy.Effort}

law intent_sure_is_45:
  {Policy.intent_sure() == 45n : Nat}
