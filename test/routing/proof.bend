import Base
import ./policy.bend as Policy
import ./laws.bend as Laws

def Laws.lookup_goes_to_deepseek(session):
  {==}

def Laws.investigation_goes_to_glm(session):
  {==}

def Laws.small_code_goes_to_sol(session):
  {==}

def Laws.big_code_goes_to_opus(session):
  {==}

def Laws.planning_goes_to_fable(session):
  {==}

def Laws.no_intent_keeps_the_session_model(model):
  {==}

def Laws.doubt_keeps_the_session_model(intent, model):
  {==}

def Laws.fresh_unclaimed_turn_goes_to_sol():
  {==}

def Laws.tool_result_stays(model):
  {==}

def Laws.one_rule_per_intent(intent):
  match intent:
    case Policy.Lookup{}:
      {==}
    case Policy.Investigate{}:
      {==}
    case Policy.SmallCode{}:
      {==}
    case Policy.BigCode{}:
      {==}
    case Policy.Plan{}:
      {==}

def Laws.every_router_model_in_one_group(model):
  match model:
    case Policy.Deepseek{}:
      {==}
    case Policy.Glm{}:
      {==}
    case Policy.Sol{}:
      {==}
    case Policy.Opus{}:
      {==}
    case Policy.Fable{}:
      {==}
    case Policy.Luna{}:
      {==}

def Laws.every_primary_has_two_distinct_backups(primary):
  match primary:
    case Policy.Deepseek{}:
      {==}
    case Policy.Glm{}:
      {==}
    case Policy.Sol{}:
      {==}
    case Policy.Opus{}:
      {==}
    case Policy.Fable{}:
      {==}
    case Policy.Luna{}:
      {==}

def Laws.magpie_picks_the_reasoning():
  {==}
