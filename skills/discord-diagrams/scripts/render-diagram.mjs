#!/usr/bin/env node
// Render a diagram to an opaque PNG for Discord: Mermaid text through Pele, or a React Flow JSON spec laid out with
// ELK or dagre. With --interactive, a React Flow spec also becomes a self-contained @xyflow/react page.
//
// Usage: node render-diagram.mjs --in <path|-> --out <file.png> [--format auto|pele|mermaid|reactflow]
//          [--theme light|dark] [--title <text>] [--scale <number>] [--interactive <out-dir>]
// Prints one JSON line on success. Exit 1: bad input or a diagram that cannot be drawn. Exit 2: runtime missing.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// ---------------------------------------------------------------------------------------------------------------
// Constants

// Same default and override as setup-renderer.sh, which installs the runtime there, outside the git checkout.
const RENDERER_DIR = process.env.PI_DIAGRAM_RENDERER_DIR || join(homedir(), '.local/share/pi-diagram-renderer');
// The exact command that installs the runtime, printed whenever it is missing.
const SETUP_COMMAND = `sh ${join(dirname(fileURLToPath(import.meta.url)), 'setup-renderer.sh')}`;

// Discord previews an image about 550 px wide: twice that keeps text sharp on Retina screens and in the zoomed viewer.
const MIN_OUTPUT_WIDTH = 1100;
// Retina density for diagrams already wider than the minimum.
const BASE_SCALE = 2;
// Caps the pixel buffer (2400 x 2400 x 4 bytes, about 23 MiB) so a 2 GiB Pot never runs out of memory.
const MAX_OUTPUT_DIMENSION = 2400;
// An explicit --scale may go further, still bounded so one render cannot exhaust a Pot's memory.
const MAX_EXPLICIT_DIMENSION = 8192;
// Upper bounds of a React Flow spec: beyond them a PNG is unreadable and ELK's run time grows fast.
const MAX_NODES = 400;
const MAX_EDGES = 800;
const MAX_FIELDS = 6;
// The interactive page starts with every group collapsed above this many cards: the whole graph no longer reads
// in one view (frontend skill, React Flow section).
const COLLAPSE_ABOVE_CARDS = 30;

// The brand fonts (NextNode DESIGN.md: Plus Jakarta Sans for reading, JetBrains Mono for values), loaded from the
// TTF packages setup-renderer.sh installs. Text is measured from these files, the ones resvg draws with.
const SANS_FAMILY = 'Plus Jakarta Sans';
const MONO_FAMILY = 'JetBrains Mono';
const FONT_FACES = [
  { key: 'sans-400', mono: false, weight: 400, italic: false, file: '@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf' },
  { key: 'sans-400i', mono: false, weight: 400, italic: true, file: '@expo-google-fonts/plus-jakarta-sans/400Regular_Italic/PlusJakartaSans_400Regular_Italic.ttf' },
  { key: 'sans-500', mono: false, weight: 500, italic: false, file: '@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf' },
  { key: 'sans-600', mono: false, weight: 600, italic: false, file: '@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf' },
  { key: 'sans-700', mono: false, weight: 700, italic: false, file: '@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf' },
  { key: 'mono-400', mono: true, weight: 400, italic: false, file: '@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf' },
  { key: 'mono-700', mono: true, weight: 700, italic: false, file: '@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf' },
];

// Pinned CDN modules of the interactive page; the React Flow major version is the one its code was written against.
const CDN = {
  react: 'https://esm.sh/react@19.3.1',
  reactDomClient: 'https://esm.sh/react-dom@19.3.1/client?deps=react@19.3.1',
  xyflow: 'https://esm.sh/@xyflow/react@13.1.0?deps=react@19.3.1,react-dom@19.3.1',
  xyflowCss: 'https://esm.sh/@xyflow/react@13.1.0/dist/style.css',
  elk: 'https://esm.sh/elkjs@0.12.2/lib/elk.bundled.js',
  dagre: 'https://esm.sh/@dagrejs/dagre@3.1.5',
  fonts: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap',
};

// NextNode tokens (design-system/tokens/tokens.css), resolved per theme because resvg evaluates no CSS variable.
const THEMES = {
  light: {
    canvas: '#F5F7FA', surface: '#FFFFFF', sunken: '#E9EBF1', text: '#141A30', muted: '#525A72', subtle: '#61687E',
    border: '#D5D9E3', borderStrong: '#B9BDCB', line: '#61687E', brand: '#0D9488', brandText: '#08786C',
    accent: '#D54407', shadow: 'rgba(20, 26, 48, 0.08)', shadowColor: '#141A30', shadowOpacity: 0.06,
    groupFill: '#E9EBF1', groupOpacity: 0.55, nodeFill: '#F5F7FA',
    status: { ok: '#0D9488', warn: '#FEB550', error: '#D02A3A', info: '#3C445E' },
    series: ['#0D9488', '#141A30', '#5EEAD4', '#80879B', '#0E695F', '#D5D9E3', '#08786C', '#525A72'],
  },
  dark: {
    canvas: '#0A0E1F', surface: '#141A30', sunken: '#060914', text: '#F5F7FA', muted: '#B9BDCB', subtle: '#80879B',
    border: '#252C45', borderStrong: '#3C445E', line: '#80879B', brand: '#2CD0BE', brandText: '#5EEAD4',
    accent: '#D54407', shadow: 'rgba(0, 0, 0, 0.3)', shadowColor: '#000000', shadowOpacity: 0.3,
    groupFill: '#060914', groupOpacity: 0.6, nodeFill: '#252C45',
    status: { ok: '#2CD0BE', warn: '#FEB550', error: '#D02A3A', info: '#D5D9E3' },
    series: ['#2CD0BE', '#F5F7FA', '#08786C', '#61687E', '#9DF3E5', '#3C445E', '#5EEAD4', '#B9BDCB'],
  },
};

// Card geometry in CSS pixels, shared by the PNG and the interactive page's CSS so both lay out the same boxes.
const CARD = {
  border: 1, padX: 14, padY: 12, minWidth: 176, wrapWidth: 264,
  label: { size: 14, weight: 600, line: 20 },
  subtitle: { size: 12, weight: 400, line: 17, gap: 2 },
  badge: { size: 10.5, weight: 600, padX: 6, height: 18, gap: 10 },
  pixel: { size: 8, gap: 8 },
  fields: { gap: 10, top: 8, row: 20, size: 12, minGap: 16 },
};
// Group geometry: a small-caps mono header, then the children inside ELK's padding.
const GROUP = {
  padX: 14, headerY: 12, headerLine: 20, label: { size: 10.5, weight: 400, tracking: 0.84 },
  subtitle: { size: 11.5, weight: 400, gap: 8 }, toggle: 20, toggleGap: 8,
  padding: { top: 44, left: 16, bottom: 16, right: 16 }, collapsedHeight: 68, collapsedMinWidth: 180,
};
// Edge labels: a pill of the surface colour over the line.
const EDGE_LABEL = { size: 11.5, weight: 500, padX: 8, height: 20 };
// Arrowheads at the target end of an edge.
const ARROW = { length: 9, halfWidth: 4.5 };

// ---------------------------------------------------------------------------------------------------------------
// Errors

// An error the user can act on: its message is printed alone, then the process exits with exitCode.
class RenderError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Command line

function readOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        in: { type: 'string' },
        out: { type: 'string' },
        format: { type: 'string', default: 'auto' },
        theme: { type: 'string', default: 'light' },
        title: { type: 'string' },
        scale: { type: 'string' },
        interactive: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch (error) {
    throw new RenderError(`${error.message}\n${USAGE}`);
  }
  const values = parsed.values;
  if (!values.in) throw new RenderError(`--in is required\n${USAGE}`);
  if (!values.out) throw new RenderError(`--out is required\n${USAGE}`);
  if (extname(values.out).toLowerCase() !== '.png') throw new RenderError(`--out must name a .png file: ${values.out}`);
  if (!['auto', 'pele', 'mermaid', 'reactflow'].includes(values.format)) {
    throw new RenderError(`--format must be auto, pele, mermaid or reactflow, not ${values.format}`);
  }
  if (!(values.theme in THEMES)) throw new RenderError(`--theme must be light or dark, not ${values.theme}`);
  let scale;
  if (values.scale !== undefined) {
    scale = Number(values.scale);
    if (!Number.isFinite(scale) || scale <= 0) throw new RenderError(`--scale must be a positive number, not ${values.scale}`);
  }
  return {
    input: values.in,
    output: resolve(values.out),
    format: values.format === 'mermaid' ? 'pele' : values.format,
    theme: values.theme,
    title: values.title?.trim() || undefined,
    scale,
    interactive: values.interactive === undefined ? undefined : resolve(values.interactive),
  };
}

const USAGE = 'usage: node render-diagram.mjs --in <path|-> --out <file.png> [--format auto|pele|mermaid|reactflow] '
  + '[--theme light|dark] [--title <text>] [--scale <number>] [--interactive <out-dir>]';

function readInput(input) {
  try {
    return readFileSync(input === '-' ? 0 : input, 'utf8');
  } catch (error) {
    throw new RenderError(`cannot read ${input === '-' ? 'stdin' : input}: ${error.message}`);
  }
}

// auto: the extension decides (.json, .mmd, .mermaid); otherwise text starting with "{" is a React Flow spec,
// since Mermaid source never starts with a brace.
function detectFormat(requested, input, source) {
  if (requested !== 'auto') return requested;
  const extension = input === '-' ? '' : extname(input).toLowerCase();
  if (extension === '.json') return 'reactflow';
  if (extension === '.mmd' || extension === '.mermaid') return 'pele';
  return source.trimStart().startsWith('{') ? 'reactflow' : 'pele';
}

// ---------------------------------------------------------------------------------------------------------------
// Runtime

async function loadRuntime(format) {
  const require = createRequire(join(RENDERER_DIR, 'package.json'));
  const modules = { pele: 'pele', resvg: '@resvg/resvg-js', elk: 'elkjs/lib/elk.bundled.js', dagre: '@dagrejs/dagre' };
  const resolved = {};
  const missing = [];
  for (const [key, name] of Object.entries(modules)) {
    try {
      resolved[key] = require.resolve(name);
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
      missing.push(name);
    }
  }
  const fontPaths = FONT_FACES.map((face) => join(RENDERER_DIR, 'node_modules', face.file));
  const missingFonts = FONT_FACES.filter((face, index) => !existsSync(fontPaths[index])).map((face) => face.file.split('/')[1]);
  for (const family of new Set(missingFonts)) missing.push(`@expo-google-fonts/${family} font files`);
  if (missing.length > 0) {
    throw new RenderError(`diagram renderer runtime missing in ${RENDERER_DIR} (${missing.join(', ')}): run ${SETUP_COMMAND}`, 2);
  }
  const runtime = { fontPaths, Resvg: require(resolved.resvg).Resvg };
  if (format === 'pele') runtime.pele = await import(pathToFileURL(resolved.pele).href);
  // Only the engine a spec asks for is loaded: ELK's bundle alone adds tens of MiB of heap.
  if (format === 'reactflow') runtime.loadEngine = (layout) => (layout === 'dagre' ? { dagre: require(resolved.dagre) } : { elk: new (require(resolved.elk))() });
  return runtime;
}

// ---------------------------------------------------------------------------------------------------------------
// Fonts and text measurement

// Reads the tables needed to measure text (advance widths per code point, vertical metrics) from a TTF file.
function parseFont(buffer, path) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const tables = new Map();
  const tableCount = view.getUint16(4);
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    tables.set(buffer.toString('latin1', record, record + 4), view.getUint32(record + 8));
  }
  for (const tag of ['head', 'hhea', 'hmtx', 'cmap']) {
    if (!tables.has(tag)) throw new RenderError(`font ${path} has no ${tag} table: run ${SETUP_COMMAND}`, 2);
  }
  const hhea = tables.get('hhea');
  const hmtx = tables.get('hmtx');
  const metricCount = view.getUint16(hhea + 34);
  const glyphOf = readCmap(view, tables.get('cmap'), path);
  const advances = new Map();
  return {
    unitsPerEm: view.getUint16(tables.get('head') + 18),
    ascender: view.getInt16(hhea + 4),
    descender: view.getInt16(hhea + 6),
    // Advance width in font units, or null when the font has no glyph for the code point.
    advance(codePoint) {
      if (!advances.has(codePoint)) {
        const glyph = glyphOf(codePoint);
        advances.set(codePoint, glyph === 0 ? null : view.getUint16(hmtx + 4 * Math.min(glyph, metricCount - 1)));
      }
      return advances.get(codePoint);
    },
  };
}

