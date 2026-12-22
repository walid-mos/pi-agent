#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
script="$repo/skills/web/scripts/compare-specimens.mjs"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# 1. Zero-width borderStyle (Tailwind preflight 0px solid vs browser 0px none) and <button type="button"> must match.
cat >"$tmp/impl.json" <<'EOF'
{
  "url": "http://app.localhost/verify",
  "lang": "fr",
  "viewport": { "width": 1920, "height": 1080 },
  "background": "rgb(255, 255, 255)",
  "textRuns": [],
  "components": [
    {
      "role": "button",
      "text": "Submit",
      "attributes": { "type": "button" },
      "rect": { "x": 10, "y": 20, "width": 120, "height": 40 },
      "styles": { "borderWidth": "0px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "row",
      "text": "Sodas · Perrier, Sprite",
      "attributes": {},
      "rect": { "x": 10, "y": 80, "width": 460, "height": 56 },
      "styles": { "borderWidth": "0px 0px 0px 0px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "tooltip",
      "text": "+ 6 autres",
      "attributes": {},
      "rect": { "x": 20, "y": 100, "width": 288, "height": 64 },
      "styles": { "borderWidth": "1px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    }
  ]
}
EOF

cat >"$tmp/base.json" <<'EOF'
{
  "url": "http://localhost:50569/verify",
  "lang": "fr",
  "viewport": { "width": 1920, "height": 1080 },
  "background": "rgb(255, 255, 255)",
  "textRuns": [],
  "components": [
    {
      "role": "button",
      "text": "Submit",
      "attributes": {},
      "rect": { "x": 10, "y": 20, "width": 120, "height": 40 },
      "styles": { "borderWidth": "0px", "borderStyle": "none", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "row",
      "text": "Sodas · Perrier, Sprite",
      "attributes": {},
      "rect": { "x": 10, "y": 80, "width": 460, "height": 56 },
      "styles": { "borderWidth": "0px", "borderStyle": "none", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "tooltip",
      "text": "+ 6 autres",
      "attributes": {},
      "rect": { "x": 20, "y": 100, "width": 288, "height": 64 },
      "styles": { "borderWidth": "1px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    }
  ]
}
EOF

out=$(node "$script" "$tmp/impl.json" "$tmp/base.json")
case "$out" in
    "MATCH: 3 identical | 0 differing"*) ;;
    *) echo "Expected MATCH on 3 components, got: $out" >&2; exit 1 ;;
esac

# 2. Visible border style diff on non-zero borderWidth must still fail.
sed 's/"borderStyle": "solid"/"borderStyle": "dashed"/' "$tmp/impl.json" >"$tmp/impl-dashed.json"
if out=$(node "$script" "$tmp/impl-dashed.json" "$tmp/base.json" 2>&1); then
    echo "Expected DIFF on 1px dashed vs 1px solid border, got: $out" >&2
    exit 1
fi
case "$out" in
    *"borderStyle: dashed -> solid"*) ;;
    *) echo "Expected borderStyle diff message, got: $out" >&2; exit 1 ;;
esac

# 3. Document lang mismatch fails by default and passes only with --allow-doc-lang-mismatch.
sed 's/"lang": "fr"/"lang": "en"/' "$tmp/impl.json" >"$tmp/impl-en.json"
if out=$(node "$script" "$tmp/impl-en.json" "$tmp/base.json" 2>&1); then
    echo "Expected DIFF on doc lang mismatch by default, got: $out" >&2
    exit 1
fi
case "$out" in
    *"Locale mismatch"*) ;;
    *) echo "Expected Locale mismatch message, got: $out" >&2; exit 1 ;;
esac

out=$(node "$script" "$tmp/impl-en.json" "$tmp/base.json" --allow-doc-lang-mismatch)
case "$out" in
    "MATCH: 3 identical | 0 differing"*) ;;
    *) echo "Expected MATCH with --allow-doc-lang-mismatch, got: $out" >&2; exit 1 ;;
esac

# 4. extractSpecimen must exclude sr-only / visually-hidden elements and text while preserving visible diffs.
cat >"$tmp/test-extract.mjs" <<'EOF'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const [scriptPath, tmpDir] = process.argv.slice(2)
const { extractSpecimen } = await import(pathToFileURL(scriptPath).href)

class FakeNode {
    constructor(nodeType, nodeValue = null) {
        this.nodeType = nodeType
        this.nodeValue = nodeValue
        this.parentElement = null
        this.childNodes = []
    }
}

