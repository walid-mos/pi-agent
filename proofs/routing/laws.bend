import Base
import ./policy.bend as Policy

# The routing contract of group/router. Each law rejects a concrete regression or past failure mode observed in
# production logs (the Dec 3 GLM 168k+ affinity trap, mid-turn GLM runaway, DeepSeek compaction costs, <hc> evictions,
# high-reasoning checkpoints, Inco leaking into Write/Review) while keeping GLM available for debug up to 100k/168k.

# --- Pi harness checkpoints stay on the session's active group (reusing its warm prompt cache) and never hit Inco;
# --- other agents' native compactions still route to Mini at low effort.

law checkpoint_keeps_session:
  for target: Policy.Target
  {Policy.route(Policy.router(), Policy.Start{Policy.Checkpoint{}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law checkpoint_never_serves_inco:
  for session: Policy.Session
  {Policy.is_inco(Policy.served_model(Policy.router(), Policy.Start{Policy.Checkpoint{}, session})) == False{} : Bool}

law compact_goes_to_mini_at_low:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.Compact{}, session}) == Policy.Outcome{Policy.Mini{}, Policy.PinLow{}} : Policy.Outcome}

# --- Each non-guarded intent goes to its target group, whatever the session, size, <hc> or effort.

law plan_goes_to_think:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  for high_effort: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Plan{}}, size, has_hc, high_effort}, session}) == Policy.Outcome{Policy.Think{}, Policy.Inherit{}} : Policy.Outcome}

law gen3d_goes_to_3d:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  for high_effort: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Gen3D{}}, size, has_hc, high_effort}, session}) == Policy.Outcome{Policy.ThreeD{}, Policy.Inherit{}} : Policy.Outcome}

law frontend_goes_to_frontend_build:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  for high_effort: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Frontend{}}, size, has_hc, high_effort}, session}) == Policy.Outcome{Policy.FrontendBuild{}, Policy.Inherit{}} : Policy.Outcome}

law build_goes_to_build:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  for high_effort: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.BigCode{}}, size, has_hc, high_effort}, session}) == Policy.Outcome{Policy.Build{}, Policy.Inherit{}} : Policy.Outcome}

law code_review_goes_to_review:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  for high_effort: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.CodeReview{}}, size, has_hc, high_effort}, session}) == Policy.Outcome{Policy.Review{}, Policy.Inherit{}} : Policy.Outcome}

# --- Explicit high+ effort falls into Think before any guarded Inco rule can claim the turn.

law high_effort_unclaimed_goes_to_think:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.NoIntent{}, size, has_hc, True{}}, session}) == Policy.Outcome{Policy.Think{}, Policy.Inherit{}} : Policy.Outcome}

law high_effort_small_code_goes_to_think:
  for session: Policy.Session
  for size: Policy.ContextSize
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.SmallCode{}}, size, has_hc, True{}}, session}) == Policy.Outcome{Policy.Think{}, Policy.Inherit{}} : Policy.Outcome}

# --- Guarded Inco intents: Search (<100k, auto), QuickBuild (<60k, auto), Quick (<40k, low), all without <hc>.

law mid_session_debug_serves_glm:
  for session: Policy.Session
  {Policy.served_model(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Investigate{}}, Policy.Between60kAnd100k{}, False{}, False{}}, session}) == Policy.Glm{} : Policy.Model}

law under_60k_small_code_goes_to_quick_build_auto:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.SmallCode{}}, Policy.Between40kAnd60k{}, False{}, False{}}, session}) == Policy.Outcome{Policy.QuickBuild{}, Policy.Inherit{}} : Policy.Outcome}

law short_user_lookup_goes_to_quick_at_low:
  for session: Policy.Session
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, Policy.Under40k{}, False{}, False{}}, session}) == Policy.Outcome{Policy.Quick{}, Policy.PinLow{}} : Policy.Outcome}

# --- Rejection of guarded Inco intents above their respective thresholds or when <hc> is present.

law hc_search_keeps_session:
  for target: Policy.Target
  for size: Policy.ContextSize
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Investigate{}}, size, True{}, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law hc_small_code_keeps_session:
  for target: Policy.Target
  for size: Policy.ContextSize
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.SmallCode{}}, size, True{}, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law hc_lookup_keeps_session:
  for target: Policy.Target
  for size: Policy.ContextSize
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, size, True{}, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law over_100k_search_keeps_session:
  for target: Policy.Target
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Investigate{}}, Policy.Between100kAnd168k{}, has_hc, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law over_60k_small_code_keeps_session:
  for target: Policy.Target
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.SmallCode{}}, Policy.Between60kAnd100k{}, has_hc, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law over_40k_lookup_keeps_session:
  for target: Policy.Target
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Sure{Policy.Lookup{}}, Policy.Between40kAnd60k{}, has_hc, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