// Returns a code point -> glyph id lookup from the font's Unicode cmap subtable (format 12, else format 4).
function readCmap(view, cmap, path) {
  let format4 = null;
  let format12 = null;
  const count = view.getUint16(cmap + 2);
  for (let index = 0; index < count; index += 1) {
    const record = cmap + 4 + index * 8;
    const platform = view.getUint16(record);
    const encoding = view.getUint16(record + 2);
    const offset = cmap + view.getUint32(record + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = view.getUint16(offset);
    if (format === 12) format12 = offset;
    if (format === 4 && format4 === null) format4 = offset;
  }
  if (format12 !== null) {
    const groups = view.getUint32(format12 + 12);
    return (codePoint) => {
      let low = 0;
      let high = groups - 1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        const at = format12 + 16 + middle * 12;
        const start = view.getUint32(at);
        const end = view.getUint32(at + 4);
        if (codePoint < start) high = middle - 1;
        else if (codePoint > end) low = middle + 1;
        else return view.getUint32(at + 8) + codePoint - start;
      }
      return 0;
    };
  }
  if (format4 !== null) {
    const segmentsX2 = view.getUint16(format4 + 6);
    const ends = format4 + 14;
    const starts = ends + segmentsX2 + 2;
    const deltas = starts + segmentsX2;
    const rangeOffsets = deltas + segmentsX2;
    return (codePoint) => {
      if (codePoint > 0xffff) return 0;
      for (let segment = 0; segment < segmentsX2; segment += 2) {
        if (codePoint > view.getUint16(ends + segment)) continue;
        const start = view.getUint16(starts + segment);
        if (codePoint < start) return 0;
        const delta = view.getUint16(deltas + segment);
        const rangeOffset = view.getUint16(rangeOffsets + segment);
        if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
        const glyph = view.getUint16(rangeOffsets + segment + rangeOffset + 2 * (codePoint - start));
        return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
      }
      return 0;
    };
  }
  throw new RenderError(`font ${path} has no Unicode cmap: run ${SETUP_COMMAND}`, 2);
}

function loadFonts(fontPaths) {
  const faces = new Map(FONT_FACES.map((face, index) => [face.key, parseFont(readFileSync(fontPaths[index]), fontPaths[index])]));
  // Characters neither family can draw: main() refuses the render rather than ship empty boxes.
  const missing = new Set();
  const faceFor = ({ mono = false, weight = 400, italic = false }) => {
    if (mono) return faces.get(weight >= 600 ? 'mono-700' : 'mono-400');
    if (italic) return faces.get('sans-400i');
    const nearest = [400, 500, 600, 700].reduce((best, step) => (Math.abs(step - weight) < Math.abs(best - weight) ? step : best));
    return faces.get(`sans-${nearest}`);
  };
  // resvg draws a character the requested family lacks with the other loaded family, as measured here.
  const fallbackFor = ({ mono = false, weight = 400 }) => faces.get(mono ? 'sans-400' : weight >= 600 ? 'mono-700' : 'mono-400');
  // Width in pixels of one line of text, without kerning (kerning only narrows Latin text, so this never clips).
  const measure = (text, style) => {
    const face = faceFor(style);
    const fallback = fallbackFor(style);
    let width = 0;
    let count = 0;
    for (const character of text.normalize('NFC')) {
      const codePoint = character.codePointAt(0);
      count += 1;
      const advance = face.advance(codePoint);
      if (advance !== null) {
        width += advance / face.unitsPerEm;
        continue;
      }
      const other = fallback.advance(codePoint);
      if (other !== null) width += other / fallback.unitsPerEm;
      else if (codePoint > 0x20) missing.add(character);
    }
    return width * style.size + (style.tracking ?? 0) * count;
  };
  // Baseline of a line of text centred in a line box, the way CSS places it.
  const baseline = (lineTop, lineHeight, style) => {
    const face = faceFor(style);
    const ascent = (face.ascender * style.size) / face.unitsPerEm;
    const height = ((face.ascender - face.descender) * style.size) / face.unitsPerEm;
    return lineTop + (lineHeight - height) / 2 + ascent;
  };
  // Pele's measurer contract: style is a bit set (1 bold, 2 italic, 4 mono).
  const peleMeasurer = {
    width: (text, size, style) => measure(text, { size, weight: style & 1 ? 700 : 400, italic: Boolean(style & 2), mono: Boolean(style & 4) }),
  };
  return { measure, baseline, peleMeasurer, missing };
}

// Greedy word wrap; a word wider than the line stays whole on its own line and the caller widens the box.
function wrapText(text, maxWidth, style, fonts) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && fonts.measure(candidate, style) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

function widestWord(text, style, fonts) {
  return Math.max(0, ...text.split(/\s+/).filter(Boolean).map((word) => fonts.measure(word, style)));
}

// ---------------------------------------------------------------------------------------------------------------
// SVG helpers

function escapeXml(text) {
  return String(text).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function textElement(text, x, y, style, fill, extra = '') {
  const family = style.mono ? MONO_FAMILY : SANS_FAMILY;
  const tracking = style.tracking ? ` letter-spacing="${style.tracking}"` : '';
  return `<text x="${round(x)}" y="${round(y)}" font-family="${family}" font-size="${style.size}" font-weight="${style.weight ?? 400}" fill="${fill}"${tracking}${extra}>${escapeXml(text)}</text>`;
}

// The token's 0 1px 2px shadow as two faint offset copies of the shape: an SVG filter would make resvg allocate
// full-size layers per card, which costs tens of MiB on a large diagram.
function softShadow(x, y, width, height, radius, theme) {
  return [1, 2].map((offset) => `<rect x="${round(x)}" y="${round(y + offset)}" width="${round(width)}" height="${round(height)}" rx="${radius}" fill="${theme.shadowColor}" fill-opacity="${round(theme.shadowOpacity / offset)}"/>`).join('');
}

// The optional header above a diagram: a teal pixel, the title, and a muted subtitle.
const HEADER = { title: { size: 20, weight: 600 }, titleLine: 28, subtitle: { size: 13, weight: 400 }, subtitleLine: 20, gap: 20 };

function headerBlock(title, subtitle, fonts) {
  if (!title && !subtitle) return { width: 0, height: 0, draw: () => '' };
  const titleOffset = title ? CARD.pixel.size + 10 : 0;
  const width = Math.max(
    title ? titleOffset + fonts.measure(title, HEADER.title) : 0,
    subtitle ? fonts.measure(subtitle, HEADER.subtitle) : 0,
  );
  const height = (title ? HEADER.titleLine : 0) + (subtitle ? HEADER.subtitleLine : 0) + HEADER.gap;
  const draw = (x, y, theme) => {
    let svg = '';
    let top = y;
    if (title) {
      svg += `<rect x="${x}" y="${round(top + (HEADER.titleLine - CARD.pixel.size) / 2)}" width="${CARD.pixel.size}" height="${CARD.pixel.size}" fill="${theme.brand}" shape-rendering="crispEdges"/>`;
      svg += textElement(title, x + titleOffset, fonts.baseline(top, HEADER.titleLine, HEADER.title), HEADER.title, theme.text);
      top += HEADER.titleLine;
    }
    if (subtitle) svg += textElement(subtitle, x, fonts.baseline(top, HEADER.subtitleLine, HEADER.subtitle), HEADER.subtitle, theme.muted);
    return svg;
  };
  return { width, height, draw };
}

// ---------------------------------------------------------------------------------------------------------------
// Rasterizing

function chooseScale(width, height, requested) {
  const largest = Math.max(width, height);
  if (requested !== undefined) {
    if (largest * requested > MAX_EXPLICIT_DIMENSION) {
      throw new RenderError(`--scale ${requested} makes a ${Math.round(largest * requested)} px image: keep it under ${MAX_EXPLICIT_DIMENSION} px`);
    }
    return requested;
  }
  return Math.min(Math.max(BASE_SCALE, MIN_OUTPUT_WIDTH / width), MAX_OUTPUT_DIMENSION / largest);
}

function rasterize(Resvg, drawing, theme, fontPaths, requestedScale) {
  const scale = chooseScale(drawing.width, drawing.height, requestedScale);
  const resvg = new Resvg(drawing.svg, {
    fitTo: { mode: 'width', value: Math.round(drawing.width * scale) },
    background: theme.canvas,
    // Only the bundled brand fonts: scanning system fonts costs about 190 MiB on a Mac with many fonts, and a Pot has
    // none, so the result would differ by machine. Text was measured from these same files.
    font: { loadSystemFonts: false, fontFiles: fontPaths, defaultFontFamily: SANS_FAMILY, sansSerifFamily: SANS_FAMILY, monospaceFamily: MONO_FAMILY },
    shapeRendering: 2,
    textRendering: 1,
  });
  const image = resvg.render();
  return { png: image.asPng(), width: image.width, height: image.height };
}

// ---------------------------------------------------------------------------------------------------------------
// Mermaid through Pele

function drawPele(pele, source, theme, fonts, title) {
  if (!pele.supports(source)) {
    throw new RenderError(`Pele does not support this diagram (type ${pele.detectType(source) ?? 'not recognized'}): no other renderer is used. Rewrite it as a diagram type Pele supports (https://pele.run).`);
  }
  let result;
  try {
    result = pele.render(source, {
      fontFamily: SANS_FAMILY, fontFamilyMono: MONO_FAMILY, fontSize: 16, padding: 24, responsive: false,
      measurer: fonts.peleMeasurer,
    });
  } catch (error) {
    if (error instanceof pele.PeleError) {
      const where = error.line ? ` at line ${error.line}, column ${error.column}` : '';
      // Pele's message usually ends with the snippet already: add it only when it does not.
      const snippet = error.snippet && !error.message.includes(error.snippet) ? `\n${error.snippet}` : '';
      throw new RenderError(`Pele refused the diagram (${error.code}${error.mermaidType ? `, ${error.mermaidType}` : ''})${where}: ${error.message}${snippet}`);
    }
    throw error;
  }
  const svg = resolvePeleSvg(result.svg, peleVariables(theme));
  return frameDiagram(svg, result.width, result.height, theme, fonts, title);
}

// The values of Pele's theme variables (https://pele.run/theming) for one NextNode theme.
function peleVariables(theme) {
  const variables = {
    '--pele-bg': theme.surface, '--pele-fg': theme.text, '--pele-muted': theme.muted, '--pele-line': theme.line,
    '--pele-surface': theme.nodeFill, '--pele-surface-alt': theme.sunken, '--pele-border': theme.borderStrong,
    '--pele-accent': theme.brand, '--pele-radius': '4px', '--pele-font': SANS_FAMILY, '--pele-font-mono': MONO_FAMILY,
    '--pele-error': theme.status.error, '--pele-critical': theme.status.error,
    '--pele-fg-on-light': '#141A30', '--pele-fg-on-dark': '#F5F7FA',
    '--pele-title-weight': '700', '--pele-heading-weight': '700', '--pele-bold-weight': '700',
  };
  theme.series.forEach((color, index) => { variables[`--pele-series-${index + 1}`] = color; });
  return variables;
}

// SVG presentation properties that resvg reads as attributes; a style declaration of these becomes an attribute.
const PRESENTATION_PROPERTIES = new Set([
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-linecap', 'stroke-linejoin', 'opacity', 'color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'letter-spacing', 'word-spacing', 'text-anchor', 'text-decoration', 'dominant-baseline', 'display', 'visibility',
  'direction', 'rx', 'ry',
]);

// resvg evaluates neither var() nor geometry in style (rx:var(--_r)): replace every variable with its value for the
// theme and move style declarations to attributes, so fills, strokes, radii and fonts render as in a browser.
function resolvePeleSvg(svg, themeVariables) {
  const root = /^<svg\b[^>]*>/.exec(svg);
  if (!root) throw new RenderError('Pele returned no <svg> root element');
  const variables = new Map(Object.entries(themeVariables));
  // Pele declares its private --_* aliases (and diagram-level overrides) on the root, below the theme in the cascade.
  for (const [name, value] of parseDeclarations(readAttribute(root[0], 'style') ?? '')) {
    if (name.startsWith('--')) variables.set(name, value);
  }
  const resolved = svg.replace(/<[a-zA-Z][^>]*>/g, (tag) => rewriteTag(tag, variables));
  const leftover = /<[a-zA-Z][^>]*var\(--[^>]*>/.exec(resolved);
  if (leftover) throw new RenderError(`a CSS variable is left unresolved in Pele's output: ${leftover[0].slice(0, 200)}`);
  return resolved;
}

function readAttribute(tag, name) {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match ? match[1] : null;
}

function parseDeclarations(style) {
  const declarations = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index <= style.length; index += 1) {
    const character = style[index];
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if ((character === ';' && depth === 0) || index === style.length) {
      const declaration = style.slice(start, index);
      const colon = declaration.indexOf(':');
      if (colon > 0) declarations.push([declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()]);
      start = index + 1;
    }
  }
  return declarations;
}

function resolveCssValue(value, variables, depth = 0) {
  if (depth > 16) throw new RenderError(`CSS variables nest too deep in Pele's output: ${value}`);
  let output = '';
  let cursor = 0;
  for (;;) {
    const start = value.indexOf('var(', cursor);
    if (start < 0) return output + value.slice(cursor);
    let level = 0;
    let end = start + 3;
    for (; end < value.length; end += 1) {
      if (value[end] === '(') level += 1;
      if (value[end] === ')' && --level === 0) break;
    }
    if (end >= value.length) throw new RenderError(`unbalanced var() in Pele's output: ${value}`);
    const inner = value.slice(start + 4, end);
    const comma = topLevelComma(inner);
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const raw = variables.has(name) ? variables.get(name) : comma < 0 ? undefined : inner.slice(comma + 1).trim();
    if (raw === undefined) throw new RenderError(`Pele's output uses ${name}, which has no value and no fallback`);
    output += value.slice(cursor, start) + resolveCssValue(raw, variables, depth + 1);
    cursor = end + 1;
  }
}

function topLevelComma(text) {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') depth -= 1;
    if (text[index] === ',' && depth === 0) return index;
  }
  return -1;
}

