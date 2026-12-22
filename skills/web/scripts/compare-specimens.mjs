import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Sub-pixel rounding noise; smaller geometry differences are not reported.
const GEOMETRY_TOLERANCE_PX = 2
// One colour written in two notations (a hex value and the oklch token it was rounded from) differs by at most one
// 8-bit step per channel once painted; anything more is a different colour, however close it looks.
const COLOR_MATCH_CHANNEL_STEPS = 1
// Fixed role order keeps diff output deterministic across runs.
const ROLE_ORDER = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'link', 'input', 'select', 'textarea', 'table', 'row', 'dialog', 'menu', 'menuitem', 'tooltip', 'region']

// OKLab to sRGB conversion constants (Bjorn Ottosson / CSS Color 4).
const CHANNEL_MAX = 255
const CHANNEL_COUNT = 3
const CHANNEL_COUNT_WITH_ALPHA = 4
// Number of edges in CSS 4-side box shorthands (top, right, bottom, left).
const BOX_SIDES = 4
const DEGREES_PER_HALF_TURN = 180
const SRGB_TRANSFER = { linearLimit: 0.0031308, linearSlope: 12.92, offset: 0.055, scale: 1.055, gamma: 2.4 }
const OKLAB_TO_LMS = {
    long: { lightness: 1, greenRed: 0.3963377774, blueYellow: 0.2158037573 },
    medium: { lightness: 1, greenRed: -0.1055613458, blueYellow: -0.0638541728 },
    short: { lightness: 1, greenRed: -0.0894841775, blueYellow: -1.291485548 },
}
const LMS_TO_LINEAR_SRGB = {
    red: { long: 4.0767416621, medium: -3.3077115913, short: 0.2309699292 },
    green: { long: -1.2684380046, medium: 2.6097574011, short: -0.3413193965 },
    blue: { long: -0.0041960863, medium: -0.7034186147, short: 1.707614701 },
}
// OKLab's LMS values are cube roots of the cone responses.
const LMS_CUBE = 3
const SRGB_BLACK = { red: 0, green: 0, blue: 0 }
const SRGB_WHITE = { red: 1, green: 1, blue: 1 }
const COLOR_TOKEN = /(?:rgba?|oklab|oklch|color)\([^)]*\)|\btransparent\b/g
const COLOR_FUNCTION = /^(?<name>[a-z]+)\((?<body>[^)]*)\)$/

/**
 * Self-contained DOM extractor for browser evaluation (e.g. e2e run_code page.evaluate).
 * Every constant and helper stays inside the function body so serialization across the browser boundary works.
 */