class FakeHTMLElement extends FakeNode {
    constructor(tagName, { attrs = {}, style = {}, rect = { x: 0, y: 0, width: 100, height: 24 }, children = [] } = {}) {
        super(1)
        this.tagName = tagName.toUpperCase()
        this._attrs = attrs
        this._style = {
            display: 'block',
            visibility: 'visible',
            opacity: '1',
            position: 'static',
            overflow: 'visible',
            overflowX: 'visible',
            overflowY: 'visible',
            clip: 'auto',
            clipPath: 'none',
            color: 'rgb(0, 0, 0)',
            backgroundColor: 'rgba(0, 0, 0, 0)',
            fontSize: '14px',
            fontWeight: '400',
            fontFamily: 'Inter',
            borderRadius: '0px',
            borderWidth: '0px',
            borderStyle: 'none',
            padding: '0px',
            boxShadow: 'none',
            textTransform: 'none',
            letterSpacing: 'normal',
            ...style,
        }
        this._rect = rect
        for (const child of children) this.appendChild(child)
    }
    appendChild(child) {
        const node = typeof child === 'string' ? new FakeNode(3, child) : child
        node.parentElement = this
        this.childNodes.push(node)
        return node
    }
    get textContent() {
        return this.childNodes.map((child) => (child.nodeType === 3 ? child.nodeValue : child.textContent)).join('')
    }
    get innerText() {
        // Mirrors Chromium: skips display:none and visibility:hidden, but keeps sr-only (1x1 clipped) text.
        if (this._style.display === 'none' || this._style.visibility === 'hidden') return ''
        return this.childNodes
            .map((child) => (child.nodeType === 3 ? child.nodeValue : child.innerText))
            .join(' ')
    }
    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this._attrs, name) ? this._attrs[name] : null
    }
    hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this._attrs, name)
    }
    getBoundingClientRect() {
        return this._rect
    }
    matches(selector) {
        return selector.split(',').some((part) => {
            const s = part.trim()
            if (s === '[role="dialog"]') return this.getAttribute('role') === 'dialog'
            if (s === 'button') return this.tagName === 'BUTTON'
            if (s === 'select') return this.tagName === 'SELECT'
            if (s === 'option') return this.tagName === 'OPTION'
            if (/^h[1-6]$/.test(s)) return this.tagName === s.toUpperCase()
            return false
        })
    }
    querySelectorAll(selector) {
        const found = []
        const visit = (node) => {
            for (const child of node.childNodes) {
                if (child.nodeType !== 1) continue
                if (child.matches(selector)) found.push(child)
                visit(child)
            }
        }
        visit(this)
        return found
    }
}

class FakeHTMLInputElement extends FakeHTMLElement {}
class FakeHTMLSelectElement extends FakeHTMLElement {}

function withDom(url, body, fn) {
    const html = new FakeHTMLElement('html', { attrs: { lang: 'fr' }, children: [body] })
    html.lang = 'fr'
    globalThis.HTMLElement = FakeHTMLElement
    globalThis.HTMLInputElement = FakeHTMLInputElement
    globalThis.HTMLSelectElement = FakeHTMLSelectElement
    globalThis.location = { href: url }
    globalThis.document = {
        title: 'Test',
        documentElement: html,
        body,
        querySelectorAll: (selector) => body.querySelectorAll(selector),
    }
    globalThis.window = {
        innerWidth: 1920,
        innerHeight: 1080,
        getComputedStyle: (el) => ({
            ...el._style,
            getPropertyValue: (cssProp) => {
                const camel = cssProp.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
                return el._style[camel] ?? ''
            },
        }),
    }
    return fn()
}

const srOnlyV4 = {
    position: 'absolute',
    overflow: 'hidden',
    overflowX: 'hidden',
    overflowY: 'hidden',
    clipPath: 'inset(50%)',
}
const srOnlyV3 = {
    position: 'absolute',
    overflow: 'hidden',
    overflowX: 'hidden',
    overflowY: 'hidden',
    clip: 'rect(0px, 0px, 0px, 0px)',
}
const onePxRect = { x: 0, y: 0, width: 1, height: 1 }