function rewriteTag(tag, variables) {
  let rewritten = tag.replace(/(\s)([\w:-]+)="([^"]*)"/g, (whole, space, name, value) => (
    value.includes('var(') ? `${space}${name}="${resolveCssValue(value, variables)}"` : whole
  ));
  const style = readAttribute(rewritten, 'style');
  if (style === null) return rewritten;
  const attributes = new Map();
  const kept = [];
  const declarations = parseDeclarations(style).filter(([name]) => !name.startsWith('--'));
  const hasFamily = declarations.some(([name]) => name === 'font-family');
  for (const [name, value] of declarations) {
    if (name === 'font') {
      // The shorthand Pele writes is "<size>px <family>"; an explicit font-family declaration wins over its family.
      const match = /^([\d.]+)px\s+(.+)$/.exec(value);
      if (!match) throw new RenderError(`unexpected font shorthand in Pele's output: ${value}`);
      attributes.set('font-size', match[1]);
      if (!hasFamily) attributes.set('font-family', match[2]);
    } else if (PRESENTATION_PROPERTIES.has(name)) {
      attributes.set(name, name === 'rx' || name === 'ry' ? value.replace(/px$/, '') : value);
    } else {
      kept.push(`${name}:${value}`);
    }
  }
  rewritten = rewritten.replace(/\sstyle="[^"]*"/, '');
  // A CSS declaration overrides the attribute of the same name, as in a browser.
  for (const name of attributes.keys()) rewritten = rewritten.replace(new RegExp(`\\s${name}="[^"]*"`), '');
  const added = [...attributes].map(([name, value]) => ` ${name}="${value.replace(/"/g, "'")}"`).join('')
    + (kept.length > 0 ? ` style="${kept.join(';')}"` : '');
  return rewritten.replace(/(\/?>)$/, `${added}$1`);
}

// Places Pele's SVG on a card on the paper canvas, under the optional title.
function frameDiagram(svg, width, height, theme, fonts, title) {
  const margin = 28;
  const header = headerBlock(title, undefined, fonts);
  const contentWidth = Math.max(width, header.width);
  const canvasWidth = Math.ceil(contentWidth + 2 * margin);
  const canvasHeight = Math.ceil(margin + header.height + height + margin);
  const cardY = margin + header.height;
  const nested = svg.replace(/^<svg\b/, `<svg x="${margin}" y="${cardY}"`);
  const framed = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}">`
    + `<rect width="${canvasWidth}" height="${canvasHeight}" fill="${theme.canvas}"/>`
    + header.draw(margin, margin, theme)
    + softShadow(margin, cardY, width, height, 8, theme)
    + `<rect x="${margin + 0.5}" y="${cardY + 0.5}" width="${width - 1}" height="${height - 1}" rx="8" fill="${theme.surface}" stroke="${theme.border}"/>`
    + nested
    + '</svg>';
  return { svg: framed, width: canvasWidth, height: canvasHeight };
}

// ---------------------------------------------------------------------------------------------------------------
// React Flow spec: validation

const TOP_KEYS = new Set(['title', 'subtitle', 'direction', 'layout', 'nodes', 'edges']);
const CARD_KEYS = new Set(['id', 'type', 'label', 'parentId', 'subtitle', 'badge', 'status', 'accent', 'fields', 'details']);
const GROUP_KEYS = new Set(['id', 'type', 'label', 'parentId', 'subtitle', 'details']);
const EDGE_KEYS = new Set(['id', 'source', 'target', 'label', 'animated', 'dashed']);
const STATUSES = new Set(['ok', 'warn', 'error', 'info']);

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSpec(source) {
  let spec;
  try {
    spec = JSON.parse(source);
  } catch (error) {
    throw new RenderError(`the React Flow spec is not valid JSON: ${error.message}`);
  }
  return validateSpec(spec);
}

// Checks the whole spec and reports every problem at once; returns the normalized model.
function validateSpec(spec) {
  const errors = [];
  const fail = (message) => errors.push(message);
  if (!isObject(spec)) throw new RenderError('the React Flow spec must be a JSON object with a "nodes" array');
  for (const key of Object.keys(spec)) if (!TOP_KEYS.has(key)) fail(`unknown top-level key "${key}"`);
  const optionalString = (value, where) => {
    if (value !== undefined && typeof value !== 'string') fail(`${where} must be a string`);
    return typeof value === 'string' && value.trim() ? value : undefined;
  };
  const title = optionalString(spec.title, '"title"');
  const subtitle = optionalString(spec.subtitle, '"subtitle"');
  if (spec.direction !== undefined && spec.direction !== 'LR' && spec.direction !== 'TB') fail('"direction" must be "LR" or "TB"');
  if (spec.layout !== undefined && spec.layout !== 'elk' && spec.layout !== 'dagre') fail('"layout" must be "elk" or "dagre"');

  if (!Array.isArray(spec.nodes) || spec.nodes.length === 0) {
    fail('"nodes" must be a non-empty array');
  } else if (spec.nodes.length > MAX_NODES) {
    fail(`"nodes" has ${spec.nodes.length} entries: at most ${MAX_NODES} fit in a readable diagram`);
  }
  const nodes = [];
  const byId = new Map();
  for (const [index, raw] of (Array.isArray(spec.nodes) ? spec.nodes : []).entries()) {
    const where = `nodes[${index}]`;
    if (!isObject(raw)) {
      fail(`${where} must be an object`);
      continue;
    }
    const type = raw.type ?? 'card';
    if (type !== 'card' && type !== 'group') fail(`${where}.type must be "card" or "group"`);
    const allowed = type === 'group' ? GROUP_KEYS : CARD_KEYS;
    for (const key of Object.keys(raw)) {
      if (!allowed.has(key)) fail(`${where} has key "${key}", which a ${type === 'group' ? 'group' : 'card'} does not take`);
    }
    if (typeof raw.id !== 'string' || raw.id.trim() === '') {
      fail(`${where}.id must be a non-empty string`);
      continue;
    }
    if (byId.has(raw.id)) fail(`${where}.id "${raw.id}" is used by another node`);
    if (typeof raw.label !== 'string' || raw.label.trim() === '') fail(`${where} ("${raw.id}") needs a non-empty "label" string`);
    if (raw.parentId !== undefined && typeof raw.parentId !== 'string') fail(`${where}.parentId must be a string`);
    if (raw.status !== undefined && !STATUSES.has(raw.status)) fail(`${where}.status must be "ok", "warn", "error" or "info"`);
    if (raw.accent !== undefined && typeof raw.accent !== 'boolean') fail(`${where}.accent must be a boolean`);
    const fields = [];
    if (raw.fields !== undefined) {
      if (!Array.isArray(raw.fields)) fail(`${where}.fields must be an array`);
      else if (raw.fields.length > MAX_FIELDS) fail(`${where}.fields has ${raw.fields.length} rows: at most ${MAX_FIELDS} keep a card compact`);
      for (const [fieldIndex, field] of (Array.isArray(raw.fields) ? raw.fields : []).entries()) {
        const fieldWhere = `${where}.fields[${fieldIndex}]`;
        if (!isObject(field) || Object.keys(field).some((key) => key !== 'label' && key !== 'value')) {
          fail(`${fieldWhere} must be an object with only "label" and "value"`);
        } else if (typeof field.label !== 'string' || field.label.trim() === '' || typeof field.value !== 'string') {
          fail(`${fieldWhere} needs a non-empty "label" string and a "value" string`);
        } else {
          fields.push({ label: field.label, value: field.value });
        }
      }
    }
    const node = {
      id: raw.id,
      type: type === 'group' ? 'group' : 'card',
      label: typeof raw.label === 'string' ? raw.label.trim() : '',
      parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
      subtitle: optionalString(raw.subtitle, `${where}.subtitle`) ?? null,
      details: optionalString(raw.details, `${where}.details`) ?? null,
      badge: optionalString(raw.badge, `${where}.badge`) ?? null,
      status: STATUSES.has(raw.status) ? raw.status : null,
      accent: raw.accent === true,
      fields,
    };
    byId.set(node.id, node);
    nodes.push(node);
  }

  for (const node of nodes) {
    if (node.parentId === null) continue;
    const parent = byId.get(node.parentId);
    if (!parent) fail(`node "${node.id}" has parentId "${node.parentId}", which is not a node`);
    else if (parent.type !== 'group') fail(`node "${node.id}" has parentId "${node.parentId}", which is not a group: set "type": "group" on it`);
    else if (node.parentId === node.id) fail(`node "${node.id}" is its own parent`);
  }
  const ancestors = (id) => {
    const chain = [];
    const seen = new Set([id]);
    for (let current = byId.get(id)?.parentId; current; current = byId.get(current)?.parentId) {
      if (seen.has(current)) return null;
      seen.add(current);
      chain.push(current);
    }
    return chain;
  };
  for (const node of nodes) if (ancestors(node.id) === null) fail(`node "${node.id}" is in a parentId cycle`);
  const hasChild = new Set(nodes.map((node) => node.parentId).filter(Boolean));
  for (const node of nodes) if (node.type === 'group' && !hasChild.has(node.id)) fail(`group "${node.id}" has no child node`);
  const accents = nodes.filter((node) => node.accent).map((node) => node.id);
  if (accents.length > 1) fail(`only one node may have "accent": true (Ember marks the one focus of a view), not ${accents.join(', ')}`);
  const grouped = nodes.some((node) => node.type === 'group' || node.parentId !== null);
  if (spec.layout === 'dagre' && grouped) fail('"layout": "dagre" cannot draw groups (type "group" or parentId): use "layout": "elk"');

  if (spec.edges !== undefined && !Array.isArray(spec.edges)) fail('"edges" must be an array');
  const rawEdges = Array.isArray(spec.edges) ? spec.edges : [];
  if (rawEdges.length > MAX_EDGES) fail(`"edges" has ${rawEdges.length} entries: at most ${MAX_EDGES}`);
  const edges = [];
  const edgeIds = new Set(rawEdges.filter((edge) => isObject(edge) && typeof edge.id === 'string').map((edge) => edge.id));
  const usedEdgeIds = new Set();
  for (const [index, raw] of rawEdges.entries()) {
    const where = `edges[${index}]`;
    if (!isObject(raw)) {
      fail(`${where} must be an object`);
      continue;
    }
    for (const key of Object.keys(raw)) if (!EDGE_KEYS.has(key)) fail(`${where} has unknown key "${key}"`);
    let id = raw.id;
    if (id !== undefined && (typeof id !== 'string' || id.trim() === '')) fail(`${where}.id must be a non-empty string`);
    if (typeof id === 'string' && usedEdgeIds.has(id)) fail(`${where}.id "${id}" is used by another edge`);
    if (typeof id !== 'string') {
      let counter = index + 1;
      while (edgeIds.has(`e${counter}`) || usedEdgeIds.has(`e${counter}`)) counter += 1;
      id = `e${counter}`;
    }
    usedEdgeIds.add(id);
    for (const end of ['source', 'target']) {
      if (typeof raw[end] !== 'string') fail(`${where}.${end} must be a node id`);
      else if (!byId.has(raw[end])) fail(`${where}.${end} "${raw[end]}" is not a node`);
    }
    if (raw.source === raw.target && typeof raw.source === 'string') fail(`${where} goes from "${raw.source}" to itself`);
    const sourceAncestors = byId.has(raw.source) ? ancestors(raw.source) ?? [] : [];
    const targetAncestors = byId.has(raw.target) ? ancestors(raw.target) ?? [] : [];
    if (sourceAncestors.includes(raw.target) || targetAncestors.includes(raw.source)) {
      fail(`${where} joins a node to a group that contains it ("${raw.source}" -> "${raw.target}")`);
    }
    if (raw.label !== undefined && typeof raw.label !== 'string') fail(`${where}.label must be a string`);
    for (const flag of ['animated', 'dashed']) {
      if (raw[flag] !== undefined && typeof raw[flag] !== 'boolean') fail(`${where}.${flag} must be a boolean`);
    }
    edges.push({
      id, source: raw.source, target: raw.target,
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : null,
      animated: raw.animated === true, dashed: raw.dashed === true,
    });
  }

  if (errors.length > 0) throw new RenderError(`invalid React Flow spec:\n- ${errors.join('\n- ')}`);
  return { title: title ?? null, subtitle: subtitle ?? null, direction: spec.direction ?? 'LR', layout: spec.layout ?? 'elk', nodes, edges };
}

