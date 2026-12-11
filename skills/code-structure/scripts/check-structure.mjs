#!/usr/bin/env node
// check-structure.mjs <dir>... : mechanical structure and boundary check for any source tree,
// app, or monorepo package (not tied to `src/`).
// Enforces domain-first colocation, flat-directory limits, sub-domain prefix clustering,
// vertical-slice boundaries (frontend), and hexagonal boundaries (backend).
// Prints one line per violation, nothing on success. Exit status: 0 = clean, 1 = violations, 2 = usage error.

import fs from 'node:fs';
import path from 'node:path';

// Flat technical dump directories forbidden at any package or app root.
const FLAT_DUMP_DIRS = new Set([
  'components',
  'hooks',
  'services',
  'data',
  'models',
  'repositories',
  'controllers',
]);

// Cross-cutting directories sitting directly under a package/app root (no `shared/` wrapper).
const CROSS_CUTTING_DIRS = new Set(['ui', 'lib', 'translations', 'styles', 'assets', 'config']);

// Source file extensions scanned for imports and structure.
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.astro']);

// Valid public API barrel filenames for a feature or domain slice.
const BARREL_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.mjs'];

// Thresholds applied to every directory recursively (counted in logical units: `Foo.tsx` + `Foo.styles.ts` + `Foo.test.ts` = 1 unit).
const MAX_FLAT_UNITS = 12; // above ~12 sibling modules in one folder, humans lose overview and sub-domains are hiding flat
const CLUSTER_DIR_MIN_UNITS = 6; // small folders (3-5 modules) rarely need extra nesting
const PREFIX_CLUSTER_MIN_UNITS = 3; // 3+ sibling modules sharing a sub-domain prefix (e.g. `rule-*`, `submission-*`) belong in a subfolder

// Packages that perform I/O or belong to delivery frameworks: forbidden inside `domains/<name>/domain/`.
const IO_PACKAGES = [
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

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.astro',
  '.next',
  '.turbo',
  'coverage',
  '.pi',
]);

// Test directories are excluded from flat-dump and production boundary checks.
const TEST_DIRS = new Set(['test', 'tests', '__tests__', 'e2e']);

function failUsage(message) {
  console.error(`usage: node check-structure.mjs <dir>...\n${message}`);
  process.exit(2);
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
  failUsage('Pass one or more directories to check (e.g. `src`, `packages/contracts/src`, or `.`).');
}

const roots = args.map((arg) => {
  const resolved = path.resolve(arg);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    failUsage(`Not a directory: ${arg}`);
  }
  return resolved;
});

const violations = [];
function report(relPath, message) {
  violations.push(`${relPath}: ${message}`);
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function isTestFile(fileName) {
  return /\.(test|spec)\.[^.]+$/.test(fileName);
}

// Group paired files (`Button.tsx`, `Button.styles.ts`, `Button.test.ts`) into one logical unit name.
function logicalUnitStem(fileName) {
  return fileName
    .replace(/\.(styles|test|spec|stories)\.[^.]+$/, '')
    .replace(/\.d\.ts$/, '')
    .replace(/\.[^.]+$/, '');
}

// Normalize simple English plurals (`submissions` -> `submission`, `rules` -> `rule`, `entries` -> `entry`)
// so `rules.ts` groups with `rule-policy.ts` and `submissions.ts` groups with `submission-review.ts`.
function normalizeToken(token) {
  const lower = token.toLowerCase();
  if (lower.endsWith('ies') && lower.length > 4) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) return lower.slice(0, -1);
  return lower;
}

function extractDomainPrefix(stem) {
  if (stem === 'index') return null;

  // Kebab-case or single lowercase word (`submission-review` -> `submission`, `submissions` -> `submission`).
  if (/^[a-z0-9-]+$/.test(stem)) {
    const first = stem.split('-')[0];
    return first.length >= 3 ? normalizeToken(first) : null;
  }

  // PascalCase (`OutlineDrawerItem` -> `outline`, `BioParagraph` -> `bio`).
  const match = stem.match(/^([A-Z][a-z0-9]+)/);
  if (match) {
    const first = match[1];
    return first.length >= 3 ? normalizeToken(first) : null;
  }

  return null;
}

function dirTokens(dirName) {
  return new Set(
    dirName
      .split(/[-_.]/)
      .filter((part) => part.length >= 3)
      .map(normalizeToken)
  );
}

function walkTree(dir, onDir, onFile) {
  onDir(dir);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (TEST_DIRS.has(entry.name)) continue;
      walkTree(full, onDir, onFile);
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name)) && !isTestFile(entry.name)) {
      onFile(full);
    }
  }
}

function countSourceFiles(dir) {
  let count = 0;
  walkTree(
    dir,
    () => {},
    () => {
      count += 1;
    }
  );
  return count;
}