export function extractSpecimen(scope) {
    const TEXT_CHARS = 2500 // Bound body text snapshot size.
    const SNIPPET = 80 // Bound per-component label text.
    const HASH_SEED = 5381 // djb2 seed for normalized style signature.
    const HASH_SHIFT = 5 // djb2 shift factor.
    const HEX_BASE = 16 // Signature output radix.
    const SIGNATURE_CHARS = 8 // Fixed-width hex signature.
    const OPTIONS_LIMIT = 30 // Cap extracted <select> options.
    const DEFAULT_ROLE_CAP = 20 // Fallback cap per role.
    const SR_ONLY_MAX_PX = 1 // 1x1 overflow-hidden boxes are screen-reader-only containers, never visible UI.
    const FULL_CLIP_PERCENT = 100 // inset() pairs summing to >= 100% clip an element to zero visible pixels.
    const PERCENT = 100 // Divisor of a percentage alpha such as 50%.
    const TEXT_NODE = 3 // DOM Node.TEXT_NODE without relying on a global Node constructor.
    const ELEMENT_NODE = 1 // DOM Node.ELEMENT_NODE without relying on a global Node constructor.
    const BOX_SIDES = 4 // Number of edges in CSS 4-side box shorthands (top, right, bottom, left).
    const RGBA_CHANNEL_COUNT = 4 // Positional rgba(r, g, b, a) channel count.
    const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'DESC']) // Non-rendered metadata tags.
    const caps = { heading: 20, button: 30, link: 30, input: 30, select: 10, textarea: 5, table: 10, row: 60, dialog: 5, menu: 5, menuitem: 60, tooltip: 10, region: 60 }
    const styleKeys = [
        'color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontStyle', 'fontFamily',
        'borderRadius', 'borderWidth', 'borderStyle', 'padding', 'boxShadow',
        'textTransform', 'letterSpacing',
    ]
    const roleSelectors = [
        { role: 'button', selector: 'button, input[type="submit"], input[type="button"], input[type="reset"]' },
        { role: 'link', selector: 'a[href]' },
        {
            role: 'input',
            selector: 'input:not([type]), input[type="text"], input[type="email"], input[type="password"], input[type="search"], input[type="number"], input[type="url"], input[type="tel"], input[type="date"], input[type="time"]',
        },
        { role: 'select', selector: 'select' },
        { role: 'textarea', selector: 'textarea' },
        { role: 'table', selector: 'table' },
        { role: 'row', selector: 'tr, [role="row"]' },
        { role: 'dialog', selector: 'dialog, [role="dialog"]' },
        { role: 'menu', selector: '[role="menu"], [role="listbox"]' },
        { role: 'menuitem', selector: '[role="menuitem"], [role="option"]' },
        { role: 'tooltip', selector: '[role="tooltip"]' },
        { role: 'region', selector: 'main, section, article, header, footer, nav, aside, form' },
    ]

    const scopeMatches = scope ? [...document.querySelectorAll(scope)] : [document.body]
    if (scopeMatches.length !== 1 || !(scopeMatches[0] instanceof HTMLElement)) {
        throw new Error(`Specimen scope must match exactly one HTML element (matched ${scopeMatches.length}): ${scope}`)
    }
    const [root] = scopeMatches
    const rootRect = root.getBoundingClientRect()

    const scopedCandidates = (selector) => {
        const elements = [...root.querySelectorAll(selector)]
        if (scope && root.matches(selector)) elements.unshift(root)
        return elements
    }
    const isOverflowClipped = (value) => value === 'hidden' || value === 'clip'
    const isHiddenVisibility = (style) => style.visibility === 'hidden' || style.visibility === 'collapse'
    const parseClipPercent = (token) => {
        if (/^0(?:px|%)?$/i.test(token)) return 0
        if (/^-?\d+(?:\.\d+)?%$/.test(token)) return Number.parseFloat(token)
        return Number.NaN
    }
    const isZeroClipRect = (style) =>
        (style.position === 'absolute' || style.position === 'fixed') &&
        /^rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)$/i.test((style.clip || '').trim())
    const isZeroClipPath = (style) => {
        const match = /^inset\(\s*([^)]+?)(?:\s+round\b[^)]*)?\s*\)$/i.exec((style.clipPath || '').trim())
        if (!match) return false
        const parts = match[1].trim().split(/\s+/)
        if (parts.length < 1 || parts.length > 4) return false
        const [top, right = top, bottom = top, left = right] = parts.map(parseClipPercent)
        return top + bottom >= FULL_CLIP_PERCENT || left + right >= FULL_CLIP_PERCENT
    }
    const isSubtreeHidden = (element) => {
        if (SKIP_TEXT_TAGS.has((element.tagName || '').toUpperCase())) return true
        const style = window.getComputedStyle(element)
        if (style.display === 'none') return true
        if (Number.parseFloat(style.opacity) === 0) return true
        if (isZeroClipRect(style) || isZeroClipPath(style)) return true
        // Overflow on <body> / <html> propagates to the viewport and does not clip fixed children even when height is 0.
        if (element === document.body || element === document.documentElement) return false
        if (style.display === 'contents') return false
        const clipsX = isOverflowClipped(style.overflowX || style.overflow)
        const clipsY = isOverflowClipped(style.overflowY || style.overflow)
        if (!clipsX && !clipsY) return false
        const rect = element.getBoundingClientRect()
        if ((rect.width === 0 && clipsX) || (rect.height === 0 && clipsY)) return true
        return rect.width <= SR_ONLY_MAX_PX && rect.height <= SR_ONLY_MAX_PX && clipsX && clipsY
    }
    const isVisible = (element) => {
        const style = window.getComputedStyle(element)
        if (style.display === 'none' || isHiddenVisibility(style)) return false
        if (isSubtreeHidden(element)) return false
        const rect = element.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return false
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            if (isSubtreeHidden(parent)) return false
        }
        return true
    }
    const visibleText = (element) => {
        const parts = []
        const walk = (node, hiddenByVisibility) => {
            if (node.nodeType === TEXT_NODE) {
                if (!hiddenByVisibility && node.nodeValue) parts.push(node.nodeValue)
                return
            }
            if (node.nodeType !== ELEMENT_NODE) return
            if (isSubtreeHidden(node)) return
            if ((node.tagName || '').toUpperCase() === 'BR') {
                parts.push(' ')
                return
            }
            const style = window.getComputedStyle(node)
            const nodeHidden = isHiddenVisibility(style)
            if (typeof HTMLSelectElement !== 'undefined' && node instanceof HTMLSelectElement) {
                if (!nodeHidden) {
                    const selected = [...(node.selectedOptions || [])].map((option) => option.textContent || '').join(' ')
                    if (selected) parts.push(' ', selected, ' ')
                }
                return
            }
            const isInline = style.display === 'inline' || style.display === 'contents'
            if (!isInline) parts.push(' ')
            for (const child of node.childNodes) walk(child, nodeHidden)
            if (!isInline) parts.push(' ')
        }
        walk(element, isHiddenVisibility(window.getComputedStyle(element)))
        return parts.join('')
    }
    const clip = (raw) => {
        const text = raw.replace(/\s+/g, ' ').trim()
        return text.length > SNIPPET ? `${text.slice(0, SNIPPET - 1)}…` : text
    }
    const familyName = (raw) => String(raw || '').trim().replace(/^["']|["']$/g, '').trim().toLowerCase()
    const normalizeLength = (token) => (/^0(?:px)?$/i.test(token) ? '0px' : token)
    const expandBox = (raw) => {
        const parts = (raw || '').trim().split(/\s+/).filter(Boolean)
        if (!parts.length || parts.length > BOX_SIDES) return null
        const [top, right = top, bottom = top, left = right] = parts
        return [top, right, bottom, left]
    }
    const collapseBox = ([top, right, bottom, left]) => {
        if (top === right && top === bottom && top === left) return top
        if (top === bottom && right === left) return `${top} ${right}`
        if (right === left) return `${top} ${right} ${bottom}`
        return `${top} ${right} ${bottom} ${left}`
    }
    const splitTopLevelCommas = (raw) => {
        const parts = []
        let depth = 0
        let start = 0
        for (let i = 0; i < raw.length; i += 1) {
            const ch = raw[i]
            if (ch === '(') depth += 1
            else if (ch === ')' && depth > 0) depth -= 1
            else if (ch === ',' && depth === 0) {
                parts.push(raw.slice(start, i).trim())
                start = i + 1
            }
        }
        parts.push(raw.slice(start).trim())
        return parts.filter(Boolean)
    }
    const isZeroAlphaShadow = (layer) => {
        if (/\btransparent\b/i.test(layer)) return true
        const fn = /(?:rgba?|oklab|oklch|color)\(([^)]*)\)/i.exec(layer)
        if (!fn) return false
        const body = fn[1].trim()
        if (body.includes('/')) return /^0(?:\.0+)?%?$/.test(body.split('/')[1]?.trim() ?? '')
        const parts = body.split(/[\s,]+/).filter(Boolean)
        return parts.length === RGBA_CHANNEL_COUNT && /^0(?:\.0+)?%?$/.test(parts[RGBA_CHANNEL_COUNT - 1])
    }
    const normalizeBoxShadow = (raw) => {
        const trimmed = (raw || '').trim()
        if (!trimmed || trimmed === 'none') return 'none'
        const visible = splitTopLevelCommas(trimmed).filter((layer) => !isZeroAlphaShadow(layer))
        return visible.length ? visible.join(', ') : 'none'
    }
    const normalize = (property, rawStyle) => {
        if (rawStyle === 'rgba(0, 0, 0, 0)') return 'transparent'
        if (property === 'fontFamily') return familyName(rawStyle.split(',')[0] ?? '')
        if (property === 'fontWeight') {
            if (rawStyle === 'normal') return '400'
            if (rawStyle === 'bold') return '700'
        }
        if (property === 'letterSpacing' && /^0(?:px|em|rem)?$/i.test((rawStyle || '').trim())) return 'normal'
        if (property === 'boxShadow') return normalizeBoxShadow(rawStyle)
        if ((property === 'padding' || property === 'borderRadius') && !(rawStyle || '').includes('/')) {
            const box = expandBox(rawStyle)
            if (box) return collapseBox(box.map(normalizeLength))
        }
        return rawStyle
    }
    const weightNumber = (raw) => {
        if (raw === 'normal') return 400
        if (raw === 'bold') return 700
        return Number(raw)
    }
    // Every face the page declared, so a label can say whether the declared family really rendered.
    const fontFaces = [...(document.fonts ?? [])].map((face) => {
        const [low, high = low] = String(face.weight || 'normal').trim().split(/\s+/).map(weightNumber)
        return { family: familyName(face.family), low, high, style: String(face.style || 'normal').split(/\s+/)[0], status: face.status }
    })
    // The first declared family plus whether a loaded face covers this weight and style: an unloaded webfont
    // renders a fallback and a missing weight renders a synthesized one, so neither may pass as the declared font.
    const fontLabel = (computed) => {
        const family = normalize('fontFamily', computed.getPropertyValue('font-family'))
        const faces = fontFaces.filter((face) => face.family === family)
        if (!faces.length) return `${family} (no webfont)`
        const weight = weightNumber(normalize('fontWeight', computed.getPropertyValue('font-weight')))
        const style = (computed.getPropertyValue('font-style') || 'normal').split(/\s+/)[0]
        const covering = faces.filter((face) => face.style === style && weight >= face.low && weight <= face.high)
        if (!covering.length) return `${family} (missing ${weight} ${style})`
        return covering.some((face) => face.status === 'loaded') ? `${family} (loaded)` : `${family} (${weight} ${style} not loaded)`
    }
    const alphaOf = (color) => {
        const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(color)
        const rgba = /^rgba\((?:[^,]+,){3}\s*([\d.]+%?)\s*\)$/.exec(color)
        const raw = slash?.[1] ?? rgba?.[1]
        if (raw === undefined) return 1
        return raw.endsWith('%') ? Number.parseFloat(raw) / PERCENT : Number(raw)
    }
    // The background painted behind an element: its own and its ancestors' colours down to the first opaque one.
    const backgroundOf = (element) => {
        const layers = []
        for (let node = element; node && node.nodeType === ELEMENT_NODE; node = node.parentElement) {
            const color = normalize('backgroundColor', window.getComputedStyle(node).getPropertyValue('background-color'))
            if (!color || color === 'transparent' || alphaOf(color) === 0) continue
            layers.push(color)
            if (alphaOf(color) >= 1) break
        }
        return layers.length ? layers.join(' over ') : 'transparent'
    }
    const runStyleKeys = ['color', 'fontSize', 'fontWeight', 'fontStyle', 'textTransform', 'letterSpacing']
    const runStyles = (element) => {
        const computed = window.getComputedStyle(element)
        const styles = {}
        for (const key of runStyleKeys) styles[key] = normalize(key, computed.getPropertyValue(cssName(key)))
        styles.fontFamily = fontLabel(computed)
        styles.backgroundColor = backgroundOf(element)
        return styles
    }
    // Every visible piece of text in the scope, unclipped, with the styles it renders in.
    const textRuns = []
    const pushRun = (raw, element) => {
        const text = (raw || '').replace(/\s+/g, ' ').trim()
        if (text) textRuns.push({ text, styles: runStyles(element) })
    }
    const collectRuns = (node, hiddenByVisibility) => {
        if (node.nodeType === TEXT_NODE) {
            if (!hiddenByVisibility) pushRun(node.nodeValue, node.parentElement)
            return
        }
        if (node.nodeType !== ELEMENT_NODE || isSubtreeHidden(node)) return
        const nodeHidden = isHiddenVisibility(window.getComputedStyle(node))
        if (typeof HTMLSelectElement !== 'undefined' && node instanceof HTMLSelectElement) {
            if (!nodeHidden) pushRun([...(node.selectedOptions || [])].map((option) => option.textContent || '').join(' '), node)
            return
        }
        const isField = (typeof HTMLInputElement !== 'undefined' && node instanceof HTMLInputElement) || (node.tagName || '').toUpperCase() === 'TEXTAREA'
        if (isField) {
            if (!nodeHidden) pushRun((node.type === 'password' ? '' : node.value) || node.placeholder, node)
            return
        }
        for (const child of node.childNodes) collectRuns(child, nodeHidden)
    }
    const signatureOf = (styles) => {
        const canonical = styleKeys.map((key) => `${key}:${styles[key] ?? ''}`).join('|')
        let hash = HASH_SEED
        for (let i = 0; i < canonical.length; i += 1) {
            hash = ((hash << HASH_SHIFT) + hash + canonical.charCodeAt(i)) >>> 0
        }
        return hash.toString(HEX_BASE).padStart(SIGNATURE_CHARS, '0')
    }
    const attributesOf = (element, role) => {
        const attributes = {}
        for (const name of ['type', 'accept', 'placeholder', 'pattern', 'min', 'max']) {
            const value = element.getAttribute(name)
            // Explicit default types have no rendering effect and differ purely from React/lint conventions.
            if (name === 'type' && element.tagName === 'BUTTON' && (value === 'button' || value === 'submit')) continue
            if (name === 'type' && element.tagName === 'INPUT' && value === 'text') continue
            if (value !== null && value !== '') attributes[name] = value
        }
        for (const name of ['required', 'disabled', 'multiple', 'readonly']) {
            if (element.hasAttribute(name)) attributes[name] = 'true'
        }
        if (role === 'select') {
            const options = [...element.querySelectorAll('option')].map((o) => clip(o.textContent || '')).filter(Boolean)
            if (options.length) attributes.options = options.slice(0, OPTIONS_LIMIT).join(' | ')
        }
        if (element instanceof HTMLInputElement && element.type !== 'password' && element.value) {
            attributes.value = clip(element.value)
        }
        return attributes
    }
    const cssName = (property) => property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    const describe = (element, role) => {
        const computed = window.getComputedStyle(element)
        const styles = {}
        for (const key of styleKeys) styles[key] = normalize(key, computed.getPropertyValue(cssName(key)))
        styles.fontFamily = fontLabel(computed)
        // Zero-width sides draw nothing regardless of Tailwind preflight border-style: solid vs browser default none.
        const borderWidths = expandBox(styles.borderWidth)
        const borderStyles = expandBox(styles.borderStyle)
        if (borderWidths && borderStyles) {
            const nextWidths = borderWidths.map(normalizeLength)
            const nextStyles = [...borderStyles]
            for (let i = 0; i < BOX_SIDES; i += 1) {
                if (nextWidths[i] === '0px') nextStyles[i] = 'none'
                else if (nextStyles[i] === 'none' || nextStyles[i] === 'hidden') nextWidths[i] = '0px'
            }
            styles.borderWidth = collapseBox(nextWidths)
            styles.borderStyle = collapseBox(nextStyles)
        }
        const rect = element.getBoundingClientRect()
        return {
            role,
            text: clip(
                element instanceof HTMLInputElement
                    ? element.placeholder || (element.type === 'password' ? '' : element.value)
                    : visibleText(element),
            ),
            attributes: attributesOf(element, role),
            rect: {
                x: Math.round(rect.x - rootRect.x),
                y: Math.round(rect.y - rootRect.y),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
            },
            styles,
            signature: signatureOf(styles),
        }
    }

    const components = []
    for (const heading of scopedCandidates('h1,h2,h3,h4,h5,h6').filter(isVisible).slice(0, caps.heading)) {
        components.push(describe(heading, heading.tagName.toLowerCase()))
    }
    for (const { role, selector } of roleSelectors) {
        for (const element of scopedCandidates(selector).filter(isVisible).slice(0, caps[role] ?? DEFAULT_ROLE_CAP)) {
            components.push(describe(element, role))
        }
    }

    const bodyText = visibleText(root).replace(/\s+/g, ' ').trim()
    collectRuns(root, isHiddenVisibility(window.getComputedStyle(root)))
    return {
        url: location.href,
        title: document.title,
        lang: document.documentElement.lang || '',
        scope: scope ?? null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        text: bodyText.slice(0, TEXT_CHARS),
        counts: {
            images: root.querySelectorAll('img').length,
            tables: root.querySelectorAll('table').length,
            forms: root.querySelectorAll('form').length,
            lists: root.querySelectorAll('ul,ol').length,
        },
        background: backgroundOf(root),
        loadedFonts: [...new Set(fontFaces.filter((face) => face.status === 'loaded').map((face) => `${face.family} ${face.low}-${face.high} ${face.style}`))].sort(),
        components,
        textRuns,
    }
}