// ---------------------------------------------------------------------------------------------------------------
// React Flow spec: sizes

// The geometry of one card: its size and where each piece of text sits. The interactive page's CSS mirrors it.
function cardGeometry(node, fonts) {
  const label = { ...CARD.label };
  const subtitle = { ...CARD.subtitle };
  const badge = { size: CARD.badge.size, weight: CARD.badge.weight };
  const field = { size: CARD.fields.size, weight: 400 };
  const value = { size: CARD.fields.size, weight: 400, mono: true };
  const pixelWidth = node.status ? CARD.pixel.size + CARD.pixel.gap : 0;
  const badgeWidth = node.badge ? fonts.measure(node.badge, badge) + 2 * CARD.badge.padX : 0;
  const badgeSpace = node.badge ? badgeWidth + CARD.badge.gap : 0;
  const fieldsWidth = Math.max(0, ...node.fields.map((row) => fonts.measure(row.label, field) + CARD.fields.minGap + fonts.measure(row.value, value)));
  const natural = Math.max(
    pixelWidth + fonts.measure(node.label, label) + badgeSpace,
    node.subtitle ? Math.max(...node.subtitle.split('\n').map((line) => fonts.measure(line, subtitle))) : 0,
  );
  const minContent = CARD.minWidth - 2 * (CARD.padX + CARD.border);
  const contentWidth = Math.ceil(Math.max(
    minContent,
    Math.min(natural, CARD.wrapWidth),
    fieldsWidth,
    pixelWidth + widestWord(node.label, label, fonts) + badgeSpace,
    node.subtitle ? widestWord(node.subtitle, subtitle, fonts) : 0,
  ));
  const labelLines = wrapText(node.label, contentWidth - pixelWidth - badgeSpace, label, fonts);
  const subtitleLines = node.subtitle ? wrapText(node.subtitle, contentWidth, subtitle, fonts) : [];
  const top = CARD.border + CARD.padY;
  const subtitleTop = top + labelLines.length * CARD.label.line + (subtitleLines.length > 0 ? CARD.subtitle.gap : 0);
  const fieldsTop = subtitleTop + subtitleLines.length * CARD.subtitle.line + CARD.fields.gap;
  const bottom = node.fields.length > 0
    ? fieldsTop + 1 + CARD.fields.top + node.fields.length * CARD.fields.row
    : subtitleTop + subtitleLines.length * CARD.subtitle.line;
  return {
    width: contentWidth + 2 * (CARD.padX + CARD.border),
    height: Math.ceil(bottom + CARD.padY + CARD.border),
    contentWidth, pixelWidth, badgeWidth, labelLines, subtitleLines, top, subtitleTop, fieldsTop,
  };
}

function groupHeader(node, fonts) {
  const labelText = node.label.toUpperCase();
  const label = { size: GROUP.label.size, weight: GROUP.label.weight, mono: true, tracking: GROUP.label.tracking };
  const subtitle = { size: GROUP.subtitle.size, weight: GROUP.subtitle.weight };
  const labelWidth = fonts.measure(labelText, label);
  const subtitleWidth = node.subtitle ? GROUP.subtitle.gap + fonts.measure(node.subtitle, subtitle) : 0;
  // The interactive page adds a collapse toggle before the label: the PNG reserves the same width so both lay out alike.
  const width = Math.ceil(2 * GROUP.padX + GROUP.toggle + GROUP.toggleGap + labelWidth + subtitleWidth);
  return { labelText, label, subtitle, width };
}

// Sizes the layout engines need: every card, every group's header (expanded and collapsed), every edge label.
function measureModel(model, fonts) {
  const sizes = { cards: {}, groups: {}, edgeLabels: {} };
  const childCount = new Map();
  for (const node of model.nodes) if (node.parentId) childCount.set(node.parentId, (childCount.get(node.parentId) ?? 0) + 1);
  for (const node of model.nodes) {
    if (node.type === 'card') {
      const geometry = cardGeometry(node, fonts);
      sizes.cards[node.id] = { width: geometry.width, height: geometry.height };
    } else {
      const header = groupHeader(node, fonts);
      const countText = `${childCount.get(node.id)} inside`;
      const collapsedWidth = Math.max(GROUP.collapsedMinWidth, header.width, Math.ceil(2 * GROUP.padX + fonts.measure(countText, CARD.subtitle)));
      sizes.groups[node.id] = { minWidth: header.width, collapsed: { width: collapsedWidth, height: GROUP.collapsedHeight } };
    }
  }
  for (const edge of model.edges) {
    if (!edge.label) continue;
    sizes.edgeLabels[edge.id] = { width: Math.ceil(fonts.measure(edge.label, EDGE_LABEL) + 2 * EDGE_LABEL.padX), height: EDGE_LABEL.height };
  }
  return sizes;
}

// ---------------------------------------------------------------------------------------------------------------
// React Flow spec: layout
//
// These functions run both here and in the interactive page, which embeds their source (Function.toString): they
// use only their arguments, each other and JavaScript built-ins.

// Which nodes and edges show when some groups are collapsed: a collapsed group stands for everything inside it.
function visibleGraph(model, collapsed) {
  const parentOf = new Map(model.nodes.map((node) => [node.id, node.parentId]));
  const owner = (id) => {
    let result = id;
    for (let current = parentOf.get(id); current; current = parentOf.get(current)) if (collapsed.has(current)) result = current;
    return result;
  };
  const hidden = new Set(model.nodes.filter((node) => owner(node.id) !== node.id).map((node) => node.id));
  const edges = [];
  for (const edge of model.edges) {
    const source = owner(edge.source);
    const target = owner(edge.target);
    if (source !== target) edges.push({ ...edge, source, target });
  }
  return { hidden, edges };
}

async function computeLayout(engines, model, sizes, collapsed) {
  const visible = visibleGraph(model, collapsed);
  if (model.layout === 'dagre') return layoutWithDagre(engines.dagre, model, sizes, visible);
  const graph = buildElkGraph(model, sizes, collapsed, visible);
  return readElkLayout(await engines.elk.layout(graph));
}

function buildElkGraph(model, sizes, collapsed, visible) {
  const direction = model.direction === 'TB' ? 'DOWN' : 'RIGHT';
  // Generous, even spacing: layers far enough apart for edge labels, edges kept clear of cards they pass.
  const spacing = {
    'elk.direction': direction,
    'elk.spacing.nodeNode': '36',
    'elk.layered.spacing.nodeNodeBetweenLayers': '72',
    'elk.spacing.edgeNode': '24',
    'elk.spacing.edgeEdge': '14',
    'elk.layered.spacing.edgeNodeBetweenLayers': '24',
    'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
    'elk.spacing.edgeLabel': '6',
    'elk.spacing.componentComponent': '56',
  };
  const children = new Map();
  for (const node of model.nodes) {
    if (visible.hidden.has(node.id)) continue;
    const key = node.parentId ?? '';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(node);
  }
  const toElk = (node) => {
    if (node.type === 'group' && !collapsed.has(node.id)) {
      const padding = '[top=44,left=16,bottom=16,right=16]';
      return {
        id: node.id,
        layoutOptions: { ...spacing, 'elk.padding': padding, 'elk.nodeSize.constraints': 'MINIMUM_SIZE', 'elk.nodeSize.minimum': `(${sizes.groups[node.id].minWidth}, 80)` },
        children: (children.get(node.id) ?? []).map(toElk),
      };
    }
    const size = node.type === 'group' ? sizes.groups[node.id].collapsed : sizes.cards[node.id];
    return { id: node.id, width: size.width, height: size.height };
  };
  return {
    id: '__root',
    layoutOptions: {
      ...spacing,
      'elk.algorithm': 'layered',
      // Keeps the author's node order where it does not cost crossings; ELK allows it on the root only.
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.json.edgeCoords': 'ROOT',
      'elk.json.shapeCoords': 'ROOT',
      'elk.edgeLabels.placement': 'CENTER',
      'elk.padding': '[top=0,left=0,bottom=0,right=0]',
    },
    children: (children.get('') ?? []).map(toElk),
    edges: visible.edges.map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
      // Inline: the label pill sits on its edge rather than beside it (an option of the label, not of the graph).
      labels: edge.label ? [{ id: `${edge.id}::label`, text: edge.label, ...sizes.edgeLabels[edge.id], layoutOptions: { 'elk.edgeLabels.inline': 'true' } }] : [],
    })),
  };
}

// Absolute boxes of every node and the route of every edge, from ELK's result.
function readElkLayout(result) {
  const nodes = {};
  const edges = {};
  const visit = (container) => {
    for (const child of container.children ?? []) {
      nodes[child.id] = { x: child.x, y: child.y, width: child.width, height: child.height };
      visit(child);
    }
    for (const edge of container.edges ?? []) {
      const points = [];
      for (const section of edge.sections ?? []) {
        for (const point of [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]) {
          const last = points[points.length - 1];
          if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) points.push({ x: point.x, y: point.y });
        }
      }
      if (points.length < 2) throw new Error(`ELK returned no route for edge ${edge.id}`);
      const label = edge.labels?.[0];
      if (label && (typeof label.x !== 'number' || typeof label.y !== 'number')) throw new Error(`ELK placed no label for edge ${edge.id}`);
      edges[edge.id] = { kind: 'orthogonal', points, label: label ? { x: label.x, y: label.y, width: label.width, height: label.height } : null };
    }
  };
  visit(result);
  return { width: result.width, height: result.height, nodes, edges };
}

