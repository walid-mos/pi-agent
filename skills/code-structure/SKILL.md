---
name: code-structure
description: Our rules for the structure of code across files - when a module, a wrapper, an interface or an extension point is worth having, what owns a piece of state, where a namespace shared by the whole program is declared, and what to tell the user when a structure is degrading. Use when creating a module, a class, a wrapper, an interface or an option, when wrapping a library, when adding a field to a state object, a branch to a `switch` or an if-chain, or a concern to an existing module, when introducing concurrency or background work, when registering a route, an event name, a key binding, an error code or a feature flag, and when one feature makes you edit many existing files. Refactoring a whole repository is `untangle-codebase`; types are `typescript`.
---

# Code structure: modules, state, and saying when a structure degrades

An agent answers the request in front of it: each addition is reasonable alone, and their sum is a module nobody can
change. So look at what a structure is becoming before adding to it.

## Modules

- A module is worth having when it hides more than it shows: what a caller must know to use it (the order of calls,
  the invariants, the error cases, the configuration) is small beside what it does. Delete it in thought: if each
  caller would write one line instead, it is a pass-through, so inline it; if the same logic would come back in
  several callers, keep it.
- No interface, strategy, plugin point or option before two real cases differ across it. With one case, the
  abstraction is a guess at the second, and a wrong guess costs more to undo than the duplication it avoided.
- A wrapper around a library keeps the library's error types and data shapes inside: its callers see ours.
  Otherwise the wrapper hides nothing, and every caller changes with the library.
- A test that has to reach past a module's interface (its private state, a stub of its internals) shows a module of
  the wrong shape: change the shape, never add a back door for the test.

## State and data

- For state that more than one function changes, the code answers three questions: which module may create and
  change it, at which moment (the event loop only, a request handler only, start-up only), and what enforces that
  (visibility, a type, an assertion). Before adding concurrency or background work, settle how the task hands its
  result to the owner of the state: a background task that writes shared state itself is where the race comes from.
- Domain data is named and typed, never positional (`row[3]`, a tuple of more than two elements, a map of strings to
  anything): a reordered column breaks it silently. Data that arrives positional (a CSV line, a wire frame) is
  decoded into a typed structure where it enters.
- A namespace the whole program shares (routes, event names, key bindings, error codes, feature-flag keys,
  migration identifiers) is declared in one module, which refuses a duplicate at compile time or at start-up.
  Declared module by module, two of them take the same name and the collision shows only at run time.

## When a structure is degrading

Before adding to it, tell the user when one of these shows: what is forming, where, and the restructuring you
propose.

- A state object receives a third concern unrelated to the first two: propose a sub-object or a module per concern.
- A `switch` or an if-chain over a kind is edited by the third feature in a row: propose a table keyed by the kind,
  where a new case is a new entry.
- One feature needs edits in five or more existing files, or one file is in every recent commit
  (`git log --name-only`): the feature's code is spread by layer, and the next one will cost the same.

The user decides whether the restructuring comes first. Without an answer, make the requested change and keep the
note in your report: extending the structure silently is the mistake, not extending it.