function gammaEncode(channel) {
    const { linearLimit, linearSlope, offset, scale, gamma } = SRGB_TRANSFER
    const encoded = channel <= linearLimit ? channel * linearSlope : scale * channel ** (1 / gamma) - offset
    return Math.min(1, Math.max(0, encoded))
}

function oklabToSrgb([lightness, greenRed, blueYellow]) {
    const lms = {}
    for (const [cone, row] of Object.entries(OKLAB_TO_LMS)) {
        lms[cone] = (row.lightness * lightness + row.greenRed * greenRed + row.blueYellow * blueYellow) ** LMS_CUBE
    }
    const srgb = {}
    for (const [channel, row] of Object.entries(LMS_TO_LINEAR_SRGB)) {
        srgb[channel] = gammaEncode(row.long * lms.long + row.medium * lms.medium + row.short * lms.short)
    }
    return srgb
}

function oklchToSrgb([lightness, chroma, hue]) {
    const radians = (hue * Math.PI) / DEGREES_PER_HALF_TURN
    return oklabToSrgb([lightness, chroma * Math.cos(radians), chroma * Math.sin(radians)])
}

function fromChannels(parts, channelMax, toSrgb) {
    const numbers = parts.map((part) => (part === 'none' ? 0 : Number(part)))
    if (numbers.length < CHANNEL_COUNT || numbers.length > CHANNEL_COUNT_WITH_ALPHA || !numbers.every(Number.isFinite)) {
        return undefined
    }
    const [first = 0, second = 0, third = 0, alpha = 1] = numbers
    return { srgb: toSrgb([first / channelMax, second / channelMax, third / channelMax]), alpha }
}