function layoutWithDagre(dagre, model, sizes, visible) {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: model.direction === 'TB' ? 'TB' : 'LR', nodesep: 36, ranksep: 72, edgesep: 18, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of model.nodes) graph.setNode(node.id, { width: sizes.cards[node.id].width, height: sizes.cards[node.id].height });
  for (const edge of visible.edges) {
    const label = sizes.edgeLabels[edge.id];
    graph.setEdge(edge.source, edge.target, label ? { width: label.width, height: label.height, labelpos: 'c' } : {}, edge.id);
  }
  dagre.layout(graph);
  const nodes = {};
  for (const id of graph.nodes()) {
    const box = graph.node(id);
    nodes[id] = { x: box.x - box.width / 2, y: box.y - box.height / 2, width: box.width, height: box.height };
  }
  const edges = {};
  for (const key of graph.edges()) {
    const route = graph.edge(key);
    const label = sizes.edgeLabels[key.name];
    edges[key.name] = {
      kind: 'spline',
      points: route.points.map((point) => ({ x: point.x, y: point.y })),
      label: label ? { x: route.x - label.width / 2, y: route.y - label.height / 2, width: label.width, height: label.height } : null,
    };
  }
  return { width: graph.graph().width, height: graph.graph().height, nodes, edges };
}

