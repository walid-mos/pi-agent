import Base
import ./policy.bend as Policy
import ./laws.bend as Laws

def Laws.checkpoint_keeps_session(target):
  {==}

def Laws.checkpoint_never_serves_inco(session):
  match session:
    case Policy.Fresh{}:
      {==}
    case Policy.On{target}:
      match target:
        case Policy.Write{}:
          {==}
        case Policy.ThreeD{}:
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

def Laws.compact_goes_to_mini_at_low(session):
  {==}

def Laws.plan_goes_to_think(session, size, has_hc, high_effort):
  {==}

def Laws.gen3d_goes_to_3d(session, size, has_hc, high_effort):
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

def Laws.mid_session_debug_serves_glm(session):
  {==}

def Laws.under_60k_small_code_goes_to_quick_build_auto(session):
  {==}

def Laws.short_user_lookup_goes_to_quick_at_low(session):
  {==}

def Laws.hc_search_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd60k{}:
      {==}
    case Policy.Between60kAnd100k{}:
      {==}
    case Policy.Between100kAnd168k{}:
      {==}
    case Policy.Over168k{}:
      {==}

def Laws.hc_small_code_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd60k{}:
      {==}
    case Policy.Between60kAnd100k{}:
      {==}
    case Policy.Between100kAnd168k{}:
      {==}
    case Policy.Over168k{}:
      {==}

def Laws.hc_lookup_keeps_session(target, size):
  match size:
    case Policy.Under40k{}:
      {==}
    case Policy.Between40kAnd60k{}:
      {==}
    case Policy.Between60kAnd100k{}:
      {==}
    case Policy.Between100kAnd168k{}:
      {==}
    case Policy.Over168k{}:
      {==}

def Laws.over_100k_search_keeps_session(target, has_hc):
  {==}