const asSrgb = ([red, green, blue]) => ({ red, green, blue })
const COLOR_PARSERS = {
    rgb: (parts) => fromChannels(parts, CHANNEL_MAX, asSrgb),
    rgba: (parts) => fromChannels(parts, CHANNEL_MAX, asSrgb),
    color: ([space, ...parts]) => (space === 'srgb' ? fromChannels(parts, 1, asSrgb) : undefined),
    oklab: (parts) => fromChannels(parts, 1, oklabToSrgb),
    oklch: (parts) => fromChannels(parts, 1, oklchToSrgb),
}

function parseColor(token) {
    if (token === 'transparent') return { srgb: SRGB_BLACK, alpha: 0 }
    const groups = COLOR_FUNCTION.exec(token)?.groups
    const parser = COLOR_PARSERS[groups?.name ?? '']
    return parser?.((groups?.body ?? '').split(/[\s,/]+/).filter(Boolean))
}

// Largest difference, in 8-bit steps, of any channel once both colours are painted over black and over white.
function colorChannelSteps(first, second) {
    let steps = 0
    for (const backdrop of [SRGB_BLACK, SRGB_WHITE]) {
        for (const channel of Object.keys(backdrop)) {
            const one = backdrop[channel] + (first.srgb[channel] - backdrop[channel]) * first.alpha
            const other = backdrop[channel] + (second.srgb[channel] - backdrop[channel]) * second.alpha
            steps = Math.max(steps, Math.abs(one - other) * CHANNEL_MAX)
        }
    }
    return steps
}

