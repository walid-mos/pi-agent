---
name: astro
description: Our rules for writing Astro - what its compiler refuses or no longer corrects in markup, how whitespace between elements is rendered, the file names it reserves, how a script behaves under client-side navigation, how an island is hydrated, where environment variables come from and how it is upgraded. Use when creating, changing or reviewing an `.astro` file, `astro.config.*`, a file of `src/pages`, `src/middleware.ts` or `src/fetch.ts`, a `<script>` in an Astro component or a `client:*` directive, when an Astro build fails on markup, when a space between two words or elements is missing from a rendered page, when a script stops working after navigating, and when upgrading Astro, even for a one-line change. Whether a part is static or a React island, and how it is styled, stay with `frontend`; an island's code with `react`.
---

# Astro: the traps of its compiler, scripts and islands

Astro's defaults change at each major version, so a habit may describe an older one. Read the installed version
(`pnpm list astro`) and, for anything not below, its documentation at https://docs.astro.build. The rules below hold
from Astro 7 on.

## Markup

- Every element that is not void (`<br>`, `<img>`, `<input>`, `<hr>`) is closed: an unclosed tag fails the build.
- Invalid nesting (a `<div>` inside a `<p>`) is no longer corrected and raises no error: the browser closes the
  outer element early and the layout breaks silently. Fix the nesting.
- Whitespace follows JSX rules: a line break between two inline elements renders no space, so a `<span>hello</span>`
  followed on the next line by `<em>world</em>` reads "helloworld". Write `{" "}` between them. After changing
  markup that puts inline elements side by side (links, emphasis, an icon and its label), look at the rendered page.

## Reserved file names

`src/fetch.ts` and `src/middleware.ts` are entry points Astro imports by itself: the first configures the request
pipeline (advanced routing), the second runs on each request. Never give either name to a helper. A project that
must keep an unrelated `src/fetch.ts` sets `fetchFile` in its Astro configuration.

## Scripts

- A `<script>` without attributes is bundled and runs once. With `<ClientRouter />` (client-side navigation) it does
  not run again when the visitor navigates, while the elements it had wired are replaced: put its setup in a
  listener of `astro:page-load`, which fires on the first load and after every navigation.
- `data-astro-rerun` runs a script again after each navigation, but makes it inline: no longer bundled, so it cannot
  import a module. Use it only for a script that needs neither.

## Islands

- Hydrate as late as the interface allows: `client:visible` or `client:idle` before `client:load`, and
  `client:only` only for a component that cannot render on the server. A framework component without a `client:*`
  directive renders to static HTML and ships no JavaScript.
- State shared between islands follows the `react` skill.

## Environment variables

Declare them in `env.schema` of the Astro configuration (`astro:env`), which types and validates them. Their values
come from Infisical at run time, as the `infisical` skill says: never from the `.env` file Astro's documentation
tells you to create.

## Upgrading

Read the upgrade guide of the target major version in Astro's documentation first. Upgrade Astro and its official
integrations and adapters in the same change (`pnpm dlx @astrojs/upgrade` does both): an adapter whose peer range
accepted the new Astro has still failed our build. Then build, and compare the rendered pages with the ones from
before the upgrade.
