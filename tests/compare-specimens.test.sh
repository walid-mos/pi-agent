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
EOF
node "$tmp/test-extract.mjs" "$script" "$tmp"

echo "compare-specimens tests passed"