function compareColors(implementation, baseline) {
    const implTokens = implementation.match(COLOR_TOKEN) ?? []
    const baseTokens = baseline.match(COLOR_TOKEN) ?? []
    if (!implTokens.length || implTokens.length !== baseTokens.length) return undefined
    const distances = implTokens.map((token, index) => {
        const first = parseColor(token)
        const second = parseColor(baseTokens[index] ?? '')
        return first && second ? colorChannelSteps(first, second) : Number.NaN
    })
    if (!distances.every(Number.isFinite)) return undefined
    let index = 0
    const recolored = implementation.replace(COLOR_TOKEN, () => baseTokens[index++] ?? '')
    return { steps: Math.max(...distances), recolored }
}

function byRole(components) {
    const grouped = new Map()
    for (const component of components) {
        const list = grouped.get(component.role) ?? []
        list.push(component)
        grouped.set(component.role, list)
    }
    return grouped
}

function normalizeLengthToken(token) {
    return /^0(?:px)?$/i.test(token) ? '0px' : token
}

function expandBoxShorthand(raw) {
    const parts = (raw || '').trim().split(/\s+/).filter(Boolean)
    if (!parts.length || parts.length > BOX_SIDES) return null
    const [top, right = top, bottom = top, left = right] = parts
    return [top, right, bottom, left]
}

function collapseBoxShorthand([top, right, bottom, left]) {
    if (top === right && top === bottom && top === left) return top
    if (top === bottom && right === left) return `${top} ${right}`
    if (right === left) return `${top} ${right} ${bottom}`
    return `${top} ${right} ${bottom} ${left}`
}

function splitShadowLayers(raw) {
    const parts = []
    let depth = 0
    let start = 0
    for (let i = 0; i < raw.length; i += 1) {
        const ch = raw[i]
        if (ch === '(') depth += 1
        else if (ch === ')' && depth > 0) depth -= 1
        else if (ch === ',' && depth === 0) {
            parts.push(raw.slice(start, i).trim())
            start = i + 1
        }
    }
    parts.push(raw.slice(start).trim())
    return parts.filter(Boolean)
}

