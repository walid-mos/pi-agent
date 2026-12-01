---
name: typescript
description: Our rules for writing TypeScript - what replaces `any`, a type assertion (`as`), `enum`, `@ts-ignore` and a non-null `!`, how data from outside the program gets its type, how a function reports a failure (a thrown error or a returned result) and how an indexed access is narrowed. Use when writing, changing or reviewing TypeScript in a `.ts`, `.tsx` or `.astro` file, when the compiler or the linter refuses a type and a cast or a suppression comment would silence it, when typing data that comes from outside (a request, a response, a file, storage, an environment variable), and when deciding how a function fails or whether a field may be null, even for a one-line change.
---

# TypeScript: types the compiler checked, never forced

A cast, an `any` or a suppression comment tells the compiler something nobody checked: the error it hid comes back at
run time, far from its cause. Each has a replacement below. When none fits, the types are wrong: fix them.

## Instead of forcing a type

| Tempted to write | Write |
|---|---|
| `any` for a value whose shape is unknown | `unknown`, narrowed before use |
| `any` or `as T` on data from outside the program (`JSON.parse`, a response, storage, form data, an environment variable) | a schema of the project's validation library (Valibot in ours) that parses the value, with the type inferred from the schema so that the two cannot drift. Never a hand-written type guard for an object's shape: nothing checks the guard |
| `as T` on a literal | `satisfies T`, which checks the shape and keeps the narrow type; `as const` stays allowed |
| `as T` to pick one member of a union | a check that narrows: the discriminant, `in`, `instanceof`, `typeof` |
| `as HTMLInputElement` on a queried element | `if (!(element instanceof HTMLInputElement)) throw ...` |
| `enum` | a union of string literals; when the values are needed at run time, `const ROLES = [...] as const` and `type Role = (typeof ROLES)[number]` |
| `x!` | a check that narrows (`if (x === undefined) throw ...`, an early return). `!` only where the line just above proves the value is there (`map.has(key)`, then `map.get(key)!`) |
| `@ts-ignore`, `@ts-expect-error` | the fix. `@ts-expect-error` with its reason only over a third-party library whose own types are wrong |
| a library whose types leak `any` | one typed function around the call, so that `any` stops there |
| one type with optional fields for several cases (`{ data?: T; error?: E }`) | a discriminated union, one member per case |
| a second type retyped from a first (`PublicUser` beside `User`) | derive it (`Omit`, `Pick`, `Partial`, `ReturnType`), so that it follows the first |

Declare with `type`; `interface` only to merge into a declaration a library exposes for that.

## How a function fails

- A failure its caller must handle (invalid input, nothing found, a payment refused, a service that does not answer)
  is returned, as a discriminated union: `{ ok: true; value: T } | { ok: false; error: E }`, where `E` is a union of
  named cases. The compiler then makes every caller deal with each case, which a thrown error never does.
- A broken invariant (a state the code guarantees cannot happen, a missing required configuration, a case a `switch`
  does not know) throws, with what was expected and what was received: no caller can repair it, and a returned value
  would let the program carry on in a wrong state.
- A `switch` over a union ends with `default: { const unhandled: never = value; throw ... }`, so that a new member
  fails to compile wherever it is not handled.
- `catch (error: unknown)`, narrowed with `instanceof`. What the function cannot handle is thrown again, never
  swallowed.
- A field its source always fills is typed as required, never `| null` or optional "to be safe": every reader of a
  nullable field adds its own fallback (`name ?? code`), and each of those is a hidden default. `null` is kept for
  an absence that means something in the domain (no signed-in user).

## Indexed access

With `noUncheckedIndexedAccess`, `items[i]` is `T | undefined`: a check to make, never to cast away.

- A collection known to be non-empty when the code is written is typed as such (`readonly [T, ...T[]]`): `items[0]`
  is then `T`, and emptying the collection fails to compile. No helper that throws to remove the `undefined`.
- Otherwise bind the element and compare it with `undefined` (`const first = items[0]; if (first === undefined) ...`).
  Not `if (!first)`, which also refuses a present `0`, `''` or `false`.
