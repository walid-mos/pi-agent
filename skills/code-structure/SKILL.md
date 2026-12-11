---
name: code-structure
description: Our rules for the structure of code across files and folders - domain-first vertical slices (frontend), hexagonal per domain (backend), flat top-level cross-cutting directories, import boundary gates, when a module, wrapper, interface or extension point is worth having, what owns a piece of state, where a shared namespace is declared, and what to tell the user when a structure is degrading. Use when creating or placing files, scaffolding a project, adding a feature or domain, setting up architectural boundary checks, creating a module, class, wrapper, interface or option, wrapping a library, adding a field to a state object, a branch to a `switch` or an if-chain, or a concern to an existing module, introducing concurrency or background work, registering a route, event name, key binding, error code or feature flag, and when one feature makes you edit many existing files. Refactoring a whole repository is `untangle-codebase`; types are `typescript`.
---

# Code structure: layout, modules, state, and saying when a structure degrades

An agent answers the request in front of it: each addition is reasonable alone, and their sum is a flat dump of files
or a module nobody can change. So settle where code belongs and look at what a structure is becoming before adding to it.

## Layout and dependency direction

These rules apply at every level of a repository — single apps, monorepo workspaces (`apps/<app>/`, `packages/<pkg>/`),
contract or library packages, and subdirectories inside a slice — whether code lives under `src/`, `app/`, or the
package root.

Group code by what changes together (a feature, domain, or sub-domain), never flat by technical kind (`components/`,
`hooks/`, `services/`, `data/`, `models/`). Flat directories hide domain boundaries from human readers and scatter
every change across unrelated files.

- **No flat dumps anywhere**: any directory — including a shared contracts package, a `lib/` folder, or a large
  slice — splits into cohesive sub-domain folders (each with its own `index.ts` when imported from outside) once it
  accumulates more than ~12 logical modules (paired `.styles.ts` or `.test.ts` files count with their module) or three
  or more modules sharing a sub-domain prefix (such as `rule-*`, `submission-*`, `review-*`).
- **Flat top-level cross-cutting directories (no `shared/` wrapper)**: cross-cutting code lives directly under the
  package or app root (`ui/`, `lib/`, `translations/`, `styles/`, `assets/`, `config/`, and `tests/` at the repo root).
  A file belongs there only when it serves multiple slices or the whole package; if it serves one feature or domain, it
  stays inside that slice. Cross-cutting directories never import from `features/`, `domains/`, `pages/`, `layouts/`,
  or `app`.

### Frontend: vertical slices

Three levels, unidirectional imports (`pages` / `layouts` -> `features/<domain>/index.ts` -> top-level cross-cutting):

- `pages/` (and `layouts/` where the framework requires it): thin routing and page composition only, no domain logic.
- `features/<domain>/`: everything that belongs to one feature colocated together — components, `.styles.ts`, private
  sub-components, hooks, pure logic modules (free of React and DOM), and feature data — behind one `index.ts` public
  API. Keep pure logic in plain `.ts` modules separate from UI and browser adapters.
- Features never import from each other, and nothing outside a feature imports past its `index.ts`. Compose features in
  `pages/`, or extract a truly reusable primitive into `ui/` or `lib/`.

### Backend: hexagonal per domain

Vertical slices first, hexagonal boundaries inside each slice (`app` -> `adapters` -> `application` -> `domain`):

- `domains/<domain>/`:
  - `domain/`: types, invariants, and pure business rules — zero framework, HTTP, database, Node I/O, or external SDK
    imports.
  - `application/`: use cases and port interfaces (repositories, external gateways), depending only on `domain/` and
    pure primitives in `lib/`.
  - `adapters/`: concrete implementations (database repositories, HTTP routes, external clients).
  - `index.ts`: public entry point of the domain. Outside the domain, nothing imports past `index.ts`.
- `app.ts` (composition root): wires concrete adapters into use cases and mounts routes.
- Scale to size: a trivial read-only or pure slice does not need empty `domain/`, `application/` and `adapters/`
  folders. Introduce the internal hexagonal layers as soon as a slice combines business rules with an I/O boundary.

### Existing repositories and enforcement

- Follow an existing repository's deliberate layout (a client codebase, or a layout recorded in its `AGENTS.md`). In a
  repository we own that has no layout recorded yet, apply this layout and record it in `AGENTS.md`.
- Enforce boundaries mechanically in the project's gates (`gates` skill): read
  [references/architecture-gates.md](references/architecture-gates.md) to wire `dependency-cruiser` from
  `assets/dependency-cruiser.config.mjs`, and run
  `node <this skill's directory>/scripts/check-structure.mjs <dir>...` (requires `node`) as a zero-install structure
  check across any app, package, or whole workspace.

## Modules

- A module is worth having when it hides more than it shows: what a caller must know to use it (the order of calls,
  the invariants, the error cases, the configuration) is small beside what it does. Delete it in thought: if each
  caller would write one line instead, it is a pass-through, so inline it; if the same logic would come back in
  several callers, keep it.
- No interface, strategy, plugin point or option before two real cases differ across it. With one case, the
  abstraction is a guess at the second, and a wrong guess costs more to undo than the duplication it avoided. The one
  exception is a hexagonal port interface in `application/`, whose job is isolating `domain/` and use cases from I/O so
  they run and test without a real database or HTTP client.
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