# --- Unclaimed turns (including <hc> notifications) keep the warm session group; fresh unclaimed turns start on Write (Sol).

law no_intent_keeps_session:
  for target: Policy.Target
  for size: Policy.ContextSize
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.NoIntent{}, size, has_hc, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law doubt_keeps_session:
  for intent: Policy.Intent
  for target: Policy.Target
  for size: Policy.ContextSize
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.Unsure{intent}, size, has_hc, False{}}, Policy.On{target}}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law fresh_unclaimed_turn_goes_to_write:
  for size: Policy.ContextSize
  for has_hc: Bool
  {Policy.route(Policy.router(), Policy.Start{Policy.User{Policy.NoIntent{}, size, has_hc, False{}}, Policy.Fresh{}}) == Policy.Outcome{Policy.Write{}, Policy.Inherit{}} : Policy.Outcome}

# --- Tool results stay in their turn's target; the 168k Inco cap keeps debug/quick alive up to 168k and evicts above it.

law tool_result_stays_in_target:
  for target: Policy.Target
  for size: Policy.ContextSize
  {Policy.route(Policy.router(), Policy.Inside{target, size}) == Policy.Outcome{target, Policy.Inherit{}} : Policy.Outcome}

law debug_inside_turn_up_to_168k_keeps_glm:
  {Policy.served_model(Policy.router(), Policy.Inside{Policy.Search{}, Policy.Between100kAnd168k{}}) == Policy.Glm{} : Policy.Model}

law quick_inside_turn_up_to_168k_keeps_deepseek:
  {Policy.served_model(Policy.router(), Policy.Inside{Policy.Quick{}, Policy.Between100kAnd168k{}}) == Policy.Deepseek{} : Policy.Model}

law over_168k_start_never_serves_inco:
  for said: Policy.Said
  for high_effort: Bool
  for session: Policy.Session
  for has_hc: Bool
  {Policy.is_inco(Policy.served_model(Policy.router(), Policy.Start{Policy.User{said, Policy.Over168k{}, has_hc, high_effort}, session})) == False{} : Bool}

law over_168k_inside_turn_never_serves_inco:
  for target: Policy.Target
  {Policy.is_inco(Policy.served_model(Policy.router(), Policy.Inside{target, Policy.Over168k{}})) == False{} : Bool}

law fresh_hc_never_serves_inco:
  for said: Policy.Said
  for high_effort: Bool
  for size: Policy.ContextSize
  {Policy.is_inco(Policy.served_model(Policy.router(), Policy.Start{Policy.User{said, size, True{}, high_effort}, Policy.Fresh{}})) == False{} : Bool}

# --- Table shape, Inco containment, failover order, threshold and auto effort.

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
    case Policy.WhenGuardedIntent{j, lim}:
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
    case Policy.ThreeD{} Policy.ThreeD{}:
      True{}
    case Policy.FrontendBuild{} Policy.FrontendBuild{}:
      True{}
    case Policy.Build{} Policy.Build{}:
      True{}
    case Policy.Think{} Policy.Think{}:
      True{}
    case Policy.Review{} Policy.Review{}:
      True{}
    case Policy.Search{} Policy.Search{}:
      True{}
    case Policy.QuickBuild{} Policy.QuickBuild{}:
      True{}
    case Policy.Quick{} Policy.Quick{}:
      True{}
    case Policy.Mini{} Policy.Mini{}:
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
    case Policy.Astra{} Policy.Astra{}:
      True{}
    case Policy.Sonnet{} Policy.Sonnet{}:
      True{}
    case Policy.Opus{} Policy.Opus{}:
      True{}
    case Policy.Fable{} Policy.Fable{}:
      True{}
    case Policy.Neon{} Policy.Neon{}:
      True{}
    case Policy.Luna{} Policy.Luna{}:
      True{}
    case Policy.Helium{} Policy.Helium{}:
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

def precedes_step(hit_earlier: Bool, hit_later: Bool, later_result: Bool) -> Bool:
  match hit_earlier hit_later:
    case True{} _:
      True{}
    case False{} True{}:
      False{}
    case False{} False{}:
      later_result

def rule_precedes_rule(+cond: Policy.Match, earlier: Policy.Intent, later: Policy.Intent, later_result: Bool) -> Bool:
  precedes_step(match_names_intent(cond, earlier), match_names_intent(cond, later), later_result)

