import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'

// Standard 8-byte PNG file signature.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// A changed region up to this thickness is typically a border width, 1px offset or anti-aliasing.
const SMALL_REGION_PX = 4
// RGBA bytes per pixel in decoded output and diff overlays.
const RGBA_CHANNELS = 4
// Maximum channel value for opaque red pixels in the diff overlay.
const CHANNEL_MAX = 255
// IEEE 802.3 polynomial used by PNG chunk CRC32.
const CRC_POLYNOMIAL = 0xedb88320

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? CRC_POLYNOMIAL ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
}

function crc32(buffer) {
    let c = 0xffffffff
    for (let i = 0; i < buffer.length; i += 1) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}

function paethPredictor(a, b, c) {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    if (pa <= pb && pa <= pc) return a
    if (pb <= pc) return b
    return c
}

function decodePng(path) {
    const file = realpathSync(resolve(path))
    const bytes = readFileSync(file)
    if (bytes.length < PNG_SIGNATURE.length || !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        throw new Error(`${path}: invalid PNG signature`)
    }

    let offset = PNG_SIGNATURE.length
    let width = 0
    let height = 0
    let bitDepth = 0
    let colorType = 0
    let interlace = 0
    let palette = null
    let transparency = null
    const idatChunks = []

    while (offset + 8 <= bytes.length) {
        const length = bytes.readUInt32BE(offset)
        const type = bytes.subarray(offset + 4, offset + 8).toString('ascii')
        const dataStart = offset + 8
        const dataEnd = dataStart + length
        if (dataEnd + 4 > bytes.length) throw new Error(`${path}: truncated PNG chunk ${type}`)
        const chunk = bytes.subarray(dataStart, dataEnd)
        if (type === 'IHDR') {
            width = chunk.readUInt32BE(0)
            height = chunk.readUInt32BE(4)
            bitDepth = chunk[8]
            colorType = chunk[9]
            interlace = chunk[12]
        } else if (type === 'PLTE') {
            palette = chunk
        } else if (type === 'tRNS') {
            transparency = chunk
        } else if (type === 'IDAT') {
            idatChunks.push(chunk)
        } else if (type === 'IEND') {
            break
        }
        offset = dataEnd + 4
    }

    if (!width || !height || !idatChunks.length) throw new Error(`${path}: incomplete PNG`)
    if (bitDepth !== 8) throw new Error(`${path}: unsupported PNG bit depth ${bitDepth} (expected 8)`)
    if (interlace !== 0) throw new Error(`${path}: interlaced PNGs are not supported`)

    const bppByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
    const bpp = bppByType[colorType]
    if (!bpp) throw new Error(`${path}: unsupported PNG colour type ${colorType}`)
    if (colorType === 3 && !palette) throw new Error(`${path}: indexed PNG missing PLTE chunk`)

    const raw = inflateSync(Buffer.concat(idatChunks))
    const rowBytes = width * bpp
    const expectedLength = height * (rowBytes + 1)
    if (raw.length < expectedLength) throw new Error(`${path}: decompressed PNG data shorter than expected`)

    const prev = new Uint8Array(rowBytes)
    const curr = new Uint8Array(rowBytes)
    const rgba = new Uint8Array(width * height * RGBA_CHANNELS)

    for (let y = 0; y < height; y += 1) {
        const rowStart = y * (rowBytes + 1)
        const filter = raw[rowStart]
        for (let i = 0; i < rowBytes; i += 1) {
            const x = raw[rowStart + 1 + i]
            const a = i >= bpp ? curr[i - bpp] : 0
            const b = prev[i]
            const c = i >= bpp ? prev[i - bpp] : 0
            if (filter === 0) curr[i] = x
            else if (filter === 1) curr[i] = (x + a) & 0xff
            else if (filter === 2) curr[i] = (x + b) & 0xff
            else if (filter === 3) curr[i] = (x + ((a + b) >> 1)) & 0xff
            else if (filter === 4) curr[i] = (x + paethPredictor(a, b, c)) & 0xff
            else throw new Error(`${path}: unsupported PNG filter ${filter}`)
        }

        const outRow = y * width * RGBA_CHANNELS
        for (let x = 0; x < width; x += 1) {
            const src = x * bpp
            const dst = outRow + x * RGBA_CHANNELS
            if (colorType === 6) {
                rgba[dst] = curr[src]
                rgba[dst + 1] = curr[src + 1]
                rgba[dst + 2] = curr[src + 2]
                rgba[dst + 3] = curr[src + 3]
            } else if (colorType === 2) {
                rgba[dst] = curr[src]
                rgba[dst + 1] = curr[src + 1]
                rgba[dst + 2] = curr[src + 2]
                rgba[dst + 3] = CHANNEL_MAX
            } else if (colorType === 0) {
                rgba[dst] = curr[src]
                rgba[dst + 1] = curr[src]
                rgba[dst + 2] = curr[src]
                rgba[dst + 3] = CHANNEL_MAX
            } else if (colorType === 4) {
                rgba[dst] = curr[src]
                rgba[dst + 1] = curr[src]
                rgba[dst + 2] = curr[src]
                rgba[dst + 3] = curr[src + 1]
            } else if (colorType === 3) {
                const idx = curr[src]
                rgba[dst] = palette[idx * 3] ?? 0
                rgba[dst + 1] = palette[idx * 3 + 1] ?? 0
                rgba[dst + 2] = palette[idx * 3 + 2] ?? 0
                rgba[dst + 3] = transparency && idx < transparency.length ? transparency[idx] : CHANNEL_MAX
            }
        }
        prev.set(curr)
    }

    return { file, width, height, rgba }
}

function pngChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii')
    const lengthBuf = Buffer.alloc(4)
    lengthBuf.writeUInt32BE(data.length, 0)
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
    return Buffer.concat([lengthBuf, typeBuf, data, crcBuf])
}

function encodeRgbaPng(width, height, rgba) {
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8 // 8-bit channel depth
    ihdr[9] = 6 // RGBA colour type
    ihdr[10] = 0
    ihdr[11] = 0
    ihdr[12] = 0

    const rowBytes = width * RGBA_CHANNELS
    const raw = Buffer.alloc(height * (rowBytes + 1))
    for (let y = 0; y < height; y += 1) {
        const dst = y * (rowBytes + 1)
        raw[dst] = 0 // Filter type None
        raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), dst + 1)
    }
    const idat = deflateSync(raw)
    return Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
}

function parseArgs(argv) {
    let outPath = null
    const files = []
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--out') {
            if (!argv[i + 1]) return null
            outPath = argv[i + 1]
            i += 1
        } else if (argv[i].startsWith('-')) {
            return null
        } else {
            files.push(argv[i])
        }
    }
    if (files.length !== 2) return null
    return { implPath: files[0], basePath: files[1], outPath }
}

const parsed = parseArgs(process.argv.slice(2))
if (!parsed) {
    console.error('Usage: node compare-pixels.mjs <implementation.png> <baseline.png> [--out <diff.png>]')
    process.exitCode = 2
} else {
    try {
        const impl = decodePng(parsed.implPath)
        const base = decodePng(parsed.basePath)
        if (impl.file === base.file) {
            throw new Error('Capture files must differ: comparing a capture to itself cannot prove parity')
        }
        if (impl.width !== base.width || impl.height !== base.height) {
            console.log(
                `FAIL: capture dimensions differ: ${parsed.implPath} (${impl.width}x${impl.height}) vs ${parsed.basePath} (${base.width}x${base.height}).`,
            )
            process.exitCode = 1
        } else {
            const { width, height } = impl
            const total = width * height
            const overlay = parsed.outPath ? new Uint8Array(width * height * RGBA_CHANNELS) : null
            let changed = 0
            let minX = width
            let minY = height
            let maxX = -1
            let maxY = -1

            for (let i = 0; i < impl.rgba.length; i += RGBA_CHANNELS) {
                if (
                    impl.rgba[i] === base.rgba[i] &&
                    impl.rgba[i + 1] === base.rgba[i + 1] &&
                    impl.rgba[i + 2] === base.rgba[i + 2] &&
                    impl.rgba[i + 3] === base.rgba[i + 3]
                ) {
                    continue
                }
                changed += 1
                if (overlay) {
                    overlay[i] = CHANNEL_MAX
                    overlay[i + 3] = CHANNEL_MAX
                }
                const pixel = i / RGBA_CHANNELS
                const x = pixel % width
                const y = Math.floor(pixel / width)
                if (x < minX) minX = x
                if (y < minY) minY = y
                if (x > maxX) maxX = x
                if (y > maxY) maxY = y
            }

            if (changed === 0) {
                console.log(`PASS: 0/${total} pixels differ (${width}x${height}).`)
            } else {
                const regionWidth = maxX - minX + 1
                const regionHeight = maxY - minY + 1
                const hint =
                    regionWidth <= SMALL_REGION_PX || regionHeight <= SMALL_REGION_PX
                        ? ' A strip this thin is typically a border width, a 1px offset or anti-aliasing: measure styles and geometry with compare-specimens.mjs before recapturing.'
                        : ''
                const lines = [
                    `FAIL: ${changed}/${total} pixels differ (${width}x${height}).`,
                    `Changed region: ${regionWidth}x${regionHeight} at (${minX},${minY}).${hint}`,
                ]
                if (parsed.outPath && overlay) {
                    const outFile = resolve(parsed.outPath)
                    writeFileSync(outFile, encodeRgbaPng(width, height, overlay))
                    lines.push(`Difference map (red = changed): ${outFile}`)
                }
                console.log(lines.join('\n'))
                process.exitCode = 1
            }
        }
    } catch (error) {
        console.error(`Pixel compare failed: ${error.message}`)
        process.exitCode = 1
    }
}