function makeDialog({ withSrOnlyDesc, withSrOnlyClose, withSrOnlyHeadings, withHiddenNoise, labelText = 'Nom canonique' }) {
    const dialogChildren = [
        new FakeHTMLElement('h2', { children: ['Nouvelle référence'] }),
    ]
    if (withSrOnlyDesc) {
        dialogChildren.push(new FakeHTMLElement('p', { style: srOnlyV4, rect: onePxRect, children: ['Nouvelle référence'] }))
    }
    if (withSrOnlyHeadings) {
        dialogChildren.push(new FakeHTMLElement('h3', { style: srOnlyV3, rect: onePxRect, children: ['Hidden heading'] }))
        dialogChildren.push(
            new FakeHTMLElement('div', {
                style: srOnlyV4,
                rect: onePxRect,
                children: [new FakeHTMLElement('h4', { rect: { x: 0, y: 0, width: 120, height: 20 }, children: ['Nested hidden heading'] })],
            }),
        )
    }
    if (withHiddenNoise) {
        dialogChildren.push(new FakeHTMLElement('div', { style: { display: 'none' }, rect: { x: 0, y: 0, width: 0, height: 0 }, children: ['Display none'] }))
        dialogChildren.push(new FakeHTMLElement('div', { style: { opacity: '0' }, children: ['Opacity zero'] }))
        dialogChildren.push(
            new FakeHTMLElement('div', {
                style: { overflow: 'hidden', overflowX: 'hidden', overflowY: 'hidden' },
                rect: { x: 0, y: 0, width: 100, height: 0 },
                children: ['Collapsed panel'],
            }),
        )
        dialogChildren.push(
            new FakeHTMLElement('div', {
                style: { visibility: 'hidden' },
                children: ['Hidden parent ', new FakeHTMLElement('span', { style: { display: 'inline', visibility: 'visible' }, children: ['Visible child'] })],
            }),
        )
    } else {
        dialogChildren.push(
            new FakeHTMLElement('div', {
                style: { display: 'contents' },
                rect: { x: 0, y: 0, width: 0, height: 0 },
                children: [new FakeHTMLElement('p', { children: ['Visible child'] })],
            }),
        )
    }
    dialogChildren.push(
        new FakeHTMLElement('p', {
            children: ['Champ ', new FakeHTMLElement('strong', { style: { display: 'inline' }, children: [labelText] }), '.'],
        }),
    )
    const select = new FakeHTMLSelectElement('select', {
        rect: { x: 100, y: 200, width: 200, height: 36 },
        children: [
            new FakeHTMLElement('option', { rect: { x: 0, y: 0, width: 0, height: 0 }, children: ['Bières'] }),
            new FakeHTMLElement('option', { rect: { x: 0, y: 0, width: 0, height: 0 }, children: ['Vins'] }),
        ],
    })
    select.selectedOptions = [select.childNodes[0]]
    dialogChildren.push(select)
    const closeBtnChildren = [new FakeHTMLElement('svg', { children: [new FakeHTMLElement('title', { children: ['Close icon'] })] })]
    if (withSrOnlyClose) {
        closeBtnChildren.push(new FakeHTMLElement('span', { style: srOnlyV3, rect: onePxRect, children: ['Close'] }))
    }
    dialogChildren.push(new FakeHTMLElement('button', { rect: { x: 400, y: 12, width: 24, height: 24 }, children: closeBtnChildren }))

    const dialog = new FakeHTMLElement('div', {
        attrs: { role: 'dialog' },
        rect: { x: 100, y: 100, width: 440, height: 320 },
        children: dialogChildren,
    })
    // Simulate Radix modal scroll-lock on body with 0px height (all fixed children) to ensure body does not hide descendants.
    return new FakeHTMLElement('body', {
        style: { overflow: 'hidden', overflowX: 'hidden', overflowY: 'hidden' },
        rect: { x: 0, y: 0, width: 1920, height: 0 },
        children: [dialog],
    })
}

const appSpecimen = withDom('http://app.localhost/catalogue', makeDialog({
    withSrOnlyDesc: false,
    withSrOnlyClose: false,
    withSrOnlyHeadings: false,
    withHiddenNoise: false,
}), () => extractSpecimen('[role="dialog"]'))

const protoSpecimen = withDom('http://localhost:50569/catalogue', makeDialog({
    withSrOnlyDesc: true,
    withSrOnlyClose: true,
    withSrOnlyHeadings: true,
    withHiddenNoise: true,
}), () => extractSpecimen('[role="dialog"]'))

assert.equal(protoSpecimen.components.some((c) => c.role === 'h3' || c.role === 'h4'), false, 'sr-only headings must not be extracted')
assert.equal(appSpecimen.text, 'Nouvelle référence Visible child Champ Nom canonique. Bières')
assert.equal(protoSpecimen.text, 'Nouvelle référence Visible child Champ Nom canonique. Bières')
const appSelect = appSpecimen.components.find((c) => c.role === 'select')
assert.equal(appSelect?.text, 'Bières')
assert.equal(appSelect?.attributes?.options, 'Bières | Vins')

writeFileSync(`${tmpDir}/sr-app.json`, JSON.stringify(appSpecimen))
writeFileSync(`${tmpDir}/sr-proto.json`, JSON.stringify(protoSpecimen))
const matchOut = execFileSync('node', [scriptPath, `${tmpDir}/sr-app.json`, `${tmpDir}/sr-proto.json`], { encoding: 'utf8' })
assert.match(matchOut, /^MATCH: 4 identical \| 0 differing/)

