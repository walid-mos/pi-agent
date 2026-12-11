// Standard dependency-cruiser configuration for vertical slices (frontend) and hexagonal domains (backend).
// Works for single-app repositories (`src/`, `app/`, or root-level) and monorepos (`apps/<app>/src/`, `packages/<pkg>/src/`).
// Copy to the project or package root as `dependency-cruiser.config.mjs` and run:
//   depcruise <root> --config dependency-cruiser.config.mjs

// External packages that perform I/O or belong to delivery frameworks: forbidden inside `domains/<name>/domain/`.
// Extend via `createArchitectureConfig({ extraIoPackages: [...] })` for project-specific drivers or SDKs.
const DEFAULT_IO_PACKAGES = [
  'hono',
  'drizzle-orm',
  'better-auth',
  'stripe',
  'resend',
  'pg',
  'postgres',
  'mysql2',
  'better-sqlite3',
  'ioredis',
  'redis',
  '@cloudflare/',
  '@aws-sdk/',
  '@sentry/',
];

// Matches the root prefix of a single repo (`""`, `"src/"`, `"app/"`) or a monorepo workspace (`"apps/<name>/src/"`, `"packages/<name>/src/"`, etc.).
const DEFAULT_ROOT_PREFIX = '^(?:(?:apps|packages)/[^/]+/)?(?:src/|app/)?';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build a dependency-cruiser config for any repository or package root layout.
 * @param {{ rootPrefix?: string, extraIoPackages?: string[] }} [options]
 * @returns {import('dependency-cruiser').IConfiguration}
 */
export function createArchitectureConfig(options = {}) {
  const root = options.rootPrefix ?? DEFAULT_ROOT_PREFIX;
  const ioPackages = [...DEFAULT_IO_PACKAGES, ...(options.extraIoPackages ?? [])];
  const ioPackageRegex = `^(${ioPackages.map(escapeRegex).join('|')})`;

  // Cross-cutting folders sitting directly under the source root (no `shared/` wrapper).
  const crossCuttingDirs = `${root}(ui|lib|translations|styles|assets|config)/`;

  // Flat technical dump folders forbidden directly under the source root.
  const flatDumpDirs = `${root}(components|hooks|services|data|models|repositories|controllers)/`;

  return {
    forbidden: [
      {
        name: 'no-circular',
        severity: 'error',
        comment: 'Circular dependencies hide ownership and make modules impossible to change in isolation.',
        from: {},
        to: { circular: true },
      },
      {
        name: 'no-orphans',
        severity: 'warn',
        comment: 'Remove unused files or wire them into a slice or entry point.',
        from: {
          orphan: true,
          pathNot: [
            '(^|/)\\.[^/]+\\.(js|cjs|mjs|ts|json)$',
            '\\.d\\.ts$',
            '(^|/)tsconfig\\.json$',
            `${root}pages/`,
            `${root}middleware\\.ts$`,
            `${root}fetch\\.ts$`,
            `${root}(index|main|app)\\.(ts|tsx|js|mjs)$`,
          ],
        },
        to: {},
      },
      {
        name: 'no-flat-dump-dirs',
        severity: 'error',
        comment:
          'Place feature or domain code inside `features/<domain>/` or `domains/<domain>/`, shared UI in `ui/`, and shared utilities in `lib/`.',
        from: {},
        to: { path: flatDumpDirs },
      },
      {
        name: 'cross-cutting-cannot-import-slices-or-entry',
        severity: 'error',
        comment:
          'Top-level cross-cutting folders (`ui`, `lib`, `translations`, `styles`, `assets`, `config`) must stay independent of features, domains, pages, layouts, and app wiring.',
        from: { path: crossCuttingDirs },
        to: { path: `${root}(features|domains|pages|layouts)/|${root}app\\.` },
      },
      {
        name: 'no-cross-feature-imports',
        severity: 'error',
        comment:
          'Features are isolated vertical slices. Compose them in `pages/` or extract genuinely shared primitives to `ui/` or `lib/`.',
        from: { path: `${root}features/([^/]+)/` },
        to: {
          path: `${root}features/([^/]+)/`,
          pathNot: `${root}features/$1/`,
        },
      },
      {
        name: 'no-deep-feature-imports',
        severity: 'error',
        comment: 'Import a feature only through its public `index.ts` barrel.',
        from: { pathNot: `${root}features/([^/]+)/` },
        to: {
          path: `${root}features/[^/]+/`,
          pathNot: `${root}features/[^/]+/index\\.(ts|tsx|js|mjs)$`,
        },
      },
      {
        name: 'no-cross-domain-deep-imports',
        severity: 'error',
        comment: 'Import another backend domain only through its public `index.ts` barrel.',
        from: { path: `${root}domains/([^/]+)/` },
        to: {
          path: `${root}domains/([^/]+)/`,
          pathNot: `${root}domains/($1/|[^/]+/index\\.(ts|js|mjs)$)`,
        },
      },
      {
        name: 'no-external-deep-domain-imports',
        severity: 'error',
        comment: 'Outside a domain, import it only through its public `index.ts` barrel.',
        from: { pathNot: `${root}domains/` },
        to: {
          path: `${root}domains/[^/]+/`,
          pathNot: `${root}domains/[^/]+/index\\.(ts|js|mjs)$`,
        },
      },
      {
        name: 'hexagonal-domain-stays-pure',
        severity: 'error',
        comment: '`domain/` must not depend on `application/`, `adapters/`, or `app`.',
        from: { path: `${root}domains/[^/]+/domain/` },
        to: { path: `${root}domains/[^/]+/(application|adapters)/|${root}app\\.` },
      },
      {
        name: 'hexagonal-domain-no-io-packages',
        severity: 'error',
        comment: '`domain/` must stay free of frameworks, database drivers, Node I/O built-ins, and external SDKs.',
        from: { path: `${root}domains/[^/]+/domain/` },
        to: {
          dependencyTypes: ['core', 'npm'],
          path: `(^node:|${ioPackageRegex})`,
        },
      },
      {
        name: 'hexagonal-application-no-adapters',
        severity: 'error',
        comment: '`application/` depends only on `domain/` and its port interfaces, never on concrete `adapters/` or `app`.',
        from: { path: `${root}domains/[^/]+/application/` },
        to: { path: `${root}domains/[^/]+/adapters/|${root}app\\.` },
      },
    ],
    options: {
      doNotFollow: { path: 'node_modules' },
      tsPreCompilationDeps: true,
      tsConfig: { fileName: 'tsconfig.json' },
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'node', 'default'],
        mainFields: ['main', 'types', 'typings'],
      },
      reporterOptions: {
        text: { highlightFocused: true },
      },
    },
  };
}

export default createArchitectureConfig();