def Laws.over_60k_small_code_keeps_session(target, has_hc):
  match has_hc:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.over_40k_lookup_keeps_session(target, has_hc):
  match has_hc:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.no_intent_keeps_session(target, size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd60k{} True{}:
      {==}
    case Policy.Between40kAnd60k{} False{}:
      {==}
    case Policy.Between60kAnd100k{} True{}:
      {==}
    case Policy.Between60kAnd100k{} False{}:
      {==}
    case Policy.Between100kAnd168k{} True{}:
      {==}
    case Policy.Between100kAnd168k{} False{}:
      {==}
    case Policy.Over168k{} True{}:
      {==}
    case Policy.Over168k{} False{}:
      {==}

def Laws.doubt_keeps_session(intent, target, size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd60k{} True{}:
      {==}
    case Policy.Between40kAnd60k{} False{}:
      {==}
    case Policy.Between60kAnd100k{} True{}:
      {==}
    case Policy.Between60kAnd100k{} False{}:
      {==}
    case Policy.Between100kAnd168k{} True{}:
      {==}
    case Policy.Between100kAnd168k{} False{}:
      {==}
    case Policy.Over168k{} True{}:
      {==}
    case Policy.Over168k{} False{}:
      {==}

def Laws.fresh_unclaimed_turn_goes_to_write(size, has_hc):
  match size has_hc:
    case Policy.Under40k{} True{}:
      {==}
    case Policy.Under40k{} False{}:
      {==}
    case Policy.Between40kAnd60k{} True{}:
      {==}
    case Policy.Between40kAnd60k{} False{}:
      {==}
    case Policy.Between60kAnd100k{} True{}:
      {==}
    case Policy.Between60kAnd100k{} False{}:
      {==}
    case Policy.Between100kAnd168k{} True{}:
      {==}
    case Policy.Between100kAnd168k{} False{}:
      {==}
    case Policy.Over168k{} True{}:
      {==}
    case Policy.Over168k{} False{}:
      {==}

def Laws.tool_result_stays_in_target(target, size):
  {==}

def Laws.debug_inside_turn_up_to_168k_keeps_glm():
  {==}

def Laws.quick_inside_turn_up_to_168k_keeps_deepseek():
  {==}

def Laws.over_168k_start_never_serves_inco(said, high_effort, session, has_hc):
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
                case Policy.ThreeD{}:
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
                case Policy.ThreeD{}:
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
        case Policy.Gen3D{}:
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
                    case Policy.ThreeD{}:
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
                    case Policy.ThreeD{}:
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
                    case Policy.ThreeD{}:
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

def Laws.over_168k_inside_turn_never_serves_inco(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.ThreeD{}:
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
        case True{} Policy.Between40kAnd60k{}:
          {==}
        case True{} Policy.Between60kAnd100k{}:
          {==}
        case True{} Policy.Between100kAnd168k{}:
          {==}
        case True{} Policy.Over168k{}:
          {==}
        case False{} Policy.Under40k{}:
          {==}
        case False{} Policy.Between40kAnd60k{}:
          {==}
        case False{} Policy.Between60kAnd100k{}:
          {==}
        case False{} Policy.Between100kAnd168k{}:
          {==}
        case False{} Policy.Over168k{}:
          {==}
    case Policy.Unsure{i}:
      match high_effort size:
        case True{} Policy.Under40k{}:
          {==}
        case True{} Policy.Between40kAnd60k{}:
          {==}
        case True{} Policy.Between60kAnd100k{}:
          {==}
        case True{} Policy.Between100kAnd168k{}:
          {==}
        case True{} Policy.Over168k{}:
          {==}
        case False{} Policy.Under40k{}:
          {==}
        case False{} Policy.Between40kAnd60k{}:
          {==}
        case False{} Policy.Between60kAnd100k{}:
          {==}
        case False{} Policy.Between100kAnd168k{}:
          {==}
        case False{} Policy.Over168k{}:
          {==}
    case Policy.Sure{i}:
      match i:
        case Policy.Plan{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd60k{}:
              {==}
            case Policy.Between60kAnd100k{}:
              {==}
            case Policy.Between100kAnd168k{}:
              {==}
            case Policy.Over168k{}:
              {==}
        case Policy.Gen3D{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd60k{}:
              {==}
            case Policy.Between60kAnd100k{}:
              {==}
            case Policy.Between100kAnd168k{}:
              {==}
            case Policy.Over168k{}:
              {==}
        case Policy.Frontend{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd60k{}:
              {==}
            case Policy.Between60kAnd100k{}:
              {==}
            case Policy.Between100kAnd168k{}:
              {==}
            case Policy.Over168k{}:
              {==}
        case Policy.BigCode{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd60k{}:
              {==}
            case Policy.Between60kAnd100k{}:
              {==}
            case Policy.Between100kAnd168k{}:
              {==}
            case Policy.Over168k{}:
              {==}
        case Policy.CodeReview{}:
          match size:
            case Policy.Under40k{}:
              {==}
            case Policy.Between40kAnd60k{}:
              {==}
            case Policy.Between60kAnd100k{}:
              {==}
            case Policy.Between100kAnd168k{}:
              {==}
            case Policy.Over168k{}:
              {==}
        case Policy.Investigate{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd60k{}:
              {==}
            case True{} Policy.Between60kAnd100k{}:
              {==}
            case True{} Policy.Between100kAnd168k{}:
              {==}
            case True{} Policy.Over168k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd60k{}:
              {==}
            case False{} Policy.Between60kAnd100k{}:
              {==}
            case False{} Policy.Between100kAnd168k{}:
              {==}
            case False{} Policy.Over168k{}:
              {==}
        case Policy.SmallCode{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd60k{}:
              {==}
            case True{} Policy.Between60kAnd100k{}:
              {==}
            case True{} Policy.Between100kAnd168k{}:
              {==}
            case True{} Policy.Over168k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd60k{}:
              {==}
            case False{} Policy.Between60kAnd100k{}:
              {==}
            case False{} Policy.Between100kAnd168k{}:
              {==}
            case False{} Policy.Over168k{}:
              {==}
        case Policy.Lookup{}:
          match high_effort size:
            case True{} Policy.Under40k{}:
              {==}
            case True{} Policy.Between40kAnd60k{}:
              {==}
            case True{} Policy.Between60kAnd100k{}:
              {==}
            case True{} Policy.Between100kAnd168k{}:
              {==}
            case True{} Policy.Over168k{}:
              {==}
            case False{} Policy.Under40k{}:
              {==}
            case False{} Policy.Between40kAnd60k{}:
              {==}
            case False{} Policy.Between60kAnd100k{}:
              {==}
            case False{} Policy.Between100kAnd168k{}:
              {==}
            case False{} Policy.Over168k{}:
              {==}

def Laws.one_rule_per_intent(intent):
  match intent:
    case Policy.Plan{}:
      {==}
    case Policy.Gen3D{}:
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

def Laws.gen3d_precedes_frontend_and_build():
  {==}

def Laws.every_target_is_a_member_once(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.ThreeD{}:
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
    case Policy.ThreeD{}:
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
    case Policy.ThreeD{}:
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

def Laws.three_d_uses_astra_opus_then_neon():
  {==}

def Laws.three_d_pins_neon_high():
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

def Laws.every_target_survives_single_provider_outage(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.ThreeD{}:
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

def Laws.quick_uses_deepseek_then_helium():
  {==}

def Laws.mini_uses_luna_then_helium():
  {==}

def Laws.magpie_picks_the_reasoning():
  {==}

def Laws.intent_sure_is_50():
  {==}

def Laws.orchestrate_is_neon_only_high_no_fallback():
  {==}

def Laws.orchestrate_excluded_from_router_targets(target):
  match target:
    case Policy.Write{}:
      {==}
    case Policy.ThreeD{}:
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

def Laws.orchestrate_excluded_from_router_members_and_rules():
  {==}