// Visible text difference must still produce DIFF.
const diffSpecimen = withDom('http://localhost:50569/catalogue', makeDialog({
    withSrOnlyDesc: true,
    withSrOnlyClose: true,
    withSrOnlyHeadings: false,
    withHiddenNoise: false,
    labelText: 'Nom officiel',
}), () => extractSpecimen('[role="dialog"]'))
writeFileSync(`${tmpDir}/sr-diff.json`, JSON.stringify(diffSpecimen))
let failed = false
try {
    execFileSync('node', [scriptPath, `${tmpDir}/sr-app.json`, `${tmpDir}/sr-diff.json`], { encoding: 'utf8' })
} catch (error) {
    failed = true
    assert.match(error.stdout, /^DIFF:/)
    assert.match(error.stdout, /Nom canonique.*->.*Nom officiel/)
}
assert.equal(failed, true, 'visible copy diff must still fail')

// 5. Hardening checks: scope-relative coords, partial border normalization, Tailwind zero-alpha boxShadow,
//    letterSpacing 0px vs normal, shorthand padding/borderRadius, <button type="submit">, <input> without type,
//    and two-pass pairing when an extra component precedes an identical one.
function makeFormScope({ outerOffsetY, buttonType, inputExplicitType, borderWidth, borderStyle, boxShadow, letterSpacing, padding, borderRadius, extraButton = false, innerShiftY = 0 }) {
    const children = []
    if (extraButton) {
        children.push(new FakeHTMLElement('button', { rect: { x: 120, y: outerOffsetY + 10, width: 80, height: 32 }, children: ['Extra'] }))
    }
    const input = new FakeHTMLInputElement('input', {
        attrs: { ...(inputExplicitType ? { type: 'text' } : {}), placeholder: 'Ex. Heineken' },
        style: { borderWidth, borderStyle, boxShadow, letterSpacing, padding, borderRadius },
        rect: { x: 120, y: outerOffsetY + 40 + innerShiftY, width: 240, height: 36 },
    })
    input.type = 'text'
    input.placeholder = 'Ex. Heineken'
    input.value = ''
    children.push(input)
    children.push(
        new FakeHTMLElement('button', {
            attrs: buttonType ? { type: buttonType } : {},
            style: { borderWidth, borderStyle, boxShadow, letterSpacing, padding, borderRadius },
            rect: { x: 120, y: outerOffsetY + 96, width: 120, height: 36 },
            children: ['Enregistrer'],
        }),
    )
    const scopeEl = new FakeHTMLElement('div', {
        attrs: { role: 'dialog' },
        rect: { x: 100, y: outerOffsetY, width: 440, height: 200 },
        children,
    })
    return new FakeHTMLElement('body', { rect: { x: 0, y: 0, width: 1920, height: 1080 }, children: [scopeEl] })
}

const origMatches = FakeHTMLElement.prototype.matches
FakeHTMLElement.prototype.matches = function (selector) {
    if (selector.split(',').some((s) => {
        const t = s.trim()
        if (t === 'input:not([type])') return this.tagName === 'INPUT' && !this.hasAttribute('type')
        if (t === 'input[type="text"]') return this.tagName === 'INPUT' && this.getAttribute('type') === 'text'
        return false
    })) return true
    return origMatches.call(this, selector)
}

const hardenedImpl = withDom('http://app.localhost/form', makeFormScope({
    outerOffsetY: 240,
    buttonType: 'submit',
    inputExplicitType: true,
    borderWidth: '0px 0px 1px',
    borderStyle: 'solid',
    boxShadow: 'rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.05) 0px 1px 2px 0px',
    letterSpacing: '0px',
    padding: '8px 12px 8px 12px',
    borderRadius: '0px 0px 0px 0px',
}), () => extractSpecimen('[role="dialog"]'))

const hardenedBase = withDom('http://localhost:50569/form', makeFormScope({
    outerOffsetY: 86,
    buttonType: null,
    inputExplicitType: false,
    borderWidth: '0px 0px 1px 0px',
    borderStyle: 'none none solid',
    boxShadow: 'rgba(0, 0, 0, 0.05) 0px 1px 2px 0px',
    letterSpacing: 'normal',
    padding: '8px 12px',
    borderRadius: '0px',
}), () => extractSpecimen('[role="dialog"]'))

assert.equal(hardenedImpl.components.some((c) => c.role === 'input'), true, 'input[type=text] must be extracted')
assert.equal(hardenedBase.components.some((c) => c.role === 'input'), true, 'input without type must be extracted')
writeFileSync(`${tmpDir}/hard-impl.json`, JSON.stringify(hardenedImpl))
writeFileSync(`${tmpDir}/hard-base.json`, JSON.stringify(hardenedBase))
const hardMatch = execFileSync('node', [scriptPath, `${tmpDir}/hard-impl.json`, `${tmpDir}/hard-base.json`], { encoding: 'utf8' })
assert.match(hardMatch, /^MATCH: 3 identical \| 0 differing/)

