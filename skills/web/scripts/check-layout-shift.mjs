import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Sub-pixel DPR rounding ceiling; landmark movement above 0.5 px is a visible shift.
const GEOMETRY_TOLERANCE_PX = 0.5
// Unexpected layout shifts are never tolerated; any positive score fails unless exempted.
const CLS_ZERO = 0
// Preserve six decimals on CLS scores so small topbar shifts never round to zero.
const CLS_PRECISION = 1e6
// Cap reported violations so output stays concise in agent context.
const VIOLATION_LIMIT = 20
// Exit code for CLI argument/usage errors (matches compare-specimens.mjs).
const EXIT_USAGE = 2

/**
 * Self-contained browser probe for e2e run_code (page.evaluate).
 * Every constant and helper stays inside the function body so serialization works across the browser boundary.
 */
export function installLayoutShiftProbe(options = {}) {
    const PRECISION = 10 // Round pixel coordinates to 0.1 px for deterministic diffs.
    const MIN_SCROLL_VIEWPORT_RATIO = 0.5 // Track inner scroll panes spanning at least half the viewport height.
    const MAX_CLASS_TOKENS = 2 // Keep CSS selector descriptors concise and readable.
    const DEFAULT_LANDMARKS = [
        'header',
        'nav',
        'main',
        'h1',
        '[role="banner"]',
        '[role="navigation"]',
        '[role="main"]',
        '[role="tablist"]',
    ]
    const TOPBAR_CONTROLS = 'header button, header a, header [role="status"], [role="banner"] button, [role="banner"] a, [role="banner"] [role="status"]'

    const roundPx = (value) => Math.round(value * PRECISION) / PRECISION
    const describeNode = (node) => {
        if (!node || node.nodeType !== 1) return 'unknown'
        const tag = node.tagName.toLowerCase()
        const id = node.id ? `#${node.id}` : ''
        const role = node.getAttribute('role') ? `[role="${node.getAttribute('role')}"]` : ''
        const classes = typeof node.className === 'string'
            ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, MAX_CLASS_TOKENS).map((c) => `.${c}`).join('')
            : ''
        return `${tag}${id}${role}${classes}`
    }
    const isVisible = (el) => {
        if (!el || el.nodeType !== 1) return false
        const style = getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
    }
    const toRect = (r) => ({
        x: roundPx(r.x),
        y: roundPx(r.y),
        width: roundPx(r.width),
        height: roundPx(r.height),
    })

    const existing = globalThis.__piLayoutShift
    if (existing && typeof existing.disconnect === 'function') existing.disconnect()

    const landmarkSelectors = Array.isArray(options.landmarks) && options.landmarks.length
        ? options.landmarks
        : DEFAULT_LANDMARKS.concat(Array.isArray(options.extraLandmarks) ? options.extraLandmarks : [])

    const clsEntries = []
    let clsSupported = false
    let observer = null
    if (typeof PerformanceObserver !== 'undefined') {
        const supported = PerformanceObserver.supportedEntryTypes || []
        if (supported.includes('layout-shift')) {
            clsSupported = true
            observer = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    clsEntries.push({
                        value: entry.value,
                        startTime: Math.round(entry.startTime),
                        hadRecentInput: Boolean(entry.hadRecentInput),
                        sources: (entry.sources || []).map((source) => ({
                            selector: describeNode(source.node),
                            previousRect: source.previousRect ? toRect(source.previousRect) : null,
                            currentRect: source.currentRect ? toRect(source.currentRect) : null,
                        })),
                    })
                }
            })
            observer.observe({ type: 'layout-shift', buffered: options.buffered !== false })
        }
    }

    const snapshots = []
    const collectLandmarks = () => {
        const seen = new Set()
        const counts = new Map()
        const items = []
        const addElement = (el, kind) => {
            if (seen.has(el) || !isVisible(el)) return
            seen.add(el)
            const desc = describeNode(el)
            const idx = counts.get(desc) || 0
            counts.set(desc, idx + 1)
            const key = idx === 0 ? desc : `${desc}[${idx}]`
            const isMain = el.tagName === 'MAIN' || el.getAttribute('role') === 'main'
            const isHeading = el.tagName === 'H1'
            items.push({
                key,
                selector: desc,
                kind,
                checkY: !isMain,
                checkWidth: !isHeading,
                rect: toRect(el.getBoundingClientRect()),
            })
        }
        for (const selector of landmarkSelectors) {
            for (const el of document.querySelectorAll(selector)) addElement(el, 'landmark')
        }
        for (const el of document.querySelectorAll(TOPBAR_CONTROLS)) addElement(el, 'topbar-control')
        return items
    }

    const collectScrollContainers = () => {
        const minHeight = window.innerHeight * MIN_SCROLL_VIEWPORT_RATIO
        const counts = new Map()
        const containers = []
        for (const el of document.querySelectorAll('*')) {
            if (!isVisible(el)) continue
            const style = getComputedStyle(el)
            if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue
            if (el.clientHeight < minHeight) continue
            const desc = describeNode(el)
            const idx = counts.get(desc) || 0
            counts.set(desc, idx + 1)
            containers.push({
                key: idx === 0 ? desc : `${desc}[${idx}]`,
                selector: desc,
                clientWidth: el.clientWidth,
                scrollHeight: el.scrollHeight,
                clientHeight: el.clientHeight,
                scrollbarGutter: style.scrollbarGutter || 'auto',
            })
        }
        return containers
    }

    const probe = {
        snapshot(label) {
            const snap = {
                label: String(label || `step-${snapshots.length}`),
                url: location.href,
                viewport: { width: window.innerWidth, height: window.innerHeight },
                docClientWidth: document.documentElement.clientWidth,
                docScrollbarGutter: getComputedStyle(document.documentElement).scrollbarGutter || 'auto',
                scrollContainers: collectScrollContainers(),
                landmarks: collectLandmarks(),
            }
            snapshots.push(snap)
            return snap
        },
        disconnect() {
            if (observer) {
                observer.disconnect()
                observer = null
            }
        },
        finish() {
            this.disconnect()
            return {
                version: 1,
                url: location.href,
                viewport: { width: window.innerWidth, height: window.innerHeight },
                clsSupported,
                clsEntries: clsEntries.slice(),
                snapshots: snapshots.slice(),
            }
        },
    }

    globalThis.__piLayoutShift = probe
    return probe
}

