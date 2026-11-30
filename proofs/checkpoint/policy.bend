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