// Internal shift inside scope must still produce DIFF.
const shiftedImpl = withDom('http://app.localhost/form', makeFormScope({
    outerOffsetY: 240,
    buttonType: 'submit',
    inputExplicitType: true,
    borderWidth: '0px 0px 1px',
    borderStyle: 'solid',
    boxShadow: 'rgba(0, 0, 0, 0.05) 0px 1px 2px 0px',
    letterSpacing: '0px',
    padding: '8px 12px',
    borderRadius: '0px',
    innerShiftY: 6,
}), () => extractSpecimen('[role="dialog"]'))
writeFileSync(`${tmpDir}/hard-shifted.json`, JSON.stringify(shiftedImpl))
let shiftFailed = false
try {
    execFileSync('node', [scriptPath, `${tmpDir}/hard-shifted.json`, `${tmpDir}/hard-base.json`], { encoding: 'utf8' })
} catch (error) {
    shiftFailed = true
    assert.match(error.stdout, /position: 20,46 -> 20,40/)
}
assert.equal(shiftFailed, true, 'real internal layout shift must still fail')

// All-zero-alpha boxShadow must match boxShadow: none.
const zeroShadowImpl = withDom('http://app.localhost/form', makeFormScope({
    outerOffsetY: 100,
    buttonType: 'submit',
    inputExplicitType: false,
    borderWidth: '0px',
    borderStyle: 'solid',
    boxShadow: 'rgba(0, 0, 0, 0) 0px 0px 0px 0px, oklab(0 0 0 / 0) 0px 0px 0px 0px',
    letterSpacing: 'normal',
    padding: '0px',
    borderRadius: '0px',
}), () => extractSpecimen('[role="dialog"]'))
const noneShadowBase = withDom('http://localhost:50569/form', makeFormScope({
    outerOffsetY: 100,
    buttonType: null,
    inputExplicitType: false,
    borderWidth: '0px',
    borderStyle: 'none',
    boxShadow: 'none',
    letterSpacing: 'normal',
    padding: '0px',
    borderRadius: '0px',
}), () => extractSpecimen('[role="dialog"]'))
writeFileSync(`${tmpDir}/hard-zshadow.json`, JSON.stringify(zeroShadowImpl))
writeFileSync(`${tmpDir}/hard-nshadow.json`, JSON.stringify(noneShadowBase))
const shadowMatch = execFileSync('node', [scriptPath, `${tmpDir}/hard-zshadow.json`, `${tmpDir}/hard-nshadow.json`], { encoding: 'utf8' })
assert.match(shadowMatch, /^MATCH: 3 identical \| 0 differing/)

// Extra preceding button must not steal the exact-text match of a following identical button.
const extraBtnImpl = withDom('http://app.localhost/form', makeFormScope({
    outerOffsetY: 100,
    buttonType: null,
    inputExplicitType: false,
    borderWidth: '0px',
    borderStyle: 'none',
    boxShadow: 'none',
    letterSpacing: 'normal',
    padding: '0px',
    borderRadius: '0px',
    extraButton: true,
}), () => extractSpecimen('[role="dialog"]'))
writeFileSync(`${tmpDir}/hard-extra.json`, JSON.stringify(extraBtnImpl))
let extraFailed = false
try {
    execFileSync('node', [scriptPath, `${tmpDir}/hard-extra.json`, `${tmpDir}/hard-nshadow.json`], { encoding: 'utf8' })
} catch (error) {
    extraFailed = true
    assert.match(error.stdout, /^DIFF: 2 identical \| 1 differing \| 1 only on implementation \| 0 only on baseline/)
    assert.match(error.stdout, /Only on implementation:\n- button "Extra"/)
}
assert.equal(extraFailed, true, 'extra button must be reported in onlyImplementation without stealing Enregistrer')

