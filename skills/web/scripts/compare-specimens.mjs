import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Sub-pixel rounding noise; smaller geometry differences are not reported.
const GEOMETRY_TOLERANCE_PX = 2
// OKLab deltaE at or below which two colours read as the same (CSS Color 4 JND).
const COLOR_MATCH_DELTA_E = 0.02
// Cap on unmatched-component listings so reports stay readable.
const ONLY_LIST_LIMIT = 20
// Fixed role order keeps diff output deterministic across runs.
const ROLE_ORDER = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'link', 'input', 'select', 'textarea', 'table', 'row', 'dialog', 'menu', 'menuitem', 'tooltip', 'region']

// sRGB to OKLab conversion constants (Bjorn Ottosson / CSS Color 4).
const CHANNEL_MAX = 255
const CHANNEL_COUNT = 3
const CHANNEL_COUNT_WITH_ALPHA = 4
// Number of edges in CSS 4-side box shorthands (top, right, bottom, left).
const BOX_SIDES = 4
const DEGREES_PER_HALF_TURN = 180
const SRGB_TRANSFER = { linearLimit: 0.04045, linearSlope: 12.92, offset: 0.055, scale: 1.055, gamma: 2.4 }
const LINEAR_SRGB_TO_LMS = {
    long: { red: 0.4122214708, green: 0.5363325363, blue: 0.0514459929 },
    medium: { red: 0.2119034982, green: 0.6806995451, blue: 0.1073969566 },
    short: { red: 0.0883024619, green: 0.2817188376, blue: 0.6299787005 },
}
const LMS_TO_OKLAB = {
    lightness: { long: 0.2104542553, medium: 0.793617785, short: -0.0040720468 },
    greenRed: { long: 1.9779984951, medium: -2.428592205, short: 0.4505937099 },
    blueYellow: { long: 0.0259040371, medium: 0.7827717662, short: -0.808675766 },
}
const OKLAB_BLACK = { lightness: 0, greenRed: 0, blueYellow: 0 }
const OKLAB_WHITE = { lightness: 1, greenRed: 0, blueYellow: 0 }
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
    const TEXT_NODE = 3 // DOM Node.TEXT_NODE without relying on a global Node constructor.
    const ELEMENT_NODE = 1 // DOM Node.ELEMENT_NODE without relying on a global Node constructor.
    const BOX_SIDES = 4 // Number of edges in CSS 4-side box shorthands (top, right, bottom, left).
    const RGBA_CHANNEL_COUNT = 4 // Positional rgba(r, g, b, a) channel count.
    const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'DESC']) // Non-rendered metadata tags.
    const caps = { heading: 20, button: 30, link: 30, input: 30, select: 10, textarea: 5, table: 10, row: 60, dialog: 5, menu: 5, menuitem: 60, tooltip: 10, region: 60 }
    const styleKeys = [
        'color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontFamily',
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
        if (property === 'fontFamily') {
            return (
                rawStyle.split(',')[0]?.replaceAll('"', '').replaceAll("'", '').trim().toLowerCase()
                    .replace(/ variable$/, '') ?? ''
            )
        }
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
        components,
    }
}

function linearize(channel) {
    const { linearLimit, linearSlope, offset, scale, gamma } = SRGB_TRANSFER
    return channel <= linearLimit ? channel / linearSlope : ((channel + offset) / scale) ** gamma
}

function srgbToOklab([red, green, blue]) {
    const rgb = { red: linearize(red), green: linearize(green), blue: linearize(blue) }
    const lms = {
        long: LINEAR_SRGB_TO_LMS.long.red * rgb.red + LINEAR_SRGB_TO_LMS.long.green * rgb.green + LINEAR_SRGB_TO_LMS.long.blue * rgb.blue,
        medium: LINEAR_SRGB_TO_LMS.medium.red * rgb.red + LINEAR_SRGB_TO_LMS.medium.green * rgb.green + LINEAR_SRGB_TO_LMS.medium.blue * rgb.blue,
        short: LINEAR_SRGB_TO_LMS.short.red * rgb.red + LINEAR_SRGB_TO_LMS.short.green * rgb.green + LINEAR_SRGB_TO_LMS.short.blue * rgb.blue,
    }
    const c = { long: Math.cbrt(lms.long), medium: Math.cbrt(lms.medium), short: Math.cbrt(lms.short) }
    return {
        lightness: LMS_TO_OKLAB.lightness.long * c.long + LMS_TO_OKLAB.lightness.medium * c.medium + LMS_TO_OKLAB.lightness.short * c.short,
        greenRed: LMS_TO_OKLAB.greenRed.long * c.long + LMS_TO_OKLAB.greenRed.medium * c.medium + LMS_TO_OKLAB.greenRed.short * c.short,
        blueYellow: LMS_TO_OKLAB.blueYellow.long * c.long + LMS_TO_OKLAB.blueYellow.medium * c.medium + LMS_TO_OKLAB.blueYellow.short * c.short,
    }
}

