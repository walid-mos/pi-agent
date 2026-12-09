import Base
import ./policy.bend as Policy
import ./laws.bend as Laws

def Laws.stale_is_rejected(overflow, known_size, after, limit):
  {==}

def Laws.overflow_is_rejected(known_size, after, limit):
  {==}

def Laws.unknown_size_is_rejected(after, limit):
  {==}

def Laws.below_limit_is_accepted(after, spare):
  match after:
    case 0n:
      {==}
    case 1n+previous:
      Laws.below_limit_is_accepted(previous, spare)

def reject_at_or_above(+limit: Nat, excess: Nat) -> {Policy.accept(True{}, False{}, True{}, Nat.add(limit, excess), limit) == False{} : Bool}:
  match limit:
    case 0n:
      match excess:
        case 0n:
          {==}
        case 1n+previous:
          {==}
    case 1n+previous:
      reject_at_or_above(previous, excess)

def Laws.at_or_above_limit_is_rejected(limit, excess):
  reject_at_or_above(limit, excess)

def Laws.not_due_skips(halted, prune_count, thrashing, max_prunes):
  {==}

def Laws.halted_falls_back_to_prune(prune_count, thrashing, max_prunes):
  {==}

def Laws.thrashing_escalates_to_compact(prune_count, max_prunes):
  {==}

def escalate_at_or_above(+max_prunes: Nat, excess: Nat, thrashing: Bool) -> {Policy.decide_prune(True{}, False{}, Nat.add(max_prunes, excess), thrashing, max_prunes) == Policy.Compact{} : Policy.PruneAction}:
  match max_prunes:
    case 0n:
      match excess:
        case 0n:
          match thrashing:
            case True{}:
              {==}
            case False{}:
              {==}
        case 1n+previous:
          match thrashing:
            case True{}:
              {==}
            case False{}:
              {==}
    case 1n+previous:
      escalate_at_or_above(previous, excess, thrashing)

def Laws.at_or_above_max_prunes_escalates_to_compact(max_prunes, excess, thrashing):
  escalate_at_or_above(max_prunes, excess, thrashing)

def Laws.below_max_prunes_and_calm_prunes(prune_count, spare):
  match prune_count:
    case 0n:
      {==}
    case 1n+previous:
      Laws.below_max_prunes_and_calm_prunes(previous, spare)
