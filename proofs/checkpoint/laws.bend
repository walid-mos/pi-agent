import Base
import ./policy.bend as Policy

law stale_is_rejected:
  for overflow: Bool
  for known_size: Bool
  for after: Nat
  for limit: Nat
  {Policy.accept(False{}, overflow, known_size, after, limit) == False{} : Bool}

law overflow_is_rejected:
  for known_size: Bool
  for after: Nat
  for limit: Nat
  {Policy.accept(True{}, True{}, known_size, after, limit) == False{} : Bool}

law unknown_size_is_rejected:
  for after: Nat
  for limit: Nat
  {Policy.accept(True{}, False{}, False{}, after, limit) == False{} : Bool}

law below_limit_is_accepted:
  for after: Nat
  for spare: Nat
  {Policy.accept(True{}, False{}, True{}, after, Nat.add(after, 1n+spare)) == True{} : Bool}

law at_or_above_limit_is_rejected:
  for limit: Nat
  for excess: Nat
  {Policy.accept(True{}, False{}, True{}, Nat.add(limit, excess), limit) == False{} : Bool}
