---
name: react
description: Our rules for writing React components - how a component is declared, mounted and split into files, how a ref is passed, what an effect may hold, when a value is memoised, and how state is shared between components and between the islands of an Astro page. Use when writing, changing or reviewing a React component or hook (a `.tsx` or `.jsx` file), an island of an Astro page, a `useEffect`, a `forwardRef`, a `useMemo`, a `useCallback` or a `memo`, a Context, a store or an atom, even for a one-line change. Whether a part of an interface needs React at all, its styles and where its components come from stay with `frontend`; its types with `typescript`.
---

# React: components, effects and shared state

## Components

- A function that takes props or returns a whole part of the view is a component: name it in PascalCase and mount it
  as `<MainContent />`. Called as `renderMainContent(...)` it has no identity for React, cannot hold a hook, and
  pulls its concern (routing, for example) into its caller. The one exception is a small helper without props that
  returns child fragments for a single place of its owner's render.
- One component per file. The one exception is a private sub-component used only by that file's component, never
  exported, with no state and no effect of its own: once it gets either, or a second user, it moves to its own file,
  colocated in the owning feature directory (`code-structure`) rather than a flat `components/`.
- From React 19 on (read the `react` version in `package.json`), `ref` is a prop: type the props with
  `ComponentPropsWithRef<'input'>` and spread them on the element. No `forwardRef`, which that version made obsolete.

## Effects

- An effect synchronises the component with something outside React: a subscription, a browser API, a third-party
  widget. A reaction to what the user did goes in the event handler, and a value computed from props or state is
  computed during render.
- An effect's body is wiring and cleanup only: subscribe, hand over to a named function, return the teardown. Its
  logic lives in a function of a plain module, which can be read and run without React.
- A component that subscribes, draws and coordinates (a canvas, a terminal, a chart) is three files: the drawing as
  a plain module, the subscriptions and refs as a `use...` hook, and a component that calls the hook and returns the
  markup — all three colocated inside the owning feature directory (`code-structure`), never scattered across top-level
  `components/`, `hooks/` and `lib/`.

## Memoisation

No `useMemo`, `useCallback` or `memo` by default: each adds a dependency list to keep right, and most renders are
cheap. Add one only for a render measured as slow, or to keep an effect's dependency stable.

## Shared state

State stays local (`useState`, in the closest common parent) until components far apart, or two islands, need it.
It then goes in the project's state library, in a module each of them imports.

- Each island of an Astro page is its own React tree, so a Context never reaches from one island to another. A
  store held in a module does, since the page loads that module once.
- With Jotai, an island never renders a `Provider`: without one, atoms live in the default store, which the whole
  page shares; with one, that island gets its own values, cut off from the others.
- Astro's documentation recommends Nano Stores for state between islands: the project's state library does that
  job, and a second one is not added for it.
- A Context is kept for one case: scoping a value to a subtree inside one island.