function oklchToOklab([lightness, chroma, hue]) {
    const radians = (hue * Math.PI) / DEGREES_PER_HALF_TURN
    return { lightness, greenRed: chroma * Math.cos(radians), blueYellow: chroma * Math.sin(radians) }
}

function fromChannels(parts, channelMax, toOklab) {
    const numbers = parts.map((part) => (part === 'none' ? 0 : Number(part)))
    if (numbers.length < CHANNEL_COUNT || numbers.length > CHANNEL_COUNT_WITH_ALPHA || !numbers.every(Number.isFinite)) {
        return undefined
    }
    const [first = 0, second = 0, third = 0, alpha = 1] = numbers
    return { oklab: toOklab([first / channelMax, second / channelMax, third / channelMax]), alpha }
}

const COLOR_PARSERS = {
    rgb: (parts) => fromChannels(parts, CHANNEL_MAX, srgbToOklab),
    rgba: (parts) => fromChannels(parts, CHANNEL_MAX, srgbToOklab),
    color: ([space, ...parts]) => (space === 'srgb' ? fromChannels(parts, 1, srgbToOklab) : undefined),
    oklab: (parts) => fromChannels(parts, 1, ([lightness, greenRed, blueYellow]) => ({ lightness, greenRed, blueYellow })),
    oklch: (parts) => fromChannels(parts, 1, oklchToOklab),
}

function parseColor(token) {
    if (token === 'transparent') return { oklab: OKLAB_BLACK, alpha: 0 }
    const groups = COLOR_FUNCTION.exec(token)?.groups
    const parser = COLOR_PARSERS[groups?.name ?? '']
    return parser?.((groups?.body ?? '').split(/[\s,/]+/).filter(Boolean))
}

function blendOver({ oklab, alpha }, backdrop) {
    return {
        lightness: backdrop.lightness + (oklab.lightness - backdrop.lightness) * alpha,
        greenRed: backdrop.greenRed + (oklab.greenRed - backdrop.greenRed) * alpha,
        blueYellow: backdrop.blueYellow + (oklab.blueYellow - backdrop.blueYellow) * alpha,
    }
}

function colorDeltaE(first, second) {
    return Math.max(
        ...[OKLAB_BLACK, OKLAB_WHITE].map((backdrop) => {
            const one = blendOver(first, backdrop)
            const other = blendOver(second, backdrop)
            return Math.hypot(one.lightness - other.lightness, one.greenRed - other.greenRed, one.blueYellow - other.blueYellow)
        }),
    )
}

