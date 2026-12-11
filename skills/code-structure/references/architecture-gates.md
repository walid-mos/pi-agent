# Architecture gates: enforcing slice, flat-directory, and hexagonal boundaries

Two mechanical checks keep any app, package, or monorepo from drifting back into flat technical dumps.

## Project gate with `dependency-cruiser` (recommended)

For any TypeScript project or monorepo we own, wire `dependency-cruiser` into `package.json` and CI so every commit and pull request enforces the import graph with real TypeScript resolution (including `tsconfig.json` path aliases).

1. Install it as a dev dependency:

```sh
pnpm add -D dependency-cruiser
```

2. Copy `assets/dependency-cruiser.config.mjs` (from the `code-structure` skill directory) to the repository or package root as `dependency-cruiser.config.mjs`. The default config works across `src/`, `app/`, root-level packages, and monorepos (`apps/*`, `packages/*`); call `createArchitectureConfig({ rootPrefix, extraIoPackages })` when a project uses another source root or additional database/HTTP/SDK packages.

3. Add the script to `package.json` and run it as part of the project's gates (`gates` skill):

```json
{
  "scripts": {
    "check:arch": "depcruise src --config dependency-cruiser.config.mjs"
  }
}
```

In a monorepo, point `depcruise` at the workspace directories (`depcruise apps packages --config dependency-cruiser.config.mjs`) or run per package through Turborepo.

## Zero-install check script

When `dependency-cruiser` is not installed yet — or to catch structural flat bloat that import-graph linters do not measure (flat module ceilings, sub-domain prefix clusters, missing barrels, Astro frontmatter imports) — run `scripts/check-structure.mjs` (requires `node`) on one or more directories:

```sh
node ~/.pi/agent/skills/code-structure/scripts/check-structure.mjs src
node ~/.pi/agent/skills/code-structure/scripts/check-structure.mjs apps packages
```

It prints nothing and exits `0` when clean; otherwise it prints one line per violation and exits `1`:

- flat technical dump directories (`components/`, `hooks/`, `services/`, `data/`, `models/`, `repositories/`, `controllers/`) at any app or package root;
- any directory exceeding 12 flat logical modules (paired `.styles.ts` and `.test.ts` files count with their module), excluding route-mapped `pages/`;
- any directory with 6+ flat modules containing 3+ sibling modules that share a sub-domain prefix different from the directory's own name (e.g. `rule-*`, `submission-*`, `review-*` inside a contracts folder);
- missing `index.ts` barrels in `features/<name>/` and `domains/<name>/`;
- reverse imports from cross-cutting folders (`ui/`, `lib/`, `translations/`, `styles/`, `assets/`, `config/`) into slices or entry layers;
- cross-feature imports, deep imports bypassing a slice's `index.ts`, and backend hexagonal direction violations (`domain/` importing `application/`, `adapters/`, `app`, or I/O packages; `application/` importing `adapters/` or `app`).
