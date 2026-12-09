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

law not_due_skips:
  for halted: Bool
  for prune_count: Nat
  for thrashing: Bool
  for max_prunes: Nat
  {Policy.decide_prune(False{}, halted, prune_count, thrashing, max_prunes) == Policy.Skip{} : Policy.PruneAction}

law halted_falls_back_to_prune:
  for prune_count: Nat
  for thrashing: Bool
  for max_prunes: Nat
  {Policy.decide_prune(True{}, True{}, prune_count, thrashing, max_prunes) == Policy.Prune{} : Policy.PruneAction}

law thrashing_escalates_to_compact:
  for prune_count: Nat
  for max_prunes: Nat
  {Policy.decide_prune(True{}, False{}, prune_count, True{}, max_prunes) == Policy.Compact{} : Policy.PruneAction}

law at_or_above_max_prunes_escalates_to_compact:
  for max_prunes: Nat
  for excess: Nat
  for thrashing: Bool
  {Policy.decide_prune(True{}, False{}, Nat.add(max_prunes, excess), thrashing, max_prunes) == Policy.Compact{} : Policy.PruneAction}

law below_max_prunes_and_calm_prunes:
  for prune_count: Nat
  for spare: Nat
  {Policy.decide_prune(True{}, False{}, prune_count, False{}, Nat.add(prune_count, 1n+spare)) == Policy.Prune{} : Policy.PruneAction}