function normalizeBoxShadowValue(raw) {
    const trimmed = (raw || '').trim()
    if (!trimmed || trimmed === 'none') return 'none'
    const visible = splitShadowLayers(trimmed).filter((layer) => {
        const tokens = layer.match(COLOR_TOKEN) ?? []
        if (!tokens.length) return true
        return !tokens.every((token) => parseColor(token)?.alpha === 0)
    })
    return visible.length ? visible.join(', ') : 'none'
}

function normalizedStyleValue(styles, property) {
    if (property === 'borderWidth' || property === 'borderStyle') {
        const widths = expandBoxShorthand(styles.borderWidth)
        const borderStyles = expandBoxShorthand(styles.borderStyle)
        if (widths && borderStyles) {
            const nextWidths = widths.map(normalizeLengthToken)
            const nextStyles = [...borderStyles]
            for (let i = 0; i < BOX_SIDES; i += 1) {
                if (nextWidths[i] === '0px') nextStyles[i] = 'none'
                else if (nextStyles[i] === 'none' || nextStyles[i] === 'hidden') nextWidths[i] = '0px'
            }
            return property === 'borderWidth' ? collapseBoxShorthand(nextWidths) : collapseBoxShorthand(nextStyles)
        }
    }
    const value = styles[property] ?? ''
    if (property === 'letterSpacing' && /^0(?:px|em|rem)?$/i.test(value.trim())) return 'normal'
    if (property === 'fontWeight') {
        if (value === 'normal') return '400'
        if (value === 'bold') return '700'
    }
    if (property === 'boxShadow') return normalizeBoxShadowValue(value)
    if ((property === 'padding' || property === 'borderRadius') && !value.includes('/')) {
        const box = expandBoxShorthand(value)
        if (box) return collapseBoxShorthand(box.map(normalizeLengthToken))
    }
    return value
}

function normalizedAttributes(component) {
    const attrs = { ...(component.attributes || {}) }
    if (component.role === 'button' && (attrs.type === 'button' || attrs.type === 'submit')) delete attrs.type
    if (component.role === 'input' && attrs.type === 'text') delete attrs.type
    return attrs
}

function styleDeltasFor(implementation, baseline) {
    const styleDeltas = []
    for (const property of Object.keys(implementation.styles)) {
        const implValue = normalizedStyleValue(implementation.styles, property)
        const baseValue = normalizedStyleValue(baseline.styles, property)
        if (implValue === baseValue) continue
        const color = compareColors(implValue, baseValue)
        if (color && color.steps <= COLOR_MATCH_CHANNEL_STEPS && color.recolored === baseValue) continue
        styleDeltas.push({
            property,
            implementation: implValue,
            baseline: baseValue,
            ...(color ? { channelSteps: Number(color.steps.toFixed(1)) } : {}),
        })
    }
    return styleDeltas
}

function deltaFor(implementation, baseline) {
    const styleDeltas = styleDeltasFor(implementation, baseline)
    const widthDelta = Math.abs(implementation.rect.width - baseline.rect.width)
    const heightDelta = Math.abs(implementation.rect.height - baseline.rect.height)
    const xDelta = Math.abs(implementation.rect.x - baseline.rect.x)
    const yDelta = Math.abs(implementation.rect.y - baseline.rect.y)
    const implAttrs = JSON.stringify(normalizedAttributes(implementation))
    const baseAttrs = JSON.stringify(normalizedAttributes(baseline))
    return {
        role: implementation.role,
        implementationText: implementation.text,
        baselineText: baseline.text,
        styleDeltas,
        ...(widthDelta >= GEOMETRY_TOLERANCE_PX || heightDelta >= GEOMETRY_TOLERANCE_PX
            ? { sizeDelta: { implementation: `${implementation.rect.width}x${implementation.rect.height}`, baseline: `${baseline.rect.width}x${baseline.rect.height}` } }
            : {}),
        ...(xDelta >= GEOMETRY_TOLERANCE_PX || yDelta >= GEOMETRY_TOLERANCE_PX
            ? { positionDelta: { implementation: `${implementation.rect.x},${implementation.rect.y}`, baseline: `${baseline.rect.x},${baseline.rect.y}` } }
            : {}),
        ...(implAttrs !== baseAttrs ? { attributesDelta: { implementation: implAttrs, baseline: baseAttrs } } : {}),
    }
}

function pairRole(implementation, baseline) {
    const unmatched = [...baseline]
    const remainingImpl = []
    const pairs = []
    let identical = 0
    const recordPair = (implComponent, baseComponent) => {
        const delta = deltaFor(implComponent, baseComponent)
        if (
            !delta.styleDeltas.length &&
            implComponent.text === baseComponent.text &&
            !delta.sizeDelta &&
            !delta.positionDelta &&
            !delta.attributesDelta
        ) {
            identical += 1
            return
        }
        pairs.push(delta)
    }
    // Pass 1: pair exact-text matches first so an extra component cannot steal a later identical component's match.
    for (const implComponent of implementation) {
        const byText = unmatched.findIndex((component) => component.text === implComponent.text)
        if (byText >= 0) {
            const [baseComponent] = unmatched.splice(byText, 1)
            recordPair(implComponent, baseComponent)
        } else {
            remainingImpl.push(implComponent)
        }
    }
    // Pass 2: pair remaining unmatched components by order so copy edits still surface as text deltas.
    const onlyImpl = []
    for (const implComponent of remainingImpl) {
        const [baseComponent] = unmatched.splice(0, 1)
        if (!baseComponent) {
            onlyImpl.push(implComponent)
            continue
        }
        recordPair(implComponent, baseComponent)
    }
    return { identical, pairs, onlyImpl, onlyBase: unmatched }
}