// 6. --styles-only must be rejected, and full comparison must still run on external-data surfaces
//    (reporting Summary: 0 style diffs when all styles match, and style diffs > 0 on any CSS/font/background diff).
//    Also verifies menu / menuitem role extraction, fontFamily/fontWeight/fontStyle/document.fonts checks,
//    subtle surface background colors (#ffffff vs #f7f9fb), root/text-run coverage, and --extractor self-containment.
function makeAccountMenu({ persona, count, popoverWidth, itemColor = 'rgb(35, 33, 54)' }) {
    const items = Array.from({ length: count }, (_, idx) =>
        new FakeHTMLElement('div', {
            attrs: { role: 'menuitem' },
            style: { color: itemColor, fontSize: '14px', padding: '8px 12px' },
            rect: { x: 100, y: 80 + idx * 36, width: popoverWidth - 16, height: 36 },
            children: [`Hotel ${persona} #${idx + 1}`],
        }),
    )
    const menu = new FakeHTMLElement('div', {
        attrs: { role: 'menu' },
        style: { backgroundColor: 'rgb(255, 255, 255)', borderRadius: '8px' },
        rect: { x: 92, y: 52, width: popoverWidth, height: 480 },
        children: [
            new FakeHTMLElement('p', { children: [persona] }),
            ...items,
            new FakeHTMLElement('button', {
                style: { color: 'rgb(35, 33, 54)', fontSize: '14px', padding: '10px 12px' },
                rect: { x: 100, y: 484, width: popoverWidth - 16, height: 40 },
                children: ['Se déconnecter'],
            }),
        ],
    })
    return new FakeHTMLElement('body', { rect: { x: 0, y: 0, width: 1920, height: 1080 }, children: [menu] })
}

const origMatches2 = FakeHTMLElement.prototype.matches
FakeHTMLElement.prototype.matches = function (selector) {
    if (selector.split(',').some((s) => {
        const t = s.trim()
        if (t === '[role="menu"]') return this.getAttribute('role') === 'menu'
        if (t === '[role="menuitem"]') return this.getAttribute('role') === 'menuitem'
        return false
    })) return true
    return origMatches2.call(this, selector)
}

const recApp = withDom('http://app.localhost/', makeAccountMenu({ persona: 'Alexandre Corroy', count: 3, popoverWidth: 369 }), () => extractSpecimen('[role="menu"]'))
const recProto = withDom('http://localhost:5417/', makeAccountMenu({ persona: 'Lionel Bertrand', count: 4, popoverWidth: 311 }), () => extractSpecimen('[role="menu"]'))
assert.equal(recApp.components.some((c) => c.role === 'menu'), true, 'menu role must be extracted')
assert.equal(recApp.components.filter((c) => c.role === 'menuitem').length, 3, 'menuitem roles must be extracted')

writeFileSync(`${tmpDir}/rec-app.json`, JSON.stringify(recApp))
writeFileSync(`${tmpDir}/rec-proto.json`, JSON.stringify(recProto))

// --styles-only must no longer exist (exit code 2, unknown option).
let stylesOnlyRejected = false
try {
    execFileSync('node', [scriptPath, `${tmpDir}/rec-app.json`, `${tmpDir}/rec-proto.json`, '--styles-only'], { encoding: 'utf8', stdio: 'pipe' })
} catch (error) {
    stylesOnlyRejected = error.status === 2 && /Unknown option: --styles-only/.test(error.stderr)
}
assert.equal(stylesOnlyRejected, true, '--styles-only option must be rejected with exit 2')

// Full comparison on external-data surface reports DIFF with 0 style diffs and keeps every text/count diff visible.
let recDiffOut = ''
try {
    execFileSync('node', [scriptPath, `${tmpDir}/rec-app.json`, `${tmpDir}/rec-proto.json`], { encoding: 'utf8', stdio: 'pipe' })
} catch (error) {
    assert.equal(error.status, 1)
    recDiffOut = error.stdout
}
assert.match(recDiffOut, /^DIFF:/)
assert.match(recDiffOut, /^Summary: 0 style diffs \| [1-9]\d* text diffs/m)
assert.match(recDiffOut, /Alexandre Corroy.*Lionel Bertrand/)
assert.match(recDiffOut, /Only on baseline:\n- menuitem "Hotel Lionel Bertrand #4"/)

// A real CSS color diff on the same external-data surface reports style diffs > 0.
const badColorApp = withDom('http://app.localhost/', makeAccountMenu({ persona: 'Alexandre Corroy', count: 3, popoverWidth: 369, itemColor: 'rgb(220, 38, 38)' }), () => extractSpecimen('[role="menu"]'))
writeFileSync(`${tmpDir}/rec-bad.json`, JSON.stringify(badColorApp))
let styleDiffOut = ''
try {
    execFileSync('node', [scriptPath, `${tmpDir}/rec-bad.json`, `${tmpDir}/rec-proto.json`], { encoding: 'utf8', stdio: 'pipe' })
} catch (error) {
    assert.equal(error.status, 1)
    styleDiffOut = error.stdout
}
assert.match(styleDiffOut, /^Summary: [1-9]\d* style diffs/m)
assert.match(styleDiffOut, /color: rgb\(220, 38, 38\) -> rgb\(35, 33, 54\)/)

