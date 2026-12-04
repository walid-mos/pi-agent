import Base
import ./policy.bend as Policy
import ./laws.bend as Laws

def Laws.checkpoint_goes_to_mini_at_low(session):
  {==}

def Laws.compact_goes_to_mini_at_low(session):
  {==}

def Laws.plan_goes_to_think(session, size, has_hc, high_effort):
  {==}

def Laws.frontend_goes_to_frontend_build(session, size, has_hc, high_effort):
  {==}

def Laws.build_goes_to_build(session, size, has_hc, high_effort):
  {==}

def Laws.code_review_goes_to_review(session, size, has_hc, high_effort):
  {==}

def Laws.high_effort_unclaimed_goes_to_think(session, size, has_hc):
  {==}

def Laws.high_effort_small_code_goes_to_think(session, size, has_hc):
  {==}

def Laws.short_user_search_goes_to_search(session):
  {==}

def Laws.short_user_small_code_goes_to_quick_build_at_low(session):
  {==}

def Laws.short_user_lookup_goes_to_quick_at_low(session):
  {==}

def Laws.hc_small_code_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd45k{}:
      {==}
    case Policy.Over45k{}:
      {==}

def Laws.hc_search_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd45k{}:
      {==}
    case Policy.Over45k{}:
      {==}

def Laws.hc_lookup_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd45k{}:
      {==}
    case Policy.Over45k{}:
      {==}

def Laws.over_40k_small_code_keeps_session(target, has_hc):
  {==}

def Laws.over_40k_search_keeps_session(target, has_hc):
  {==}

def Laws.over_40k_lookup_keeps_session(target, has_hc):
  {==}

