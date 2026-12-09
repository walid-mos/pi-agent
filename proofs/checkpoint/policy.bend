import Base

# The caller supplies branch validity and the projected size at the commit boundary.
def fits(after: Nat, limit: Nat) -> Bool:
  Nat.is_lt(after, limit)

def accept(current: Bool, overflow: Bool, known_size: Bool, after: Nat, limit: Nat) -> Bool:
  match current overflow known_size:
    case True{} False{} True{}:
      fits(after, limit)
    case _ _ _:
      False{}

# Decision when context crosses a pruning boundary: stay idle, run a prune batch, or escalate to compaction.
type PruneAction is Data:
  Skip{}
  Prune{}
  Compact{}

def prune_or_compact(thrashing: Bool, under_limit: Bool) -> PruneAction:
  match thrashing under_limit:
    case False{} True{}:
      Prune{}
    case _ _:
      Compact{}

def decide_prune(due: Bool, halted: Bool, prune_count: Nat, thrashing: Bool, max_prunes: Nat) -> PruneAction:
  match due halted:
    case False{} _:
      Skip{}
    case True{} True{}:
      Prune{}
    case True{} False{}:
      prune_or_compact(thrashing, Nat.is_lt(prune_count, max_prunes))