// An orthogonal polyline with its corners rounded.
function orthogonalPath(points, radius) {
  const format = (value) => Math.round(value * 100) / 100;
  let path = `M${format(points[0].x)},${format(points[0].y)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    const inLength = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r < 0.5) {
      path += `L${format(corner.x)},${format(corner.y)}`;
      continue;
    }
    const before = { x: corner.x - ((corner.x - previous.x) / inLength) * r, y: corner.y - ((corner.y - previous.y) / inLength) * r };
    const after = { x: corner.x + ((next.x - corner.x) / outLength) * r, y: corner.y + ((next.y - corner.y) / outLength) * r };
    path += `L${format(before.x)},${format(before.y)}Q${format(corner.x)},${format(corner.y)} ${format(after.x)},${format(after.y)}`;
  }
  const end = points[points.length - 1];
  return `${path}L${format(end.x)},${format(end.y)}`;
}

// A smooth B-spline through dagre's control points (the curve d3's curveBasis draws).
function basisPath(points) {
  const format = (value) => Math.round(value * 100) / 100;
  if (points.length < 3) return `M${format(points[0].x)},${format(points[0].y)}L${format(points[points.length - 1].x)},${format(points[points.length - 1].y)}`;
  let path = `M${format(points[0].x)},${format(points[0].y)}`;
  const first = points[0];
  const second = points[1];
  path += `L${format((5 * first.x + second.x) / 6)},${format((5 * first.y + second.y) / 6)}`;
  let x0 = first.x;
  let y0 = first.y;
  let x1 = second.x;
  let y1 = second.y;
  const segment = (x, y) => {
    path += `C${format((2 * x0 + x1) / 3)},${format((2 * y0 + y1) / 3)} ${format((x0 + 2 * x1) / 3)},${format((y0 + 2 * y1) / 3)} ${format((x0 + 4 * x1 + x) / 6)},${format((y0 + 4 * y1 + y) / 6)}`;
    x0 = x1;
    y0 = y1;
    x1 = x;
    y1 = y;
  };
  for (let index = 2; index < points.length; index += 1) segment(points[index].x, points[index].y);
  segment(x1, y1);
  return `${path}L${format(x1)},${format(y1)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// React Flow spec: drawing the PNG

// The drawn path stops inside the arrowhead so its round cap never pokes through the tip.
function edgeGeometry(route) {
  const points = route.points.map((point) => ({ ...point }));
  const end = points[points.length - 1];
  const before = points[points.length - 2];
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const direction = { x: (end.x - before.x) / length, y: (end.y - before.y) / length };
  const tip = { ...end };
  const trim = Math.min(ARROW.length - 1, length - 0.5);
  end.x -= direction.x * trim;
  end.y -= direction.y * trim;
  const base = { x: tip.x - direction.x * ARROW.length, y: tip.y - direction.y * ARROW.length };
  const normal = { x: -direction.y * ARROW.halfWidth, y: direction.x * ARROW.halfWidth };
  const arrow = `M${round(tip.x)},${round(tip.y)}L${round(base.x + normal.x)},${round(base.y + normal.y)}L${round(base.x - normal.x)},${round(base.y - normal.y)}Z`;
  const path = route.kind === 'spline' ? basisPath(points) : orthogonalPath(points, 8);
  return { path, arrow };
}

function drawCard(node, box, theme, fonts) {
  const geometry = cardGeometry(node, fonts);
  const x = box.x;
  const y = box.y;
  const left = x + CARD.border + CARD.padX;
  const right = x + box.width - CARD.border - CARD.padX;
  const stroke = node.accent ? theme.accent : theme.border;
  let svg = softShadow(x, y, box.width, box.height, 4, theme)
    + `<rect x="${round(x + 0.5)}" y="${round(y + 0.5)}" width="${round(box.width - 1)}" height="${round(box.height - 1)}" rx="4" fill="${theme.surface}" stroke="${stroke}" stroke-width="${node.accent ? 1.5 : 1}"/>`;
  if (node.status) {
    svg += `<rect x="${round(left)}" y="${round(y + geometry.top + (CARD.label.line - CARD.pixel.size) / 2)}" width="${CARD.pixel.size}" height="${CARD.pixel.size}" fill="${theme.status[node.status]}" shape-rendering="crispEdges"/>`;
  }
  geometry.labelLines.forEach((line, index) => {
    const lineTop = y + geometry.top + index * CARD.label.line;
    svg += textElement(line, left + geometry.pixelWidth, fonts.baseline(lineTop, CARD.label.line, CARD.label), CARD.label, theme.text);
  });
  if (node.badge) {
    const badgeStyle = { size: CARD.badge.size, weight: CARD.badge.weight };
    const badgeTop = y + geometry.top + (CARD.label.line - CARD.badge.height) / 2;
    svg += `<rect x="${round(right - geometry.badgeWidth)}" y="${round(badgeTop)}" width="${round(geometry.badgeWidth)}" height="${CARD.badge.height}" rx="2" fill="${theme.sunken}"/>`;
    svg += textElement(node.badge, right - geometry.badgeWidth / 2, fonts.baseline(badgeTop, CARD.badge.height, badgeStyle), badgeStyle, theme.muted, ' text-anchor="middle"');
  }
  geometry.subtitleLines.forEach((line, index) => {
    const lineTop = y + geometry.subtitleTop + index * CARD.subtitle.line;
    svg += textElement(line, left, fonts.baseline(lineTop, CARD.subtitle.line, CARD.subtitle), CARD.subtitle, theme.muted);
  });
  if (node.fields.length > 0) {
    const ruleY = y + geometry.fieldsTop + 0.5;
    svg += `<line x1="${round(left)}" y1="${round(ruleY)}" x2="${round(right)}" y2="${round(ruleY)}" stroke="${theme.border}" stroke-width="1"/>`;
    const labelStyle = { size: CARD.fields.size, weight: 400 };
    const valueStyle = { size: CARD.fields.size, weight: 400, mono: true };
    node.fields.forEach((row, index) => {
      const lineTop = y + geometry.fieldsTop + 1 + CARD.fields.top + index * CARD.fields.row;
      svg += textElement(row.label, left, fonts.baseline(lineTop, CARD.fields.row, labelStyle), labelStyle, theme.muted);
      svg += textElement(row.value, right, fonts.baseline(lineTop, CARD.fields.row, valueStyle), valueStyle, theme.text, ' text-anchor="end"');
    });
  }
  return svg;
}

function drawGroup(node, box, theme, fonts) {
  const header = groupHeader(node, fonts);
  let svg = `<rect x="${round(box.x + 0.5)}" y="${round(box.y + 0.5)}" width="${round(box.width - 1)}" height="${round(box.height - 1)}" rx="8" fill="${theme.groupFill}" fill-opacity="${theme.groupOpacity}" stroke="${theme.borderStrong}" stroke-dasharray="4 3"/>`;
  const lineTop = box.y + GROUP.headerY;
  const x = box.x + GROUP.padX;
  svg += textElement(header.labelText, x, fonts.baseline(lineTop, GROUP.headerLine, header.label), header.label, theme.muted);
  if (node.subtitle) {
    const subtitleX = x + fonts.measure(header.labelText, header.label) + GROUP.subtitle.gap;
    svg += textElement(node.subtitle, subtitleX, fonts.baseline(lineTop, GROUP.headerLine, header.subtitle), header.subtitle, theme.subtle);
  }
  return svg;
}

function drawEdge(edge, route, theme) {
  const { path, arrow } = edgeGeometry(route);
  const color = edge.animated ? theme.brand : theme.line;
  const dash = edge.dashed ? ' stroke-dasharray="5 4"' : edge.animated ? ' stroke-dasharray="7 5"' : '';
  return `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"${dash}/><path d="${arrow}" fill="${color}"/>`;
}

function drawEdgeLabel(edge, route, theme, fonts) {
  const box = route.label;
  const style = { size: EDGE_LABEL.size, weight: EDGE_LABEL.weight };
  return `<rect x="${round(box.x + 0.5)}" y="${round(box.y + 0.5)}" width="${round(box.width - 1)}" height="${round(box.height - 1)}" rx="4" fill="${theme.surface}" stroke="${theme.border}"/>`
    + textElement(edge.label, box.x + box.width / 2, fonts.baseline(box.y, box.height, style), style, theme.muted, ' text-anchor="middle"');
}

function drawReactFlow(model, layout, theme, fonts, title) {
  const padding = 40;
  const header = headerBlock(title ?? model.title, model.subtitle, fonts);
  const contentWidth = Math.max(layout.width, header.width);
  const width = Math.ceil(contentWidth + 2 * padding);
  const height = Math.ceil(padding + header.height + layout.height + padding);
  const originX = padding + (contentWidth - layout.width) / 2;
  const originY = padding + header.height;
  const at = (box) => ({ ...box, x: box.x + originX, y: box.y + originY });
  const byId = new Map(model.nodes.map((entry) => [entry.id, entry]));
  const depthOf = (node) => {
    let depth = 0;
    for (let current = node.parentId; current; current = byId.get(current).parentId) depth += 1;
    return depth;
  };
  const groups = model.nodes.filter((node) => node.type === 'group').sort((a, b) => depthOf(a) - depthOf(b));
  const cards = model.nodes.filter((node) => node.type === 'card');
  const shifted = (route) => ({
    ...route,
    points: route.points.map((point) => ({ x: point.x + originX, y: point.y + originY })),
    label: route.label ? at(route.label) : null,
  });
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<rect width="${width}" height="${height}" fill="${theme.canvas}"/>`
    + header.draw(padding, padding, theme);
  for (const node of groups) svg += drawGroup(node, at(layout.nodes[node.id]), theme, fonts);
  for (const edge of model.edges) svg += drawEdge(edge, shifted(layout.edges[edge.id]), theme);
  for (const node of cards) svg += drawCard(node, at(layout.nodes[node.id]), theme, fonts);
  for (const edge of model.edges) if (edge.label) svg += drawEdgeLabel(edge, shifted(layout.edges[edge.id]), theme, fonts);
  return { svg: `${svg}</svg>`, width, height };
}

// ---------------------------------------------------------------------------------------------------------------
// React Flow spec: the interactive page

function themeCss(name, theme) {
  return `:root[data-theme="${name}"] {
  color-scheme: ${name};
  --nn-canvas: ${theme.canvas}; --nn-surface: ${theme.surface}; --nn-sunken: ${theme.sunken}; --nn-text: ${theme.text};
  --nn-muted: ${theme.muted}; --nn-subtle: ${theme.subtle}; --nn-border: ${theme.border}; --nn-border-strong: ${theme.borderStrong};
  --nn-line: ${theme.line}; --nn-brand: ${theme.brand}; --nn-brand-text: ${theme.brandText}; --nn-accent: ${theme.accent};
  --nn-shadow: ${theme.shadow}; --nn-group-fill: color-mix(in srgb, ${theme.groupFill} ${theme.groupOpacity * 100}%, transparent);
  --nn-ok: ${theme.status.ok}; --nn-warn: ${theme.status.warn}; --nn-error: ${theme.status.error}; --nn-info: ${theme.status.info};
}`;
}

function pageCss() {
  return `
${themeCss('light', THEMES.light)}
${themeCss('dark', THEMES.dark)}
html, body, #app { height: 100%; margin: 0; }
body { background: var(--nn-canvas); color: var(--nn-text); font: 14px/1.4 "${SANS_FAMILY}", ui-sans-serif, system-ui, sans-serif; }
button, input { font: inherit; color: inherit; }
.nn-flow { position: absolute; inset: 0; }
.nn-flow.is-pending { visibility: hidden; }
.react-flow { --xy-background-color: var(--nn-canvas); --xy-edge-stroke: var(--nn-line); --xy-edge-stroke-width: 1.5;
  --xy-controls-button-background-color: var(--nn-surface); --xy-controls-button-color: var(--nn-text);
  --xy-controls-button-border-color: var(--nn-border); --xy-controls-button-background-color-hover: var(--nn-sunken);
  --xy-minimap-background-color: var(--nn-surface); --xy-minimap-mask-background-color: color-mix(in srgb, var(--nn-canvas) 70%, transparent);
  --xy-attribution-background-color: color-mix(in srgb, var(--nn-canvas) 80%, transparent); }
/* zIndexMode auto lifts edges of grouped nodes by their depth (+1000 when selected): the label layer stays above them.
   It lives in the viewport's own stacking context, so panels and the detail panel still cover it. */
.react-flow__edgelabel-renderer { z-index: 2000; }
.react-flow__node { transition: opacity 160ms ease; }
.react-flow__node.is-dimmed, .react-flow__edge.is-dimmed, .nn-edge-label.is-dimmed { opacity: 0.25; }
.react-flow__node-card, .react-flow__node-group { padding: 0; border: 0; background: none; border-radius: 0; box-shadow: none; }
.react-flow__edge.is-animated .react-flow__edge-path { stroke: var(--nn-brand); }
.react-flow__edge.is-dashed .react-flow__edge-path { stroke-dasharray: 5 4; }
.react-flow__edge.is-focus .react-flow__edge-path { stroke: var(--nn-brand); stroke-width: 2; }
.nn-handle { opacity: 0; pointer-events: none; width: 1px; height: 1px; min-width: 0; min-height: 0; border: 0; }
.nn-card { box-sizing: border-box; background: var(--nn-surface); border: ${CARD.border}px solid var(--nn-border); border-radius: 4px;
  padding: ${CARD.padY}px ${CARD.padX}px; box-shadow: 0 1px 2px var(--nn-shadow); cursor: pointer; }
.nn-card.is-accent { border-color: var(--nn-accent); box-shadow: 0 0 0 0.5px var(--nn-accent), 0 1px 2px var(--nn-shadow); }
.react-flow__node.selected .nn-card, .react-flow__node:focus-visible .nn-card { outline: 2px solid var(--nn-brand); outline-offset: 2px; }
.react-flow__node.is-match .nn-card, .react-flow__node.is-match .nn-group { outline: 2px solid var(--nn-brand); outline-offset: 3px; }
.nn-card-head { display: flex; align-items: flex-start; gap: ${CARD.pixel.gap}px; }
.nn-pixel { flex: none; width: ${CARD.pixel.size}px; height: ${CARD.pixel.size}px; margin-top: ${(CARD.label.line - CARD.pixel.size) / 2}px; }
.nn-pixel.is-ok { background: var(--nn-ok); } .nn-pixel.is-warn { background: var(--nn-warn); }
.nn-pixel.is-error { background: var(--nn-error); } .nn-pixel.is-info { background: var(--nn-info); }
.nn-card-label { flex: 1; min-width: 0; font-size: ${CARD.label.size}px; font-weight: ${CARD.label.weight}; line-height: ${CARD.label.line}px; overflow-wrap: anywhere; }
.nn-badge { flex: none; margin-left: ${CARD.badge.gap - CARD.pixel.gap}px; margin-top: ${(CARD.label.line - CARD.badge.height) / 2}px; padding: 0 ${CARD.badge.padX}px;
  font-size: ${CARD.badge.size}px; font-weight: ${CARD.badge.weight}; line-height: ${CARD.badge.height}px; border-radius: 2px; background: var(--nn-sunken); color: var(--nn-muted); white-space: nowrap; }
.nn-card-subtitle { margin-top: ${CARD.subtitle.gap}px; font-size: ${CARD.subtitle.size}px; line-height: ${CARD.subtitle.line}px; color: var(--nn-muted); overflow-wrap: anywhere; }
.nn-fields { margin: ${CARD.fields.gap}px 0 0; padding-top: ${CARD.fields.top}px; border-top: 1px solid var(--nn-border); }
.nn-field { display: flex; justify-content: space-between; gap: ${CARD.fields.minGap}px; font-size: ${CARD.fields.size}px; line-height: ${CARD.fields.row}px; }
.nn-field dt { color: var(--nn-muted); white-space: nowrap; }
.nn-field dd { margin: 0; font-family: "${MONO_FAMILY}", ui-monospace, monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nn-group { box-sizing: border-box; width: 100%; height: 100%; border: 1px dashed var(--nn-border-strong); border-radius: 8px; background: var(--nn-group-fill); }
.nn-group.is-collapsed { border-style: solid; background: var(--nn-surface); box-shadow: 0 1px 2px var(--nn-shadow); cursor: pointer; }
.nn-group-head { display: flex; align-items: center; gap: ${GROUP.toggleGap}px; padding: ${GROUP.headerY}px ${GROUP.padX}px 0; height: ${GROUP.headerLine}px; white-space: nowrap; }
.nn-group-label { font-family: "${MONO_FAMILY}", ui-monospace, monospace; font-size: ${GROUP.label.size}px; letter-spacing: ${GROUP.label.tracking}px; text-transform: uppercase; color: var(--nn-muted); }
.nn-group-subtitle { margin-left: ${GROUP.subtitle.gap - GROUP.toggleGap}px; font-size: ${GROUP.subtitle.size}px; color: var(--nn-subtle); }
.nn-group-count { padding: 4px ${GROUP.padX}px 0; font-size: ${CARD.subtitle.size}px; line-height: ${CARD.subtitle.line}px; color: var(--nn-muted); }
.nn-icon-button { display: inline-grid; place-items: center; flex: none; width: ${GROUP.toggle}px; height: ${GROUP.toggle}px; padding: 0; border: 1px solid var(--nn-border);
  border-radius: 2px; background: var(--nn-surface); color: var(--nn-muted); cursor: pointer; }
.nn-icon-button:hover { background: var(--nn-sunken); color: var(--nn-text); }
.nn-icon-button:focus-visible, .nn-button:focus-visible, .nn-search input:focus-visible { outline: 2px solid var(--nn-brand); outline-offset: 2px; }
.nn-edge-label { position: absolute; padding: 0 ${EDGE_LABEL.padX - 1}px; font-size: ${EDGE_LABEL.size}px; font-weight: ${EDGE_LABEL.weight}; line-height: ${EDGE_LABEL.height - 2}px;
  color: var(--nn-muted); background: var(--nn-surface); border: 1px solid var(--nn-border); border-radius: 4px; white-space: nowrap; pointer-events: none; transition: opacity 160ms ease; }
.nn-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.nn-title { max-width: min(560px, 50vw); }
.nn-title h1 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 20px; font-weight: 600; line-height: 28px; }
.nn-title h1::before { content: ""; flex: none; width: 8px; height: 8px; background: var(--nn-brand); }
.nn-title p { margin: 0; font-size: 13px; line-height: 20px; color: var(--nn-muted); }
.nn-search { display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border: 1px solid var(--nn-border); border-radius: 4px; background: var(--nn-surface); color: var(--nn-muted); }
.nn-search input { width: 180px; border: 0; outline: 0; background: none; color: var(--nn-text); }
.nn-search output { min-width: 4.5em; font-size: 12px; text-align: right; font-variant-numeric: tabular-nums; }
.nn-button { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border: 1px solid var(--nn-border); border-radius: 4px;
  background: var(--nn-surface); color: var(--nn-text); cursor: pointer; white-space: nowrap; }
.nn-button:hover { background: var(--nn-sunken); }
.nn-panel { position: absolute; z-index: 10; top: 72px; right: 16px; bottom: 16px; width: 320px; overflow: auto; box-sizing: border-box; padding: 16px;
  background: var(--nn-surface); border: 1px solid var(--nn-border); border-radius: 8px; box-shadow: 0 6px 16px -4px var(--nn-shadow); }
.nn-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.nn-panel h2 { margin: 0; font-size: 16px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; }
.nn-panel .nn-kind { margin: 0 0 4px; font-family: "${MONO_FAMILY}", ui-monospace, monospace; font-size: 10.5px; letter-spacing: 0.84px; text-transform: uppercase; color: var(--nn-muted); }
.nn-panel p { margin: 8px 0 0; color: var(--nn-muted); overflow-wrap: anywhere; }
.nn-panel .nn-details { color: var(--nn-text); white-space: pre-wrap; }
.nn-status { display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; }
.nn-status .nn-pixel { margin: 0; }
.nn-panel h3 { margin: 16px 0 6px; font-family: "${MONO_FAMILY}", ui-monospace, monospace; font-size: 10.5px; font-weight: 400; letter-spacing: 0.84px; text-transform: uppercase; color: var(--nn-muted); }
.nn-panel dl { margin: 0; }
.nn-panel ul { margin: 0; padding: 0; list-style: none; }
.nn-panel li button { display: flex; width: 100%; gap: 6px; padding: 4px 0; border: 0; background: none; text-align: left; cursor: pointer; color: var(--nn-brand-text); }
.nn-panel li button span { color: var(--nn-muted); }
.nn-error { margin: 0; padding: 8px 12px; border: 1px solid var(--nn-error); border-radius: 4px; background: var(--nn-surface); color: var(--nn-text); }
.nn-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .react-flow__node, .nn-edge-label { transition: none; } }
`;
}

function buildInteractivePage({ model, sizes, layout, collapsed, theme, title }) {
  const boot = { model, sizes, layout, collapsed: [...collapsed], theme, title, themes: THEMES };
  const data = JSON.stringify(boot).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const shared = [visibleGraph, computeLayout, buildElkGraph, readElkLayout, layoutWithDagre, orthogonalPath, basisPath, runInteractiveApp]
    .map((fn) => fn.toString()).join('\n\n');
  return `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(title ?? 'Diagram')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${CDN.fonts}">
<link rel="stylesheet" href="${CDN.xyflowCss}">
<style>${pageCss()}</style>
</head>
<body>
<div id="app"></div>
<script type="application/json" id="diagram-data">${data}</script>
<script type="module">
import * as React from '${CDN.react}';
import { createRoot } from '${CDN.reactDomClient}';
import * as xyflow from '${CDN.xyflow}';
import ELK from '${CDN.elk}';
import dagre from '${CDN.dagre}';

${shared}

runInteractiveApp({ React, createRoot, xyflow, ELK, dagre }, JSON.parse(document.getElementById('diagram-data').textContent));
</script>
</body>
</html>
`;
}

// The interactive diagram, run in the page. Its source is embedded with Function.toString: it uses only its arguments,
// the shared layout functions above and browser built-ins.
function runInteractiveApp(lib, boot) {
  const { React, createRoot, xyflow, ELK, dagre } = lib;
  const {
    ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Panel, Handle, Position, BaseEdge, EdgeLabelRenderer,
    MarkerType, getSmoothStepPath, useReactFlow, useNodesInitialized, useNodesState,
  } = xyflow;
  const { useState, useMemo, useEffect, useRef, useCallback, createContext, useContext } = React;
  const h = React.createElement;
  const model = boot.model;
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const childrenOf = new Map();
  for (const node of model.nodes) {
    if (!node.parentId) continue;
    if (!childrenOf.has(node.parentId)) childrenOf.set(node.parentId, []);
    childrenOf.get(node.parentId).push(node.id);
  }
  const descendantsOf = (id) => (childrenOf.get(id) ?? []).flatMap((child) => [child, ...descendantsOf(child)]);
  const ancestorsOf = (id) => {
    const chain = [];
    for (let current = byId.get(id)?.parentId; current; current = byId.get(current)?.parentId) chain.push(current);
    return chain;
  };
  const depthOf = (id) => ancestorsOf(id).length;
  const groupIds = model.nodes.filter((node) => node.type === 'group').map((node) => node.id);
  const engines = { elk: new ELK(), dagre };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reduceMotion ? 0 : 320;
  const sourcePosition = model.direction === 'TB' ? Position.Bottom : Position.Right;
  const targetPosition = model.direction === 'TB' ? Position.Top : Position.Left;
  const cx = (...names) => names.filter(Boolean).join(' ');
  const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const searchText = new Map(model.nodes.map((node) => [node.id, fold([node.label, node.subtitle, node.badge, node.details,
    ...node.fields.flatMap((field) => [field.label, field.value])].filter(Boolean).join(' '))]));
  const Actions = createContext(null);

  // Lucide icon paths (ISC), drawn inline so the page needs no icon font.
  const icon = (paths, size = 14) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, paths.map((d, index) => h('path', { key: index, d })));
  const ICONS = {
    chevronDown: ['m6 9 6 6 6-6'], chevronRight: ['m9 18 6-6-6-6'], close: ['M18 6 6 18', 'm6 6 12 12'],
    search: ['m21 21-4.34-4.34', 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z'],
    fit: ['M8 3H5a2 2 0 0 0-2 2v3', 'M21 8V5a2 2 0 0 0-2-2h-3', 'M3 16v3a2 2 0 0 0 2 2h3', 'M16 21h3a2 2 0 0 0 2-2v-3'],
    expand: ['m7 15 5 5 5-5', 'm7 9 5-5 5 5'], collapse: ['m7 20 5-5 5 5', 'm7 4 5 5 5-5'],
    sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'],
    moon: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  };
  const STATUS_WORDS = { ok: 'OK', warn: 'Warning', error: 'Error', info: 'Info' };

  function CardNode({ data }) {
    const node = byId.get(data.id);
    return h('div', { className: cx('nn-card', node.accent && 'is-accent'), style: { width: data.width } },
      h(Handle, { type: 'target', position: targetPosition, className: 'nn-handle', isConnectable: false }),
      h('div', { className: 'nn-card-head' },
        node.status && h('span', { className: `nn-pixel is-${node.status}`, role: 'img', 'aria-label': STATUS_WORDS[node.status] }),
        h('span', { className: 'nn-card-label' }, node.label),
        node.badge && h('span', { className: 'nn-badge' }, node.badge)),
      node.subtitle && h('div', { className: 'nn-card-subtitle' }, node.subtitle),
      node.fields.length > 0 && h('dl', { className: 'nn-fields' }, node.fields.map((field, index) => h('div', { key: index, className: 'nn-field' },
        h('dt', null, field.label), h('dd', null, field.value)))),
      h(Handle, { type: 'source', position: sourcePosition, className: 'nn-handle', isConnectable: false }));
  }

  function GroupNode({ data }) {
    const node = byId.get(data.id);
    const actions = useContext(Actions);
    const count = descendantsOf(node.id).length;
    return h('div', { className: cx('nn-group', data.collapsed && 'is-collapsed') },
      h(Handle, { type: 'target', position: targetPosition, className: 'nn-handle', isConnectable: false }),
      h('div', { className: 'nn-group-head' },
        h('button', {
          type: 'button', className: 'nn-icon-button nodrag', 'aria-expanded': !data.collapsed,
          'aria-label': `${data.collapsed ? 'Expand' : 'Collapse'} ${node.label}`,
          onClick: (event) => { event.stopPropagation(); actions.toggleGroup(node.id); },
        }, icon(data.collapsed ? ICONS.chevronRight : ICONS.chevronDown)),
        h('span', { className: 'nn-group-label' }, node.label),
        node.subtitle && h('span', { className: 'nn-group-subtitle' }, node.subtitle)),
      data.collapsed && h('div', { className: 'nn-group-count' }, `${count} inside`),
      h(Handle, { type: 'source', position: sourcePosition, className: 'nn-handle', isConnectable: false }));
  }

  function RoutedEdge(props) {
    const { id, sourceX, sourceY, targetX, targetY, data, markerEnd } = props;
    let path;
    let labelX;
    let labelY;
    if (data.route) {
      path = data.route.kind === 'spline' ? basisPath(data.route.points) : orthogonalPath(data.route.points, 8);
      const box = data.route.label;
      const middle = data.route.points[Math.floor(data.route.points.length / 2)];
      labelX = box ? box.x + box.width / 2 : middle.x;
      labelY = box ? box.y + box.height / 2 : middle.y;
    } else {
      // The laid-out route no longer matches a moved node: follow the nodes until the next layout.
      [path, labelX, labelY] = getSmoothStepPath({ sourceX, sourceY, sourcePosition: props.sourcePosition, targetX, targetY, targetPosition: props.targetPosition, borderRadius: 8 });
    }
    return h(React.Fragment, null,
      h(BaseEdge, { id, path, markerEnd, interactionWidth: 16 }),
      data.label && h(EdgeLabelRenderer, null, h('div', {
        className: cx('nn-edge-label', data.dimmed && 'is-dimmed'),
        style: { transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` },
      }, data.label)));
  }

  const nodeTypes = { card: CardNode, group: GroupNode };
  const edgeTypes = { routed: RoutedEdge };

  // React Flow nodes for a layout: children positioned relative to their parent, parents listed first.
  function flowNodes(layout, collapsed, hidden) {
    return model.nodes
      .filter((node) => !hidden.has(node.id))
      .sort((a, b) => depthOf(a.id) - depthOf(b.id))
      .map((node) => {
        const box = layout.nodes[node.id];
        const parent = node.parentId ? layout.nodes[node.parentId] : null;
        const isGroup = node.type === 'group';
        return {
          id: node.id,
          type: node.type,
          parentId: node.parentId ?? undefined,
          position: { x: box.x - (parent ? parent.x : 0), y: box.y - (parent ? parent.y : 0) },
          data: { id: node.id, width: box.width, collapsed: collapsed.has(node.id) },
          width: box.width,
          height: isGroup ? box.height : undefined,
          style: isGroup ? { width: box.width, height: box.height } : undefined,
          ariaLabel: node.label,
        };
      });
  }

  function Flow() {
    const flow = useReactFlow();
    const initialCollapsed = useMemo(() => new Set(boot.collapsed), []);
    const [theme, setTheme] = useState(boot.theme);
    const [collapsed, setCollapsed] = useState(initialCollapsed);
    const [layout, setLayout] = useState(boot.layout);
    const [sizes, setSizes] = useState(boot.sizes);
    const [moved, setMoved] = useState(() => new Set());
    const [animating, setAnimating] = useState(false);
    const [ready, setReady] = useState(false);
    const [fontsReady, setFontsReady] = useState(false);
    const [hovered, setHovered] = useState(null);
    const [selected, setSelected] = useState(null);
    const [query, setQuery] = useState('');
    const [matchIndex, setMatchIndex] = useState(0);
    const visible = useMemo(() => visibleGraph(model, collapsed), [collapsed]);
    const initialNodes = useMemo(() => flowNodes(boot.layout, initialCollapsed, visibleGraph(model, initialCollapsed).hidden), []);
    const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const initialized = useNodesInitialized();
    const frame = useRef(0);

    useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

    // Wait for the brand fonts (bounded, so a blocked CDN cannot hide the diagram) before measuring the cards.
    useEffect(() => {
      const faces = ['400 14px', '600 14px', '500 11.5px', '400 12px'].map((spec) => `${spec} "Plus Jakarta Sans"`)
        .concat(['400 12px "JetBrains Mono"']);
      const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 3000));
      Promise.race([Promise.allSettled(faces.map((face) => document.fonts.load(face))), timeout]).then((result) => {
        if (result === 'timeout') console.warn('Brand fonts did not load within 3 s: cards are measured with the fallback font.');
        else for (const outcome of result) if (outcome.status === 'rejected') console.warn('A brand font failed to load:', outcome.reason);
        setFontsReady(true);
      });
    }, []);

    // Moves nodes to a new layout, animating positions and group sizes, then refits the view.
    const applyLayout = useCallback((next, nextCollapsed, animate) => {
      const target = flowNodes(next, nextCollapsed, visibleGraph(model, nextCollapsed).hidden);
      cancelAnimationFrame(frame.current);
      setMoved(new Set());
      const finish = () => {
        setNodes(target);
        setLayout(next);
        setAnimating(false);
        requestAnimationFrame(() => flow.fitView({ padding: 0.12, duration }));
      };
      if (!animate || duration === 0) {
        finish();
        return;
      }
      const start = new Map(nodesRef.current.map((node) => [node.id, node]));
      const began = performance.now();
      setAnimating(true);
      const step = (now) => {
        const t = Math.min(1, (now - began) / duration);
        const ease = 1 - (1 - t) ** 3;
        const mix = (from, to) => from + (to - from) * ease;
        setNodes(target.map((node) => {
          const from = start.get(node.id);
          if (!from) return node;
          const position = { x: mix(from.position.x, node.position.x), y: mix(from.position.y, node.position.y) };
          if (node.type !== 'group') return { ...node, position };
          const width = mix(from.style?.width ?? node.style.width, node.style.width);
          const height = mix(from.style?.height ?? node.style.height, node.style.height);
          return { ...node, position, width, height, style: { width, height }, data: { ...node.data, width } };
        }));
        if (t < 1) frame.current = requestAnimationFrame(step);
        else finish();
      };
      frame.current = requestAnimationFrame(step);
    }, [flow, setNodes]);

    const [layoutError, setLayoutError] = useState(null);
    const reportLayoutError = useCallback((error) => {
      console.error('Layout failed:', error);
      setLayoutError(String(error?.message ?? error));
    }, []);
    const relayout = useCallback((nextCollapsed, nextSizes, animate) => {
      computeLayout(engines, model, nextSizes, nextCollapsed).then((next) => {
        setLayoutError(null);
        applyLayout(next, nextCollapsed, animate);
      }, reportLayoutError);
    }, [applyLayout, reportLayoutError]);

    // Lay out again once the cards are measured with the loaded fonts, before the diagram is shown.
    useEffect(() => {
      if (!initialized || !fontsReady || ready) return;
      const measured = { ...sizes, cards: { ...sizes.cards } };
      let changed = false;
      for (const node of model.nodes) {
        if (node.type !== 'card' || visible.hidden.has(node.id)) continue;
        const internal = flow.getInternalNode(node.id);
        const height = internal?.measured?.height;
        if (height && Math.abs(height - sizes.cards[node.id].height) > 0.5) {
          measured.cards[node.id] = { ...sizes.cards[node.id], height: Math.ceil(height) };
          changed = true;
        }
      }
      const reveal = () => requestAnimationFrame(() => {
        flow.fitView({ padding: 0.12 });
        setReady(true);
        document.body.dataset.ready = 'true';
      });
      if (!changed) {
        reveal();
        return;
      }
      setSizes(measured);
      computeLayout(engines, model, measured, collapsed).then((next) => {
        setNodes(flowNodes(next, collapsed, visibleGraph(model, collapsed).hidden));
        setLayout(next);
        reveal();
      }, (error) => {
        reportLayoutError(error);
        reveal();
      });
    }, [initialized, fontsReady, ready]);

    const toggleGroups = useCallback((ids, open) => {
      const next = new Set(collapsed);
      for (const id of ids) {
        const shouldOpen = open ?? next.has(id);
        if (shouldOpen) next.delete(id);
        else next.add(id);
      }
      setCollapsed(next);
      relayout(next, sizes, true);
      return next;
    }, [collapsed, sizes, relayout]);
    const actions = useMemo(() => ({ toggleGroup: (id) => toggleGroups([id]) }), [toggleGroups]);

    const matches = useMemo(() => {
      const needle = fold(query.trim());
      return needle ? model.nodes.filter((node) => searchText.get(node.id).includes(needle)).map((node) => node.id) : [];
    }, [query]);

    // Bring the current match into view, opening the groups that hide it.
    useEffect(() => {
      if (matches.length === 0) return;
      const id = matches[matchIndex % matches.length];
      const closed = ancestorsOf(id).filter((group) => collapsed.has(group));
      if (closed.length > 0) {
        toggleGroups(closed, true);
        return;
      }
      flow.fitView({ nodes: [{ id }], duration, padding: 0.6, maxZoom: 1.25 });
    }, [matches, matchIndex, collapsed]);

    const focusId = hovered ?? selected;
    const focus = useMemo(() => {
      if (!focusId || visible.hidden.has(focusId)) return null;
      const members = new Set([focusId]);
      for (const edge of visible.edges) {
        if (edge.source === focusId) members.add(edge.target);
        if (edge.target === focusId) members.add(edge.source);
      }
      for (const id of [...members]) for (const ancestor of ancestorsOf(id)) members.add(ancestor);
      return members;
    }, [focusId, visible]);
    const matchSet = useMemo(() => {
      const set = new Set(matches);
      for (const id of matches) for (const ancestor of ancestorsOf(id)) set.add(ancestor);
      return set;
    }, [matches]);

    const shownNodes = useMemo(() => nodes.map((node) => {
      let state = null;
      if (matches.length > 0) state = matches.includes(node.id) ? 'is-match' : matchSet.has(node.id) ? null : 'is-dimmed';
      else if (focus) state = focus.has(node.id) ? null : 'is-dimmed';
      return state ? { ...node, className: state } : node;
    }), [nodes, focus, matches, matchSet]);

    const palette = boot.themes[theme];
    const movedSet = useMemo(() => {
      const set = new Set();
      for (const id of moved) for (const member of [id, ...descendantsOf(id)]) set.add(member);
      return set;
    }, [moved]);
    const edges = useMemo(() => visible.edges.map((edge) => {
      const touches = focus && focusId && (edge.source === focusId || edge.target === focusId);
      const dimmed = matches.length > 0 ? !(matches.includes(edge.source) || matches.includes(edge.target)) : Boolean(focus && !touches);
      const route = animating || movedSet.has(edge.source) || movedSet.has(edge.target) ? null : layout.edges[edge.id] ?? null;
      const color = touches || edge.animated ? palette.brand : palette.line;
      return {
        id: edge.id, source: edge.source, target: edge.target, type: 'routed', animated: edge.animated, selectable: false, focusable: false,
        className: cx(edge.dashed && 'is-dashed', edge.animated && 'is-animated', touches && 'is-focus', dimmed && 'is-dimmed'),
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color },
        data: { label: edge.label, route, dimmed },
      };
    }), [visible, layout, animating, movedSet, focus, focusId, matches, palette]);

    const onSelectionChange = useCallback(({ nodes: picked }) => setSelected(picked[0]?.id ?? null), []);
    const clearSelection = useCallback(() => setNodes((current) => current.map((node) => (node.selected ? { ...node, selected: false } : node))), [setNodes]);
    const selectNode = useCallback((id) => {
      setNodes((current) => current.map((node) => ({ ...node, selected: node.id === id })));
      flow.fitView({ nodes: [{ id }], duration, padding: 0.6, maxZoom: 1.25 });
    }, [flow, setNodes]);
    useEffect(() => {
      const onKey = (event) => { if (event.key === 'Escape') clearSelection(); };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [clearSelection]);

    const onNodeMouseEnter = useCallback((_, node) => setHovered(node.type === 'group' && !collapsed.has(node.id) ? null : node.id), [collapsed]);
    const onNodeMouseLeave = useCallback(() => setHovered(null), []);
    const onNodeDragStart = useCallback((_, node) => setMoved((current) => new Set(current).add(node.id)), []);
    const onNodeDoubleClick = useCallback((_, node) => { if (node.type === 'group') toggleGroups([node.id]); }, [toggleGroups]);

    const selectedNode = selected ? byId.get(selected) : null;
    const allCollapsed = groupIds.length > 0 && groupIds.every((id) => collapsed.has(id));
    const title = boot.title ?? model.title;

    return h(Actions.Provider, { value: actions },
      h('div', { className: cx('nn-flow', !ready && 'is-pending') },
        h(ReactFlow, {
          nodes: shownNodes, edges, nodeTypes, edgeTypes, onNodesChange, onSelectionChange, onNodeMouseEnter, onNodeMouseLeave,
          onNodeDragStart, onNodeDoubleClick, onPaneClick: clearSelection, nodesConnectable: false, edgesFocusable: false,
          minZoom: 0.1, maxZoom: 2.5, zIndexMode: 'auto',
        },
        h(Background, { gap: 24, size: 1, color: palette.border }),
        h(Controls, { showInteractive: false, position: 'bottom-left' }),
        model.nodes.length > 12 && h(MiniMap, { pannable: true, zoomable: true, position: 'bottom-right', nodeColor: palette.borderStrong, nodeStrokeWidth: 0 }),
        (title || model.subtitle) && h(Panel, { position: 'top-left' }, h('div', { className: 'nn-title' },
          title && h('h1', null, title), model.subtitle && h('p', null, model.subtitle))),
        h(Panel, { position: 'top-right' }, h('div', { className: 'nn-bar' },
          h('label', { className: 'nn-search' }, icon(ICONS.search),
            h('span', { className: 'nn-visually-hidden' }, 'Search nodes'),
            h('input', {
              type: 'search', value: query, placeholder: 'Search nodes',
              onChange: (event) => { setQuery(event.target.value); setMatchIndex(0); },
              onKeyDown: (event) => {
                if (event.key === 'Enter' && matches.length > 0) setMatchIndex((index) => index + 1);
                if (event.key === 'Escape') { event.stopPropagation(); setQuery(''); }
              },
            }),
            h('output', { 'aria-live': 'polite' }, query.trim() ? `${matches.length === 0 ? 0 : (matchIndex % matches.length) + 1}/${matches.length}` : '')),
          h('button', { type: 'button', className: 'nn-button', onClick: () => flow.fitView({ padding: 0.12, duration }) }, icon(ICONS.fit), 'Fit view'),
          groupIds.length > 0 && h('button', { type: 'button', className: 'nn-button', onClick: () => toggleGroups(groupIds, allCollapsed) },
            icon(allCollapsed ? ICONS.expand : ICONS.collapse), allCollapsed ? 'Expand all' : 'Collapse all'),
          h('button', {
            type: 'button', className: 'nn-button', 'aria-label': `Switch to ${theme === 'light' ? 'dark' : 'light'} theme`,
            onClick: () => setTheme(theme === 'light' ? 'dark' : 'light'),
          }, icon(theme === 'light' ? ICONS.moon : ICONS.sun)))),
        layoutError && h(Panel, { position: 'bottom-center' }, h('p', { className: 'nn-error', role: 'alert' }, `Layout failed: ${layoutError}`)))),
      selectedNode && h(DetailPanel, { node: selectedNode, edges: visible.edges, onClose: clearSelection, onSelect: selectNode }));
  }

  function DetailPanel({ node, edges, onClose, onSelect }) {
    const outgoing = edges.filter((edge) => edge.source === node.id);
    const incoming = edges.filter((edge) => edge.target === node.id);
    const link = (edge, id) => h('li', { key: edge.id }, h('button', { type: 'button', onClick: () => onSelect(id) },
      byId.get(id).label, edge.label && h('span', null, `· ${edge.label}`)));
    return h('aside', { className: 'nn-panel', 'aria-label': `Details of ${node.label}` },
      h('div', { className: 'nn-panel-head' },
        h('div', null, h('p', { className: 'nn-kind' }, node.type === 'group' ? 'Group' : 'Node'), h('h2', null, node.label)),
        h('button', { type: 'button', className: 'nn-icon-button', 'aria-label': 'Close details', onClick: onClose }, icon(ICONS.close))),
      node.subtitle && h('p', null, node.subtitle),
      (node.status || node.badge) && h('div', { className: 'nn-status' },
        node.status && h('span', { className: `nn-pixel is-${node.status}`, 'aria-hidden': true }),
        node.status && STATUS_WORDS[node.status], node.badge && h('span', { className: 'nn-badge' }, node.badge)),
      node.fields.length > 0 && h(React.Fragment, null, h('h3', null, 'Fields'),
        h('dl', null, node.fields.map((field, index) => h('div', { key: index, className: 'nn-field' }, h('dt', null, field.label), h('dd', null, field.value))))),
      node.details && h(React.Fragment, null, h('h3', null, 'Details'), h('p', { className: 'nn-details' }, node.details)),
      outgoing.length > 0 && h(React.Fragment, null, h('h3', null, 'Goes to'), h('ul', null, outgoing.map((edge) => link(edge, edge.target)))),
      incoming.length > 0 && h(React.Fragment, null, h('h3', null, 'Comes from'), h('ul', null, incoming.map((edge) => link(edge, edge.source)))));
  }

  createRoot(document.getElementById('app')).render(h(ReactFlowProvider, null, h(Flow)));
}