// 7. Font parity regressions: variable vs static family name, loaded vs unloaded webfont, missing weight,
//    fontStyle normal vs italic, different font/background on <p> inside a <div> scope, and subtle surface color (#fff vs #f7f9fb).
function withDomFonts(url, body, fonts, fn) {
    return withDom(url, body, () => {
        globalThis.document.fonts = fonts
        return fn()
    })
}

function makeCard({ cardBg = 'rgb(255, 255, 255)', headingFont = '"Montserrat", system-ui, sans-serif', headingWeight = '700', headingStyle = 'normal', bodyFont = '"Roboto", system-ui, sans-serif', bodyWeight = '400', bodyText = 'A long description that sits well beyond eighty characters so component text clipping can never hide a copy difference at the end.' }) {
    const card = new FakeHTMLElement('div', {
        attrs: { 'data-card': '1' },
        style: { backgroundColor: cardBg, fontFamily: bodyFont, fontWeight: bodyWeight, fontStyle: 'normal' },
        rect: { x: 40, y: 40, width: 640, height: 180 },
        children: [
            new FakeHTMLElement('h2', {
                style: { fontFamily: headingFont, fontWeight: headingWeight, fontStyle: headingStyle },
                rect: { x: 64, y: 64, width: 400, height: 28 },
                children: ['Campagne active'],
            }),
            new FakeHTMLElement('p', {
                style: { fontFamily: bodyFont, fontWeight: bodyWeight, fontStyle: 'normal' },
                rect: { x: 64, y: 100, width: 560, height: 48 },
                children: [bodyText],
            }),
            new FakeHTMLElement('button', {
                style: { fontFamily: bodyFont, fontWeight: '500', fontStyle: 'normal' },
                rect: { x: 64, y: 156, width: 140, height: 36 },
                children: ['Exporter (CSV)'],
            }),
        ],
    })
    return new FakeHTMLElement('body', { rect: { x: 0, y: 0, width: 1920, height: 1080 }, children: [card] })
}

const origMatches3 = FakeHTMLElement.prototype.matches
FakeHTMLElement.prototype.matches = function (selector) {
    if (selector.trim() === '[data-card="1"]') return this.getAttribute('data-card') === '1'
    return origMatches3.call(this, selector)
}

const loadedStaticFonts = [
    { family: '"Montserrat"', weight: '700', style: 'normal', status: 'loaded' },
    { family: '"Montserrat"', weight: '700', style: 'normal', status: 'unloaded' }, // unused unicode-range subset
    { family: '"Roboto"', weight: '400', style: 'normal', status: 'loaded' },
    { family: '"Roboto"', weight: '500', style: 'normal', status: 'loaded' },
]
const loadedVariableFonts = [
    { family: '"Montserrat Variable"', weight: '100 900', style: 'normal', status: 'loaded' },
    { family: '"Roboto"', weight: '400', style: 'normal', status: 'loaded' },
    { family: '"Roboto"', weight: '500', style: 'normal', status: 'loaded' },
]

function expectDiff(a, b, pattern, message) {
    writeFileSync(`${tmpDir}/f-a.json`, JSON.stringify(a))
    writeFileSync(`${tmpDir}/f-b.json`, JSON.stringify(b))
    let out = ''
    let failed = false
    try {
        execFileSync('node', [scriptPath, `${tmpDir}/f-a.json`, `${tmpDir}/f-b.json`], { encoding: 'utf8', stdio: 'pipe' })
    } catch (error) {
        failed = error.status === 1
        out = error.stdout
    }
    assert.equal(failed, true, `${message} (got MATCH)`)
    assert.match(out, pattern, `${message} (stdout: ${out})`)
}

const baseCard = withDomFonts('http://localhost:5417/c', makeCard({}), loadedStaticFonts, () => extractSpecimen('[data-card="1"]'))
// Identical loaded webfonts with different fallback stacks must still MATCH (including unicode-range unloaded subsets).
const altFallbackCard = withDomFonts(
    'http://app.localhost/c',
    makeCard({ headingFont: '"Montserrat", "Helvetica Neue", Arial, sans-serif', bodyFont: '"Roboto", Arial, sans-serif' }),
    loadedStaticFonts,
    () => extractSpecimen('[data-card="1"]'),
)
writeFileSync(`${tmpDir}/f-ok-a.json`, JSON.stringify(altFallbackCard))
writeFileSync(`${tmpDir}/f-ok-b.json`, JSON.stringify(baseCard))
assert.match(execFileSync('node', [scriptPath, `${tmpDir}/f-ok-a.json`, `${tmpDir}/f-ok-b.json`], { encoding: 'utf8' }), /^MATCH:/)