def Laws.no_intent_keeps_session(target, size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd45k{} True{}:
      {==}
    case Policy.Between40kAnd45k{} False{}:
      {==}
    case Policy.Over45k{} True{}:
      {==}
    case Policy.Over45k{} False{}:
      {==}

def Laws.doubt_keeps_session(intent, target, size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd45k{} True{}:
      {==}
    case Policy.Between40kAnd45k{} False{}:
      {==}
    case Policy.Over45k{} True{}:
      {==}
    case Policy.Over45k{} False{}:
      {==}

def Laws.fresh_unclaimed_turn_goes_to_write(size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd45k{} True{}:
      {==}
    case Policy.Between40kAnd45k{} False{}:
      {==}
    case Policy.Over45k{} True{}:
      {==}
    case Policy.Over45k{} False{}:
      {==}

def Laws.tool_result_stays_in_target(target, size):
  {==}

def Laws.over_45k_start_never_serves_inco(said, high_effort, session, has_hc):
  match said:
    case Policy.NoIntent{}:
      match high_effort:
        case True{}:
          {==}
        case False{}:
          match session:
            case Policy.Fresh{}:
              {==}
            case Policy.On{t}:
              match t:
                case Policy.Write{}:
                  {==}
                case Policy.FrontendBuild{}:
                  {==}
                case Policy.Build{}:
                  {==}
                case Policy.Think{}:
                  {==}
                case Policy.Review{}:
                  {==}
                case Policy.Search{}:
                  {==}
                case Policy.QuickBuild{}:
                  {==}
                case Policy.Quick{}:
                  {==}
                case Policy.Mini{}:
                  {==}
    case Policy.Unsure{i}:
      match high_effort:
        case True{}:
          {==}
        case False{}:
          match session:
            case Policy.Fresh{}:
              {==}
            case Policy.On{t}:
              match t:
                case Policy.Write{}:
                  {==}
                case Policy.FrontendBuild{}:
                  {==}
                case Policy.Build{}:
                  {==}
                case Policy.Think{}:
                  {==}
                case Policy.Review{}:
                  {==}
                case Policy.Search{}:
                  {==}
                case Policy.QuickBuild{}:
                  {==}
                case Policy.Quick{}:
                  {==}
                case Policy.Mini{}:
                  {==}
    case Policy.Sure{i}:
      match i:
        case Policy.Plan{}:
          {==}
        case Policy.Frontend{}:
          {==}
        case Policy.BigCode{}:
          {==}
        case Policy.CodeReview{}:
          {==}
        case Policy.Investigate{}:
          match high_effort:
            case True{}:
              {==}
            case False{}:
              match session:
                case Policy.Fresh{}:
                  {==}
                case Policy.On{t}:
                  match t:
                    case Policy.Write{}:
                      {==}
                    case Policy.FrontendBuild{}:
                      {==}
                    case Policy.Build{}:
                      {==}
                    case Policy.Think{}:
                      {==}
                    case Policy.Review{}:
                      {==}
                    case Policy.Search{}:
                      {==}
                    case Policy.QuickBuild{}:
                      {==}
                    case Policy.Quick{}:
                      {==}
                    case Policy.Mini{}:
                      {==}
        case Policy.SmallCode{}:
          match high_effort:
            case True{}:
              {==}
            case False{}:
              match session:
                case Policy.Fresh{}:
                  {==}
                case Policy.On{t}:
                  match t:
                    case Policy.Write{}:
                      {==}
                    case Policy.FrontendBuild{}:
                      {==}
                    case Policy.Build{}:
                      {==}
                    case Policy.Think{}:
                      {==}
                    case Policy.Review{}:
                      {==}
                    case Policy.Search{}:
                      {==}
                    case Policy.QuickBuild{}:
                      {==}
                    case Policy.Quick{}:
                      {==}
                    case Policy.Mini{}:
                      {==}
        case Policy.Lookup{}:
          match high_effort:
            case True{}:
              {==}
            case False{}:
              match session:
                case Policy.Fresh{}:
                  {==}
                case Policy.On{t}:
                  match t:
                    case Policy.Write{}:
                      {==}
                    case Policy.FrontendBuild{}:
                      {==}
                    case Policy.Build{}:
                      {==}
                    case Policy.Think{}:
                      {==}
                    case Policy.Review{}:
                      {==}
                    case Policy.Search{}:
                      {==}
                    case Policy.QuickBuild{}:
                      {==}
                    case Policy.Quick{}:
                      {==}
                    case Policy.Mini{}:
                      {==}

def Laws.over_45k_inside_turn_never_serves_inco(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.FrontendBuild{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.QuickBuild{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.Mini{}:
      {==}

def Laws.fresh_hc_never_serves_inco(said, high_effort, size):
  match said:
    case Policy.NoIntent{}:
      match high_effort size:
        case True{} Policy.Under40k{}:
          {==}
        case True{} Policy.Between40kAnd45k{}:
          {==}
        case True{} Policy.Over45k{}:
          {==}
        case False{} Policy.Under40k{}:
          {==}
        case False{} Policy.Between40kAnd45k{}:
          {==}
        case False{} Policy.Over45k{}:
          {==}
    case Policy.Unsure{i}:
      match high_effort size:
        case True{} Policy.Under40k{}:
          {==}
        case True{} Policy.Between40kAnd45k{}:
          {==}
        case True{} Policy.Over45k{}:
          {==}
        case False{} Policy.Under40k{}:
          {==}
        case False{} Policy.Between40kAnd45k{}:
          {==}
        case False{} Policy.Over45k{}:
          {==}
    case Policy.Sure{i}:
      match i:
        case Policy.Plan{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd45k{}:
              {==}
            case Policy.Over45k{}:
              {==}
        case Policy.Frontend{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd45k{}:
              {==}
            case Policy.Over45k{}:
              {==}
        case Policy.BigCode{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd45k{}:
              {==}
            case Policy.Over45k{}:
              {==}
        case Policy.CodeReview{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd45k{}:
              {==}
            case Policy.Over45k{}:
              {==}
        case Policy.Investigate{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd45k{}:
              {==}
            case True{} Policy.Over45k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd45k{}:
              {==}
            case False{} Policy.Over45k{}:
              {==}
        case Policy.SmallCode{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd45k{}:
              {==}
            case True{} Policy.Over45k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd45k{}:
              {==}
            case False{} Policy.Over45k{}:
              {==}
        case Policy.Lookup{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd45k{}:
              {==}
            case True{} Policy.Over45k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd45k{}:
              {==}
            case False{} Policy.Over45k{}:
              {==}

def Laws.one_rule_per_intent(intent):
  match intent:
    case Policy.Plan{}:
      {==}
    case Policy.Frontend{}:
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
    case Policy.FrontendBuild{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.QuickBuild{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.Mini{}:
      {==}

def Laws.every_target_has_valid_distinct_backups(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.FrontendBuild{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.QuickBuild{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.Mini{}:
      {==}

def Laws.non_inco_targets_contain_no_inco(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.FrontendBuild{}:
      {==}
    case Policy.Build{}:
      {==}
    case Policy.Think{}:
      {==}
    case Policy.Review{}:
      {==}
    case Policy.Search{}:
      {==}
    case Policy.QuickBuild{}:
      {==}
    case Policy.Quick{}:
      {==}
    case Policy.Mini{}:
      {==}

def Laws.write_uses_sol_then_opus():
  {==}

def Laws.frontend_build_uses_opus_then_neon():
  {==}

def Laws.build_uses_neon_then_sol():
  {==}

def Laws.review_uses_sol_then_opus():
  {==}

def Laws.quick_build_uses_glm_then_sonnet():
  {==}

def Laws.search_uses_glm_then_sol():
  {==}

def Laws.mini_uses_luna_then_hydrogen():
  {==}

def Laws.magpie_picks_the_reasoning():
  {==}

def Laws.intent_sure_is_50():
  {==}