function roundCls(value) {
    return Math.round(value * CLS_PRECISION) / CLS_PRECISION
}

function isAllowed(selector, allowPatterns) {
    return allowPatterns.some((pattern) => selector.includes(pattern))
}

function formatRectDelta(prev, curr) {
    if (!prev || !curr) return ''
    const parts = []
    if (Math.abs(curr.x - prev.x) > GEOMETRY_TOLERANCE_PX) parts.push(`x ${prev.x}->${curr.x}`)
    if (Math.abs(curr.y - prev.y) > GEOMETRY_TOLERANCE_PX) parts.push(`y ${prev.y}->${curr.y}`)
    if (Math.abs(curr.width - prev.width) > GEOMETRY_TOLERANCE_PX) parts.push(`w ${prev.width}->${curr.width}`)
    if (Math.abs(curr.height - prev.height) > GEOMETRY_TOLERANCE_PX) parts.push(`h ${prev.height}->${curr.height}`)
    return parts.length ? ` (${parts.join(', ')})` : ''
}

export function evaluateLayoutShift(report, options = {}) {
    if (!report || typeof report !== 'object') {
        throw new Error('Layout shift report must be a JSON object produced by installLayoutShiftProbe().finish()')
    }
    const allow = Array.isArray(options.allow) ? options.allow : []
    const clsEntries = Array.isArray(report.clsEntries) ? report.clsEntries : []
    const snapshots = Array.isArray(report.snapshots) ? report.snapshots : []
    if (!snapshots.length) {
        throw new Error('Layout shift report has zero snapshots; call probe.snapshot(label) before and after transitions')
    }
    if (report.clsSupported === false) {
        throw new Error('Browser did not expose PerformanceObserver layout-shift entries; verify in Chromium')
    }

    const clsViolations = []
    let totalCls = 0
    for (const entry of clsEntries) {
        if (entry.hadRecentInput || !(entry.value > CLS_ZERO)) continue
        const sources = Array.isArray(entry.sources) ? entry.sources : []
        const unallowed = sources.filter((s) => !isAllowed(s.selector || '', allow))
        if (sources.length > 0 && unallowed.length === 0) continue
        totalCls += entry.value
        const detail = (unallowed.length ? unallowed : sources)
            .map((s) => `${s.selector || 'unknown'}${formatRectDelta(s.previousRect, s.currentRect)}`)
            .join(', ')
        clsViolations.push(`CLS +${roundCls(entry.value)} at ${entry.startTime}ms: ${detail || 'no source reported'}`)
    }

    const transitionViolations = []
    const base = snapshots[0]
    const baseLandmarks = new Map((base.landmarks || []).map((item) => [item.key, item]))
    const baseContainers = new Map((base.scrollContainers || []).map((item) => [item.key, item]))

    for (let i = 1; i < snapshots.length; i++) {
        const snap = snapshots[i]
        if (snap.viewport && base.viewport
            && (snap.viewport.width !== base.viewport.width || snap.viewport.height !== base.viewport.height)) {
            throw new Error(
                `Viewport changed inside one probe run (${base.label}: ${base.viewport.width}x${base.viewport.height} vs ${snap.label}: ${snap.viewport.width}x${snap.viewport.height}); run one probe per viewport`,
            )
        }
        const docDelta = snap.docClientWidth - base.docClientWidth
        if (Math.abs(docDelta) > GEOMETRY_TOLERANCE_PX && !isAllowed('html', allow)) {
            transitionViolations.push(
                `[${base.label} -> ${snap.label}] html clientWidth ${base.docClientWidth}->${snap.docClientWidth} (${docDelta > 0 ? '+' : ''}${docDelta}px, scrollbar-gutter: ${snap.docScrollbarGutter})`,
            )
        }
        for (const container of snap.scrollContainers || []) {
            if (isAllowed(container.selector, allow)) continue
            const prev = baseContainers.get(container.key)
            if (!prev) continue
            const delta = container.clientWidth - prev.clientWidth
            if (Math.abs(delta) > GEOMETRY_TOLERANCE_PX) {
                transitionViolations.push(
                    `[${base.label} -> ${snap.label}] ${container.key} clientWidth ${prev.clientWidth}->${container.clientWidth} (${delta > 0 ? '+' : ''}${delta}px, scrollbar-gutter: ${container.scrollbarGutter})`,
                )
            }
        }
        for (const item of snap.landmarks || []) {
            if (isAllowed(item.selector, allow)) continue
            const prev = baseLandmarks.get(item.key)
            if (!prev) continue
            const diffs = []
            if (Math.abs(item.rect.x - prev.rect.x) > GEOMETRY_TOLERANCE_PX) diffs.push(`x ${prev.rect.x}->${item.rect.x}`)
            if (item.checkY !== false && Math.abs(item.rect.y - prev.rect.y) > GEOMETRY_TOLERANCE_PX) {
                diffs.push(`y ${prev.rect.y}->${item.rect.y}`)
            }
            if (item.checkWidth !== false && Math.abs(item.rect.width - prev.rect.width) > GEOMETRY_TOLERANCE_PX) {
                diffs.push(`w ${prev.rect.width}->${item.rect.width}`)
            }
            if (diffs.length) {
                transitionViolations.push(`[${base.label} -> ${snap.label}] ${item.key}: ${diffs.join(', ')}`)
            }
        }
    }

    const violations = [...clsViolations, ...transitionViolations]
    return {
        ok: violations.length === 0,
        totalCls: roundCls(totalCls),
        snapshotCount: snapshots.length,
        clsViolations,
        transitionViolations,
        violations,
    }
}