def rule_precedes(rules: List<&2, Policy.Rule>, +earlier: Policy.Intent, +later: Policy.Intent) -> Bool:
  match rules:
    case Nil{}:
      False{}
    case Con{Policy.Rule{cond, use, effort}, rest}:
      rule_precedes_rule(cond, earlier, later, rule_precedes(rest, earlier, later))

law gen3d_precedes_frontend_and_build:
  {Bool.and(
    rule_precedes(rules_of(Policy.router()), Policy.Gen3D{}, Policy.Frontend{}),
    rule_precedes(rules_of(Policy.router()), Policy.Gen3D{}, Policy.BigCode{})) == True{} : Bool}

law every_target_is_a_member_once:
  for target: Policy.Target
  {members_naming(members_of(Policy.router()), target) == 1n : Nat}

def distinct_three(+primary: Policy.Model, +a: Policy.Model, +b: Policy.Model) -> Bool:
  Bool.not(Bool.or(same_model(primary, a), Bool.or(same_model(primary, b), same_model(a, b))))

def valid_backups(t: Policy.Target, primary: Policy.Model, backups: List<&2, Policy.Model>) -> Bool:
  match t backups:
    case Policy.Mini{} Con{a, Nil{}}:
      Bool.not(same_model(primary, a))
    case _ Con{a, Con{b, Nil{}}}:
      distinct_three(primary, a, b)
    case _ _:
      False{}

law every_target_has_valid_distinct_backups:
  for target: Policy.Target
  {valid_backups(target, Policy.primary_of(target), Policy.backups_of(target)) == True{} : Bool}

def has_any_inco(ms: List<&2, Policy.Model>) -> Bool:
  match ms:
    case Nil{}:
      False{}
    case Con{m, rest}:
      Bool.or(Policy.is_inco(m), has_any_inco(rest))

def is_inco_group(t: Policy.Target) -> Bool:
  match t:
    case Policy.Search{}:
      True{}
    case Policy.QuickBuild{}:
      True{}
    case Policy.Quick{}:
      True{}
    case _:
      False{}

law non_inco_targets_contain_no_inco:
  for target: Policy.Target
  {Bool.or(is_inco_group(target), Bool.not(has_any_inco(Policy.members_of_target(target)))) == True{} : Bool}

def first_backup(backups: List<&2, Policy.Model>) -> Policy.Model:
  match backups:
    case Con{a, rest}:
      a
    case Nil{}:
      Policy.Deepseek{}

law write_uses_sol_then_opus:
  {Bool.and(same_model(Policy.primary_of(Policy.Write{}), Policy.Sol{}), same_model(first_backup(Policy.backups_of(Policy.Write{})), Policy.Opus{})) == True{} : Bool}

law three_d_uses_astra_opus_then_neon:
  {Policy.members_of_target(Policy.ThreeD{}) == [Policy.Astra{}, Policy.Opus{}, Policy.Neon{}] : List<&2, Policy.Model>}

law three_d_pins_neon_high:
  {Bool.and(
    String.eq(Policy.member_suffix(Policy.ThreeD{}, Policy.Neon{}), ":high"),
    Bool.and(
      String.eq(Policy.member_suffix(Policy.ThreeD{}, Policy.Astra{}), ""),
      String.eq(Policy.member_suffix(Policy.ThreeD{}, Policy.Opus{}), ""))) == True{} : Bool}

law frontend_build_uses_opus_then_neon:
  {Bool.and(same_model(Policy.primary_of(Policy.FrontendBuild{}), Policy.Opus{}), same_model(first_backup(Policy.backups_of(Policy.FrontendBuild{})), Policy.Neon{})) == True{} : Bool}

law build_uses_neon_then_sol:
  {Bool.and(same_model(Policy.primary_of(Policy.Build{}), Policy.Neon{}), same_model(first_backup(Policy.backups_of(Policy.Build{})), Policy.Sol{})) == True{} : Bool}

law review_uses_sol_then_opus:
  {Bool.and(same_model(Policy.primary_of(Policy.Review{}), Policy.Sol{}), same_model(first_backup(Policy.backups_of(Policy.Review{})), Policy.Opus{})) == True{} : Bool}

law quick_build_uses_glm_then_sonnet:
  {Bool.and(same_model(Policy.primary_of(Policy.QuickBuild{}), Policy.Glm{}), same_model(first_backup(Policy.backups_of(Policy.QuickBuild{})), Policy.Sonnet{})) == True{} : Bool}

law search_uses_glm_then_sol:
  {Bool.and(same_model(Policy.primary_of(Policy.Search{}), Policy.Glm{}), same_model(first_backup(Policy.backups_of(Policy.Search{})), Policy.Sol{})) == True{} : Bool}