// ---------------------------------------------------------------------------------------------------------------
// Main

async function renderReactFlow(runtime, source, theme, fonts, options) {
  const model = parseSpec(source);
  const sizes = measureModel(model, fonts);
  const engines = runtime.loadEngine(model.layout);
  const layout = await computeLayout(engines, model, sizes, new Set());
  const drawing = drawReactFlow(model, layout, theme, fonts, options.title);
  let page = null;
  if (options.interactive) {
    const cardCount = model.nodes.filter((node) => node.type === 'card').length;
    const startCollapsed = new Set(cardCount > COLLAPSE_ABOVE_CARDS ? model.nodes.filter((node) => node.type === 'group').map((node) => node.id) : []);
    const pageLayout = startCollapsed.size > 0 ? await computeLayout(engines, model, sizes, startCollapsed) : layout;
    page = buildInteractivePage({ model, sizes, layout: pageLayout, collapsed: startCollapsed, theme: options.theme, title: options.title ?? model.title });
  }
  return { drawing, page };
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  const source = readInput(options.input);
  const format = detectFormat(options.format, options.input, source);
  if (options.interactive && format !== 'reactflow') {
    throw new RenderError('--interactive needs a React Flow spec: a Mermaid diagram is a picture that fits in one view, so it gets no interactive page');
  }
  const runtime = await loadRuntime(format);
  const fonts = loadFonts(runtime.fontPaths);
  const theme = THEMES[options.theme];
  let drawing;
  let page = null;
  if (format === 'pele') drawing = drawPele(runtime.pele, source, theme, fonts, options.title);
  else ({ drawing, page } = await renderReactFlow(runtime, source, theme, fonts, options));
  if (fonts.missing.size > 0) {
    throw new RenderError(`the bundled fonts (${SANS_FAMILY}, ${MONO_FAMILY}) cannot draw ${[...fonts.missing].join(' ')}: remove or replace these characters (an emoji is no icon in a diagram)`);
  }
  const image = rasterize(runtime.Resvg, drawing, theme, runtime.fontPaths, options.scale);
  mkdirSync(dirname(options.output), { recursive: true });
  writeFileSync(options.output, image.png);
  let interactiveHtml = null;
  if (page) {
    mkdirSync(options.interactive, { recursive: true });
    interactiveHtml = join(options.interactive, 'index.html');
    writeFileSync(interactiveHtml, page);
  }
  process.stdout.write(`${JSON.stringify({ format, png: options.output, width: image.width, height: image.height, bytes: image.png.length, interactiveHtml })}\n`);
}

main().catch((error) => {
  if (error instanceof RenderError) {
    console.error(error.message);
    process.exit(error.exitCode);
  }
  console.error(error?.stack ?? String(error));
  process.exit(1);
});