function readInput(target) {
    const raw = target === '-' ? readFileSync(0, 'utf8') : readFileSync(target, 'utf8')
    try {
        return JSON.parse(raw)
    } catch (error) {
        throw new Error(`Invalid JSON in ${target}: ${error.message}`)
    }
}

export function runCli(argv) {
    const allow = []
    const positional = []
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--probe') {
            console.log(`(${installLayoutShiftProbe.toString()})`)
            return 0
        }
        if (arg === '--allow') {
            const pattern = argv[++i]
            if (!pattern) {
                console.error('Missing pattern after --allow')
                return EXIT_USAGE
            }
            allow.push(pattern)
        } else if (arg.startsWith('--')) {
            console.error(`Unknown flag: ${arg}`)
            return EXIT_USAGE
        } else {
            positional.push(arg)
        }
    }
    if (positional.length !== 1) {
        console.error('Usage: node check-layout-shift.mjs <report.json|-> [--allow <selector-substring>...]\n       node check-layout-shift.mjs --probe')
        return EXIT_USAGE
    }
    const report = readInput(positional[0])
    const result = evaluateLayoutShift(report, { allow })
    if (result.ok) {
        console.log(`OK: CLS 0 | ${result.snapshotCount} snapshots stable | ${report.viewport?.width ?? '?'}x${report.viewport?.height ?? '?'} | ${report.url ?? ''}`)
        return 0
    }
    const lines = [
        `SHIFT: CLS ${result.totalCls} | ${result.clsViolations.length} unsolicited | ${result.transitionViolations.length} transition shifts | ${report.url ?? ''}`,
    ]
    for (const item of result.violations.slice(0, VIOLATION_LIMIT)) lines.push(`- ${item}`)
    if (result.violations.length > VIOLATION_LIMIT) {
        lines.push(`- ... and ${result.violations.length - VIOLATION_LIMIT} more`)
    }
    console.log(lines.join('\n'))
    return 1
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    try {
        process.exitCode = runCli(process.argv.slice(2))
    } catch (error) {
        console.error(`Layout shift check failed: ${error.message}`)
        process.exitCode = 1
    }
}