# --- Every target group keeps at least two distinct non-Inco providers (Codex, Claude, Agy) so a single
# --- subscription exhaustion (such as the Dec 19 Codex 100% outage on group/quick) cannot take a group down
# --- while Inco is disabled.

def is_codex(m: Policy.Model) -> Bool:
  match m:
    case Policy.Sol{}:
      True{}
    case Policy.Astra{}:
      True{}
    case Policy.Luna{}:
      True{}
    case _:
      False{}

def is_claude(m: Policy.Model) -> Bool:
  match m:
    case Policy.Sonnet{}:
      True{}
    case Policy.Opus{}:
      True{}
    case Policy.Fable{}:
      True{}
    case _:
      False{}

def is_agy(m: Policy.Model) -> Bool:
  match m:
    case Policy.Neon{}:
      True{}
    case Policy.Helium{}:
      True{}
    case _:
      False{}

def has_codex(ms: List<&2, Policy.Model>) -> Bool:
  match ms:
    case Nil{}:
      False{}
    case Con{m, rest}:
      Bool.or(is_codex(m), has_codex(rest))

def has_claude(ms: List<&2, Policy.Model>) -> Bool:
  match ms:
    case Nil{}:
      False{}
    case Con{m, rest}:
      Bool.or(is_claude(m), has_claude(rest))

def has_agy(ms: List<&2, Policy.Model>) -> Bool:
  match ms:
    case Nil{}:
      False{}
    case Con{m, rest}:
      Bool.or(is_agy(m), has_agy(rest))

def at_least_two(a: Bool, b: Bool, c: Bool) -> Bool:
  match a b c:
    case True{} True{} _:
      True{}
    case True{} False{} True{}:
      True{}
    case False{} True{} True{}:
      True{}
    case _ _ _:
      False{}

def target_has_two_non_inco_providers(+t: Policy.Target) -> Bool:
  at_least_two(
    has_codex(Policy.members_of_target(t)),
    has_claude(Policy.members_of_target(t)),
    has_agy(Policy.members_of_target(t)))

law every_target_survives_single_provider_outage:
  for target: Policy.Target
  {target_has_two_non_inco_providers(target) == True{} : Bool}

law quick_uses_deepseek_then_helium:
  {Bool.and(same_model(Policy.primary_of(Policy.Quick{}), Policy.Deepseek{}), same_model(first_backup(Policy.backups_of(Policy.Quick{})), Policy.Helium{})) == True{} : Bool}

law mini_uses_luna_then_helium:
  {Policy.members_of_target(Policy.Mini{}) == [Policy.Luna{}, Policy.Helium{}] : List<&2, Policy.Model>}

law magpie_picks_the_reasoning:
  {effort_of(Policy.router()) == Policy.Auto{} : Policy.Effort}

law intent_sure_is_50:
  {Policy.intent_sure() == 50n : Nat}

# --- Standalone group/orchestrate: Neon-only at high effort with no fallback, and excluded from group/router.

def targets_have_group_id(targets: List<&2, Policy.Target>, +id: String) -> Bool:
  match targets:
    case Nil{}:
      False{}
    case Con{t, rest}:
      Bool.or(String.eq(Policy.group_id_of(t), id), targets_have_group_id(rest, id))

def rules_use_group_id(rules: List<&2, Policy.Rule>, +id: String) -> Bool:
  match rules:
    case Nil{}:
      False{}
    case Con{Policy.Rule{cond, use, effort}, rest}:
      Bool.or(String.eq(Policy.group_id_of(use), id), rules_use_group_id(rest, id))

def is_neon_only(ms: List<&2, Policy.Model>) -> Bool:
  match ms:
    case Con{Policy.Neon{}, Nil{}}:
      True{}
    case _:
      False{}

law orchestrate_is_neon_only_high_no_fallback:
  {Bool.and(
    is_neon_only(Policy.orchestrate_members()),
    String.eq(Policy.orchestrate_member_suffix(Policy.Neon{}), ":high")) == True{} : Bool}

law orchestrate_excluded_from_router_targets:
  for target: Policy.Target
  {String.eq(Policy.group_id_of(target), Policy.orchestrate_group_id()) == False{} : Bool}

law orchestrate_excluded_from_router_members_and_rules:
  {Bool.or(
    String.eq(Policy.orchestrate_group_id(), "router"),
    Bool.or(
      targets_have_group_id(members_of(Policy.router()), Policy.orchestrate_group_id()),
      rules_use_group_id(rules_of(Policy.router()), Policy.orchestrate_group_id()))) == False{} : Bool}
