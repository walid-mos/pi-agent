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