// 7a. Montserrat (static) vs Montserrat Variable must FAIL (must not strip " variable").
const varFontCard = withDomFonts(
    'http://app.localhost/c',
    makeCard({ headingFont: '"Montserrat Variable", system-ui, sans-serif' }),
    loadedVariableFonts,
    () => extractSpecimen('[data-card="1"]'),
)
expectDiff(varFontCard, baseCard, /fontFamily: montserrat variable \(loaded\) -> montserrat \(loaded\)/, 'variable vs static font must fail')

// 7b. Declared Montserrat NOT loaded in document.fonts vs loaded Montserrat must FAIL.
const unloadedFontCard = withDomFonts(
    'http://app.localhost/c',
    makeCard({ headingFont: '"Montserrat", system-ui, sans-serif' }),
    loadedVariableFonts, // only Montserrat Variable is loaded, NOT Montserrat
    () => extractSpecimen('[data-card="1"]'),
)
expectDiff(unloadedFontCard, baseCard, /^Summary: [1-9]\d* style diffs/m, 'unloaded webfont falling back to system font must fail')

// 7c. Missing loaded weight (element wants 700, only 400/500 loaded) vs loaded 700 must FAIL.
const missingWeightFonts = [
    { family: '"Montserrat"', weight: '400', style: 'normal', status: 'loaded' },
    { family: '"Montserrat"', weight: '500', style: 'normal', status: 'loaded' },
    { family: '"Roboto"', weight: '400', style: 'normal', status: 'loaded' },
    { family: '"Roboto"', weight: '500', style: 'normal', status: 'loaded' },
]
const fauxBoldCard = withDomFonts('http://app.localhost/c', makeCard({}), missingWeightFonts, () => extractSpecimen('[data-card="1"]'))
expectDiff(fauxBoldCard, baseCard, /missing 700 normal/, 'missing font weight must fail')

// 7d. fontStyle normal vs italic must FAIL.
const italicFonts = [...loadedStaticFonts, { family: '"Montserrat"', weight: '700', style: 'italic', status: 'loaded' }]
const italicCard = withDomFonts('http://app.localhost/c', makeCard({ headingStyle: 'italic' }), italicFonts, () => extractSpecimen('[data-card="1"]'))
expectDiff(italicCard, baseCard, /fontStyle: italic -> normal/, 'italic vs normal fontStyle must fail')

// 7e. Wrong font on non-role <p> description (Montserrat vs Roboto) must FAIL.
const wrongParagraphFontCard = withDomFonts(
    'http://app.localhost/c',
    makeCard({ bodyFont: '"Montserrat", system-ui, sans-serif' }),
    [...loadedStaticFonts, { family: '"Montserrat"', weight: '400', style: 'normal', status: 'loaded' }, { family: '"Montserrat"', weight: '500', style: 'normal', status: 'loaded' }],
    () => extractSpecimen('[data-card="1"]'),
)
expectDiff(wrongParagraphFontCard, baseCard, /fontFamily: montserrat \(loaded\) -> roboto \(loaded\)/, 'font diff on <p> must fail')

// 7f. Subtle distinct surface background (#ffffff vs #f7f9fb, 8 sRGB steps, which the former OKLab 0.02 tolerance let pass) on a <div> root must FAIL.
const tintedBgCard = withDomFonts('http://app.localhost/c', makeCard({ cardBg: 'rgb(247, 249, 251)' }), loadedStaticFonts, () => extractSpecimen('[data-card="1"]'))
expectDiff(tintedBgCard, baseCard, /rgb\(247, 249, 251\) -> rgb\(255, 255, 255\)/, 'subtle surface background #f7f9fb vs #ffffff must fail')

// 7g. Wrong <p> description text past 80 characters inside a <div> scope must FAIL.
const wrongDescCard = withDomFonts(
    'http://app.localhost/c',
    makeCard({ bodyText: 'A long description that sits well beyond eighty characters so component text clipping can never hide a copy difference RIGHT HERE.' }),
    loadedStaticFonts,
    () => extractSpecimen('[data-card="1"]'),
)
expectDiff(wrongDescCard, baseCard, /RIGHT HERE/, 'text diff past 80 chars inside <p> must fail')

// 7h. --extractor output must be completely self-contained when evaluated in an isolated Function scope.
const extractorSrc = execFileSync('node', [scriptPath, '--extractor'], { encoding: 'utf8' })
const isolatedExtract = new Function(`return (${extractorSrc})`)()
const isolatedSpecimen = withDomFonts('http://app.localhost/c', makeCard({}), loadedStaticFonts, () => isolatedExtract('[data-card="1"]'))
assert.equal(isolatedSpecimen.components.length, 2)
assert.equal(Array.isArray(isolatedSpecimen.textRuns), true)
assert.equal(Array.isArray(isolatedSpecimen.loadedFonts), true)
EOF
node "$tmp/test-extract.mjs" "$script" "$tmp"

echo "compare-specimens tests passed"