// Aligns the two sequences of text runs on their longest common subsequence of identical texts, so one missing or
// extra run is reported alone instead of shifting every later run. Runs left between two aligned ones pair by order.
function alignTextRuns(implementation, baseline) {
    const table = Array.from({ length: implementation.length + 1 }, () => new Uint32Array(baseline.length + 1))
    for (let i = implementation.length - 1; i >= 0; i -= 1) {
        for (let j = baseline.length - 1; j >= 0; j -= 1) {
            table[i][j] = implementation[i].text === baseline[j].text
                ? table[i + 1][j + 1] + 1
                : Math.max(table[i + 1][j], table[i][j + 1])
        }
    }
    const pairs = []
    const onlyImpl = []
    const onlyBase = []
    let gapImpl = []
    let gapBase = []
    const closeGap = () => {
        const shared = Math.min(gapImpl.length, gapBase.length)
        for (let k = 0; k < shared; k += 1) pairs.push([gapImpl[k], gapBase[k]])
        onlyImpl.push(...gapImpl.slice(shared))
        onlyBase.push(...gapBase.slice(shared))
        gapImpl = []
        gapBase = []
    }
    let i = 0
    let j = 0
    while (i < implementation.length && j < baseline.length) {
        if (implementation[i].text === baseline[j].text) {
            closeGap()
            pairs.push([implementation[i], baseline[j]])
            i += 1
            j += 1
        } else if (table[i + 1][j] >= table[i][j + 1]) {
            gapImpl.push(implementation[i])
            i += 1
        } else {
            gapBase.push(baseline[j])
            j += 1
        }
    }
    gapImpl.push(...implementation.slice(i))
    gapBase.push(...baseline.slice(j))
    closeGap()
    return { pairs, onlyImpl, onlyBase }
}

function diffTextRuns(implementation, baseline) {
    const { pairs, onlyImpl, onlyBase } = alignTextRuns(implementation, baseline)
    const differing = []
    let identical = 0
    for (const [implRun, baseRun] of pairs) {
        const styleDeltas = styleDeltasFor(implRun, baseRun)
        if (!styleDeltas.length && implRun.text === baseRun.text) identical += 1
        else differing.push({ role: 'text', implementationText: implRun.text, baselineText: baseRun.text, styleDeltas })
    }
    return { identical, differing, onlyImpl, onlyBase }
}

export function diffSpecimens(implementation, baseline) {
    const implRoles = byRole(implementation.components)
    const baseRoles = byRole(baseline.components)
    const pairs = []
    const onlyImplementation = []
    const onlyBaseline = []
    let identicalSignatures = 0
    for (const role of ROLE_ORDER) {
        const outcome = pairRole(implRoles.get(role) ?? [], baseRoles.get(role) ?? [])
        identicalSignatures += outcome.identical
        pairs.push(...outcome.pairs)
        onlyImplementation.push(...outcome.onlyImpl)
        onlyBaseline.push(...outcome.onlyBase)
    }
    const [background] = styleDeltasFor(
        { styles: { backgroundColor: implementation.background } },
        { styles: { backgroundColor: baseline.background } },
    )
    return {
        implementationUrl: implementation.url,
        baselineUrl: baseline.url,
        identicalSignatures,
        pairs,
        onlyImplementation,
        onlyBaseline,
        textRuns: diffTextRuns(implementation.textRuns, baseline.textRuns),
        background,
    }
}

function describeStyleDelta(delta) {
    const colorNote = delta.channelSteps !== undefined ? ` (sRGB max channel delta=${delta.channelSteps}/255)` : ''
    return `${delta.property}: ${delta.implementation} -> ${delta.baseline}${colorNote}`
}

function describePair(pair) {
    const label = `${pair.role} "${pair.implementationText || pair.baselineText}"`
    const parts = pair.styleDeltas.map(describeStyleDelta)
    if (pair.sizeDelta) parts.push(`size: ${pair.sizeDelta.implementation} -> ${pair.sizeDelta.baseline}`)
    if (pair.positionDelta) parts.push(`position: ${pair.positionDelta.implementation} -> ${pair.positionDelta.baseline}`)
    if (pair.attributesDelta) parts.push(`attributes: ${pair.attributesDelta.implementation} -> ${pair.attributesDelta.baseline}`)
    if (pair.implementationText !== pair.baselineText) parts.push(`text: "${pair.implementationText}" -> "${pair.baselineText}"`)
    return `- ${label}: ${parts.join('; ')}`
}

function summarize(diff) {
    const runs = diff.textRuns
    const styles = [...diff.pairs, ...runs.differing].reduce((sum, pair) => sum + pair.styleDeltas.length, diff.background ? 1 : 0)
    const texts = [...diff.pairs, ...runs.differing].filter((pair) => pair.implementationText !== pair.baselineText).length
        + runs.onlyImpl.length + runs.onlyBase.length
    const geometry = diff.pairs.filter((pair) => pair.sizeDelta || pair.positionDelta).length
    const structure = diff.pairs.filter((pair) => pair.attributesDelta).length + diff.onlyImplementation.length + diff.onlyBaseline.length
    return `Summary: ${styles} style diffs | ${texts} text diffs | ${geometry} geometry diffs | ${structure} structure diffs`
}

