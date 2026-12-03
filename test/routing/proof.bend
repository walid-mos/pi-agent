import Base
import ./policy.bend as Policy
import ./laws.bend as Laws

def Laws.checkpoint_goes_to_quick_at_low(session):
  {==}

def Laws.compact_goes_to_quick_at_low(session):
  {==}

def Laws.plan_goes_to_think(session, under_40k, has_hc):
  {==}

def Laws.build_goes_to_build(session, under_40k, has_hc):
  {==}

def Laws.code_review_goes_to_review(session, under_40k, has_hc):
  {==}

def Laws.search_goes_to_search(session, under_40k, has_hc):
  {==}

def Laws.small_code_goes_to_quick_build(session, under_40k, has_hc):
  {==}

def Laws.short_user_lookup_goes_to_quick_at_low(session):
  {==}

def Laws.long_session_lookup_keeps_session(target, has_hc):
  {==}

def Laws.hc_lookup_keeps_session(target, under_40k):
  match under_40k:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.no_intent_keeps_session(target, under_40k, has_hc):
  match under_40k has_hc:
    case True{} True{}:
      {==}
    case True{} False{}:
      {==}
    case False{} True{}:
      {==}
    case False{} False{}:
      {==}

def Laws.doubt_keeps_session(intent, target, under_40k, has_hc):
  match under_40k has_hc:
    case True{} True{}:
      {==}
    case True{} False{}:
      {==}
    case False{} True{}:
      {==}
    case False{} False{}:
      {==}

def Laws.fresh_unclaimed_turn_goes_to_write(under_40k, has_hc):
  match under_40k has_hc:
    case True{} True{}:
      {==}
    case True{} False{}:
      {==}
    case False{} True{}:
      {==}
    case False{} False{}:
      {==}

def Laws.tool_result_stays(target):
  {==}

def Laws.one_rule_per_intent(intent):
  match intent:
    case Policy.Plan{}:
      {==}
    case Policy.BigCode{}:
      {==}
    case Policy.CodeReview{}:
      {==}
    case Policy.Investigate{}:
      {==}
    case Policy.SmallCode{}:
      {==}
    case Policy.Lookup{}:
      {==}

def Laws.every_target_is_a_member_once(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.QuickBuild{}:
      {==}

def Laws.every_target_has_two_distinct_backups(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.QuickBuild{}:
      {==}

def Laws.write_uses_sol_and_fails_over_to_glm_first():
  {==}

def Laws.quick_build_uses_glm_and_fails_over_to_sonnet_first():
  {==}

def Laws.review_uses_sol_and_fails_over_to_opus_first():
  {==}

def Laws.search_uses_glm():
  {==}

def Laws.mini_uses_luna_then_hydrogen():
  {==}

def Laws.magpie_picks_the_reasoning():
  {==}

def Laws.intent_sure_is_45():
  {==}