function compareColors(implementation, baseline) {
    const implTokens = implementation.match(COLOR_TOKEN) ?? []
    const baseTokens = baseline.match(COLOR_TOKEN) ?? []
    if (!implTokens.length || implTokens.length !== baseTokens.length) return undefined
    const distances = implTokens.map((token, index) => {
        const first = parseColor(token)
        const second = parseColor(baseTokens[index] ?? '')
        return first && second ? colorDeltaE(first, second) : Number.NaN
    })
    if (!distances.every(Number.isFinite)) return undefined
    let index = 0
    const recolored = implementation.replace(COLOR_TOKEN, () => baseTokens[index++] ?? '')
    return { deltaE: Math.max(...distances), recolored }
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
        if (color && color.deltaE <= COLOR_MATCH_DELTA_E && color.recolored === baseValue) continue
        styleDeltas.push({
            property,
            implementation: implValue,
            baseline: baseValue,
            ...(color ? { deltaE: Number(color.deltaE.toFixed(4)) } : {}),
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

function pairRoleStylesOnly(implementation, baseline) {
    if (!implementation.length) return { identical: 0, pairs: [], onlyImpl: [], onlyBase: baseline }
    if (!baseline.length) return { identical: 0, pairs: [], onlyImpl: implementation, onlyBase: [] }
    const pairs = []
    let identical = 0
    for (const implComponent of implementation) {
        let bestBase = baseline[0]
        let bestDeltas = styleDeltasFor(implComponent, bestBase)
        for (let i = 1; i < baseline.length && bestDeltas.length > 0; i += 1) {
            const candidateDeltas = styleDeltasFor(implComponent, baseline[i])
            if (candidateDeltas.length < bestDeltas.length) {
                bestBase = baseline[i]
                bestDeltas = candidateDeltas
            }
        }
        if (!bestDeltas.length) {
            identical += 1
        } else {
            pairs.push({
                role: implComponent.role,
                implementationText: implComponent.text,
                baselineText: bestBase.text,
                styleDeltas: bestDeltas,
            })
        }
    }
    return { identical, pairs, onlyImpl: [], onlyBase: [] }
}

export function diffSpecimens(implementation, baseline, { stylesOnly = false } = {}) {
    const implRoles = byRole(implementation.components)
    const baseRoles = byRole(baseline.components)
    const pairs = []
    const onlyImplementation = []
    const onlyBaseline = []
    let identicalSignatures = 0
    const pairFn = stylesOnly ? pairRoleStylesOnly : pairRole
    for (const role of ROLE_ORDER) {
        const outcome = pairFn(implRoles.get(role) ?? [], baseRoles.get(role) ?? [])
        identicalSignatures += outcome.identical
        pairs.push(...outcome.pairs)
        onlyImplementation.push(...outcome.onlyImpl)
        onlyBaseline.push(...outcome.onlyBase)
    }
    return {
        implementationUrl: implementation.url,
        baselineUrl: baseline.url,
        identicalSignatures,
        pairs,
        onlyImplementation,
        onlyBaseline,
    }
}

function describePair(pair, { stylesOnly = false } = {}) {
    const label = `${pair.role} "${pair.implementationText || pair.baselineText}"`
    const parts = pair.styleDeltas.map((delta) => {
        const colorNote = delta.deltaE !== undefined ? ` (OKLab dE=${delta.deltaE})` : ''
        return `${delta.property}: ${delta.implementation} -> ${delta.baseline}${colorNote}`
    })
    if (pair.sizeDelta) parts.push(`size: ${pair.sizeDelta.implementation} -> ${pair.sizeDelta.baseline}`)
    if (pair.positionDelta) parts.push(`position: ${pair.positionDelta.implementation} -> ${pair.positionDelta.baseline}`)
    if (pair.attributesDelta) parts.push(`attributes: ${pair.attributesDelta.implementation} -> ${pair.attributesDelta.baseline}`)
    if (!stylesOnly && pair.implementationText !== pair.baselineText) parts.push(`text: "${pair.implementationText}" -> "${pair.baselineText}"`)
    return `- ${label}: ${parts.join('; ')}`
}

function readSpecimen(path) {
    const file = realpathSync(resolve(path))
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || typeof data.url !== 'string' || !Array.isArray(data.components)) {
        throw new Error(`${path}: expected specimen JSON produced by extractSpecimen`)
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
    let stylesOnly = false
    const positional = []
    for (const arg of args) {
        if (arg === '--allow-doc-lang-mismatch') allowDocLangMismatch = true
        else if (arg === '--styles-only') stylesOnly = true
        else if (arg.startsWith('-')) {
            console.error(`Unknown option: ${arg}`)
            return 2
        } else positional.push(arg)
    }
    if (positional.length !== 2) {
        console.error('Usage: node compare-specimens.mjs <implementation.json> <baseline.json> [--allow-doc-lang-mismatch] [--styles-only]\n       node compare-specimens.mjs --extractor')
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

    const diff = diffSpecimens(impl.data, base.data, { stylesOnly })
    const hasDiff = preconditions.length > 0 || diff.pairs.length > 0 || diff.onlyImplementation.length > 0 || diff.onlyBaseline.length > 0
    const status = hasDiff ? 'DIFF' : 'MATCH'
    const modeTag = stylesOnly ? ' (styles-only)' : ''
    const lines = [
        `${status}: ${diff.identicalSignatures} identical | ${diff.pairs.length} differing | ${diff.onlyImplementation.length} only on implementation | ${diff.onlyBaseline.length} only on baseline${modeTag}`,
        `Implementation: ${diff.implementationUrl}`,
        `Baseline: ${diff.baselineUrl}`,
    ]
    for (const issue of preconditions) lines.push(`Precondition failed: ${issue}`)
    if (diff.pairs.length) {
        lines.push('Differing pairs:')
        for (const pair of diff.pairs) lines.push(describePair(pair, { stylesOnly }))
    }
    if (diff.onlyImplementation.length) {
        lines.push('Only on implementation:')
        for (const c of diff.onlyImplementation.slice(0, ONLY_LIST_LIMIT)) lines.push(`- ${c.role} "${c.text}"`)
    }
    if (diff.onlyBaseline.length) {
        lines.push('Only on baseline:')
        for (const c of diff.onlyBaseline.slice(0, ONLY_LIST_LIMIT)) lines.push(`- ${c.role} "${c.text}"`)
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