// Detect whether a directory is a source root (the user-passed root, a `src/` or `app/` directory,
// or a direct package root under `packages/<name>/` or `apps/<name>/` with no `src/`).
function isSourceRoot(dir, scanRoot) {
  if (dir === scanRoot) return true;
  const base = path.basename(dir);
  if (base === 'src' || base === 'app') return true;
  const parentBase = path.basename(path.dirname(dir));
  if ((parentBase === 'packages' || parentBase === 'apps') && !fs.existsSync(path.join(dir, 'src'))) {
    return true;
  }
  return false;
}

// 4. Parse imports from source files (for `.astro`, only the frontmatter between `---` fences and `<script>` blocks).
function getScannableCode(filePath, content) {
  if (path.extname(filePath) !== '.astro') return content;
  const parts = [];
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (frontmatter) parts.push(frontmatter[1]);
  for (const script of content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    parts.push(script[1]);
  }
  return parts.join('\n');
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function extractSpecifiers(code) {
  const cleaned = stripComments(code);
  const specifiers = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const regex of patterns) {
    for (const match of cleaned.matchAll(regex)) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function isIoPackage(specifier) {
  if (specifier.startsWith('node:')) return true;
  return IO_PACKAGES.some((pkg) =>
    pkg.endsWith('/') ? specifier.startsWith(pkg) : specifier === pkg || specifier.startsWith(`${pkg}/`)
  );
}

// Find the closest enclosing source root for a file so boundary rules work at any nesting depth (monorepos or single apps).
function findEnclosingSourceRoot(filePath, scanRoot) {
  let cur = path.dirname(filePath);
  while (cur.startsWith(scanRoot)) {
    if (isSourceRoot(cur, scanRoot)) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return scanRoot;
}

function resolveToSourceRootRelative(fromFile, specifier, sourceRoot) {
  let candidate = null;
  if (specifier.startsWith('.')) {
    candidate = path.resolve(path.dirname(fromFile), specifier);
  } else if (specifier.startsWith('@/') || specifier.startsWith('~/')) {
    candidate = path.resolve(sourceRoot, specifier.slice(2));
  } else if (specifier.startsWith('src/')) {
    candidate = path.resolve(sourceRoot, specifier.slice(4));
  } else {
    return null;
  }

  const rel = toPosix(path.relative(sourceRoot, candidate));
  if (rel.startsWith('..')) return null;

  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    for (const barrel of BARREL_FILES) {
      if (fs.existsSync(path.join(candidate, barrel))) {
        return `${rel}/${barrel}`;
      }
    }
    return `${rel}/index`;
  }

  return rel;
}

function isBarrelTarget(slicePrefix, targetRel) {
  const rest = targetRel.slice(slicePrefix.length);
  return rest === '' || /^\/index(\.(ts|tsx|js|mjs))?$/.test(rest);
}

function classify(relPath) {
  const segments = relPath.split('/');
  const top = segments[0];
  if (top === 'features' && segments.length >= 2) {
    return { kind: 'feature', slice: segments[1], layer: null };
  }
  if (top === 'domains' && segments.length >= 2) {
    const layer = segments.length >= 3 && ['domain', 'application', 'adapters'].includes(segments[2]) ? segments[2] : null;
    return { kind: 'domain', slice: segments[1], layer };
  }
  if (CROSS_CUTTING_DIRS.has(top)) {
    return { kind: 'cross-cutting', slice: top, layer: null };
  }
  if (top === 'pages' || top === 'layouts') {
    return { kind: 'entry', slice: top, layer: null };
  }
  if (/^app\.(ts|tsx|js|mjs)$/.test(top)) {
    return { kind: 'app', slice: 'app', layer: null };
  }
  return { kind: 'other', slice: top, layer: null };
}

for (const scanRoot of roots) {
  const labelFor = (fullPath) => {
    const rel = toPosix(path.relative(scanRoot, fullPath));
    return rel === '' ? path.basename(scanRoot) : rel;
  };

  walkTree(
    scanRoot,
    (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });

      // A. Checks at every source root: forbidden flat dump dirs + slice barrels.
      if (isSourceRoot(dir, scanRoot)) {
        for (const entry of entries) {
          if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
          const childFull = path.join(dir, entry.name);

          if (FLAT_DUMP_DIRS.has(entry.name)) {
            const count = countSourceFiles(childFull);
            if (count > 0) {
              report(
                `${labelFor(childFull)}/`,
                `flat technical directory (${count} file${count === 1 ? '' : 's'}); move domain code to features/<domain>/ or domains/<domain>/, shared UI to ui/, and shared utilities to lib/`
              );
            }
          }

          if (entry.name === 'features' || entry.name === 'domains') {
            for (const slice of fs.readdirSync(childFull, { withFileTypes: true })) {
              if (!slice.isDirectory() || IGNORED_DIRS.has(slice.name) || slice.name.startsWith('.')) continue;
              const sliceDir = path.join(childFull, slice.name);
              const hasBarrel = BARREL_FILES.some((name) => fs.existsSync(path.join(sliceDir, name)));
              if (!hasBarrel) {
                report(`${labelFor(sliceDir)}/`, 'missing public API barrel (add index.ts)');
              }
            }
          }
        }
      }

      // B. Universal checks on EVERY directory: flat-file ceiling and sub-domain prefix clustering.
      // Pages and route trees are exempt because filenames map directly to URL segments.
      if (path.basename(dir) === 'pages') return;

      const directFiles = entries
        .filter((e) => e.isFile() && SOURCE_EXTENSIONS.has(path.extname(e.name)) && !isTestFile(e.name))
        .map((e) => e.name);

      const units = new Map();
      for (const fileName of directFiles) {
        const stem = logicalUnitStem(fileName);
        if (stem === 'index') continue;
        const list = units.get(stem) ?? [];
        list.push(fileName);
        units.set(stem, list);
      }

      const unitCount = units.size;
      if (unitCount > MAX_FLAT_UNITS) {
        report(
          `${labelFor(dir)}/`,
          `${unitCount} flat modules in one directory (limit ${MAX_FLAT_UNITS}); group cohesive sub-domains into subdirectories`
        );
      }

      if (unitCount >= CLUSTER_DIR_MIN_UNITS) {
        const ownTokens = dirTokens(path.basename(dir));
        const byPrefix = new Map();
        for (const stem of units.keys()) {
          const prefix = extractDomainPrefix(stem);
          if (!prefix || ownTokens.has(prefix)) continue;
          const list = byPrefix.get(prefix) ?? [];
          list.push(stem);
          byPrefix.set(prefix, list);
        }
        for (const [prefix, grouped] of byPrefix) {
          if (grouped.length >= PREFIX_CLUSTER_MIN_UNITS) {
            report(
              `${labelFor(dir)}/`,
              `${grouped.length} flat modules share prefix "${prefix}" (${grouped.sort().join(', ')}); group into a "${prefix}/" subdirectory or slice`
            );
          }
        }
      }
    },
    (filePath) => {
      const sourceRoot = findEnclosingSourceRoot(filePath, scanRoot);
      const relFromRoot = toPosix(path.relative(sourceRoot, filePath));
      const relLabel = labelFor(filePath);
      const fromInfo = classify(relFromRoot);
      const raw = fs.readFileSync(filePath, 'utf8');
      const specifiers = extractSpecifiers(getScannableCode(filePath, raw));

      for (const specifier of specifiers) {
        const resolved = resolveToSourceRootRelative(filePath, specifier, sourceRoot);
        if (resolved === null) {
          if (fromInfo.kind === 'domain' && fromInfo.layer === 'domain' && isIoPackage(specifier)) {
            report(relLabel, `hexagonal domain layer must not import I/O or framework package "${specifier}"`);
          }
          continue;
        }

        const toInfo = classify(resolved);

        if (
          fromInfo.kind === 'cross-cutting' &&
          (toInfo.kind === 'feature' || toInfo.kind === 'domain' || toInfo.kind === 'entry' || toInfo.kind === 'app')
        ) {
          report(relLabel, `cross-cutting "${fromInfo.slice}/" must not import "${resolved}"`);
        }

        if (fromInfo.kind === 'feature' && toInfo.kind === 'feature' && fromInfo.slice !== toInfo.slice) {
          report(relLabel, `feature "${fromInfo.slice}" must not import feature "${toInfo.slice}" ("${resolved}")`);
        }

        if (toInfo.kind === 'feature' && !(fromInfo.kind === 'feature' && fromInfo.slice === toInfo.slice)) {
          if (!isBarrelTarget(`features/${toInfo.slice}`, resolved)) {
            report(relLabel, `deep import into feature "${toInfo.slice}" ("${resolved}"); import its index.ts barrel`);
          }
        }

        if (toInfo.kind === 'domain' && !(fromInfo.kind === 'domain' && fromInfo.slice === toInfo.slice)) {
          if (!isBarrelTarget(`domains/${toInfo.slice}`, resolved)) {
            report(relLabel, `deep import into domain "${toInfo.slice}" ("${resolved}"); import its index.ts barrel`);
          }
        }

        if (fromInfo.kind === 'domain' && fromInfo.layer === 'domain') {
          if (
            (toInfo.kind === 'domain' &&
              toInfo.slice === fromInfo.slice &&
              (toInfo.layer === 'application' || toInfo.layer === 'adapters')) ||
            toInfo.kind === 'app'
          ) {
            report(relLabel, `hexagonal domain layer must not import "${resolved}"`);
          }
        }

        if (fromInfo.kind === 'domain' && fromInfo.layer === 'application') {
          if (
            (toInfo.kind === 'domain' && toInfo.slice === fromInfo.slice && toInfo.layer === 'adapters') ||
            toInfo.kind === 'app'
          ) {
            report(relLabel, `hexagonal application layer must not import "${resolved}"`);
          }
        }
      }
    }
  );
}

if (violations.length > 0) {
  for (const line of violations.sort()) {
    console.log(line);
  }
  process.exit(1);
}