function readSpecimen(path) {
    const file = realpathSync(resolve(path))
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || typeof data.url !== 'string' || !Array.isArray(data.components)) {
        throw new Error(`${path}: expected specimen JSON produced by extractSpecimen`)
    }
    if (!Array.isArray(data.textRuns) || typeof data.background !== 'string') {
        throw new Error(`${path}: specimen has no textRuns or background; extract it again with the current extractSpecimen`)
    }
    return { file, data }
}

function baseLocale(lang) {
    return (lang || '').trim().toLowerCase().split('-')[0]
}

function runCli(args) {
    if (args.length === 1 && args[0] === '--extractor') {
        process.stdout.write(`${extractSpecimen.toString()}\n`)
        return 0
    }
    let allowDocLangMismatch = false
    const positional = []
    for (const arg of args) {
        if (arg === '--allow-doc-lang-mismatch') allowDocLangMismatch = true
        else if (arg.startsWith('-')) {
            console.error(`Unknown option: ${arg}`)
            return 2
        } else positional.push(arg)
    }
    if (positional.length !== 2) {
        console.error('Usage: node compare-specimens.mjs <implementation.json> <baseline.json> [--allow-doc-lang-mismatch]\n       node compare-specimens.mjs --extractor')
        return 2
    }
    const impl = readSpecimen(positional[0])
    const base = readSpecimen(positional[1])
    if (impl.file === base.file) {
        throw new Error('Specimen files must differ: comparing a capture to itself cannot prove parity')
    }
    if (impl.data.url === base.data.url) {
        throw new Error(`Both specimens came from ${impl.data.url}; capture distinct implementation and baseline URLs`)
    }
    if (!impl.data.components.length || !base.data.components.length) {
        throw new Error('Zero extracted components prove nothing; check the scope selector and readiness before recapturing')
    }

    const preconditions = []
    if (impl.data.viewport && base.data.viewport) {
        if (impl.data.viewport.width !== base.data.viewport.width || impl.data.viewport.height !== base.data.viewport.height) {
            preconditions.push(
                `Viewport mismatch: implementation ${impl.data.viewport.width}x${impl.data.viewport.height} vs baseline ${base.data.viewport.width}x${base.data.viewport.height}`,
            )
        }
    }
    const implLang = baseLocale(impl.data.lang)
    const baseLang = baseLocale(base.data.lang)
    if (!allowDocLangMismatch && implLang && baseLang && implLang !== baseLang) {
        preconditions.push(`Locale mismatch: implementation "${impl.data.lang}" vs baseline "${base.data.lang}"`)
    }

    const diff = diffSpecimens(impl.data, base.data)
    const runs = diff.textRuns
    const hasDiff = preconditions.length > 0 || diff.pairs.length > 0 || diff.onlyImplementation.length > 0 || diff.onlyBaseline.length > 0
        || runs.differing.length > 0 || runs.onlyImpl.length > 0 || runs.onlyBase.length > 0 || Boolean(diff.background)
    const status = hasDiff ? 'DIFF' : 'MATCH'
    const lines = [
        `${status}: ${diff.identicalSignatures} identical | ${diff.pairs.length} differing | ${diff.onlyImplementation.length} only on implementation | ${diff.onlyBaseline.length} only on baseline`,
        `Implementation: ${diff.implementationUrl}`,
        `Baseline: ${diff.baselineUrl}`,
        summarize(diff),
        `Text runs: ${runs.identical} identical | ${runs.differing.length} differing | ${runs.onlyImpl.length} only on implementation | ${runs.onlyBase.length} only on baseline`,
    ]
    for (const issue of preconditions) lines.push(`Precondition failed: ${issue}`)
    if (diff.background) lines.push(`Scope background: ${describeStyleDelta(diff.background)}`)
    if (diff.pairs.length) {
        lines.push('Differing pairs:')
        for (const pair of diff.pairs) lines.push(describePair(pair))
    }
    if (diff.onlyImplementation.length) {
        lines.push('Only on implementation:')
        for (const c of diff.onlyImplementation) lines.push(`- ${c.role} "${c.text}"`)
    }
    if (diff.onlyBaseline.length) {
        lines.push('Only on baseline:')
        for (const c of diff.onlyBaseline) lines.push(`- ${c.role} "${c.text}"`)
    }
    if (runs.differing.length) {
        lines.push('Differing text runs:')
        for (const pair of runs.differing) lines.push(describePair(pair))
    }
    if (runs.onlyImpl.length) {
        lines.push('Text runs only on implementation:')
        for (const run of runs.onlyImpl) lines.push(`- text "${run.text}"`)
    }
    if (runs.onlyBase.length) {
        lines.push('Text runs only on baseline:')
        for (const run of runs.onlyBase) lines.push(`- text "${run.text}"`)
    }
    console.log(lines.join('\n'))
    return hasDiff ? 1 : 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    try {
        process.exitCode = runCli(process.argv.slice(2))
    } catch (error) {
        console.error(`Specimen compare failed: ${error.message}`)
        process.exitCode = 1
    }
}
