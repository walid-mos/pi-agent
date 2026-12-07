export type BulletTone = 'success' | 'warning' | 'error' | 'info' | 'neutral'

export type BulletItem = {
	readonly tag: string | null
	readonly tagTone: BulletTone
	readonly text: string
}

export type CommandItem = {
	readonly label: string
	readonly command: string
}

export type BodyBlock =
	| { readonly kind: 'paragraph'; readonly text: string }
	| { readonly kind: 'bullets'; readonly items: readonly BulletItem[] }
	| { readonly kind: 'commands'; readonly items: readonly CommandItem[] }

export type ParsedAlertBody = {
	readonly introBlocks: readonly BodyBlock[]
	readonly agentPrompt: string | null
	readonly outroBlocks: readonly BodyBlock[]
	readonly previewText: string
}

const DELIMITER_LINE = '---'
const BULLET_RE = /^[ \t]*[-•]\s+(.+)$/
const TAG_PREFIX_RE = /^\[([^\]]{1,24})\]\s*(.+)$/
const COMMAND_LINE_RE =
	/^(Pour [^:]{2,56}|Consulte [^:]{2,48}|Voir [^:]{2,48}|Journal [^:]{0,40}|Log [^:]{0,40}|Stopper [^:]{2,48}|Relancer [^:]{2,48})\s*:\s*(.+)$/i

function inferTagTone(tag: string): BulletTone {
	const upper = tag.trim().toUpperCase()
	if (
		upper.includes('OK') ||
		upper.includes('RÉTABLI') ||
		upper.includes('RETABLI') ||
		upper.includes('SUCCESS') ||
		upper.includes('UP') ||
		upper.includes('PASS')
	) {
		return 'success'
	}
	if (
		upper.includes('NOUVEAU') ||
		upper.includes('ÉCHEC') ||
		upper.includes('ECHEC') ||
		upper.includes('FAIL') ||
		upper.includes('ERR') ||
		upper.includes('DOWN')
	) {
		return 'error'
	}
	if (upper.includes('RAPPEL') || upper.includes('WARN') || upper.includes('ALERTE')) {
		return 'warning'
	}
	return 'info'
}

function parseBulletLine(raw: string): BulletItem {
	const trimmed = raw.trim()
	const tagMatch = TAG_PREFIX_RE.exec(trimmed)
	if (tagMatch !== null) {
		const tag = tagMatch[1]?.trim() ?? ''
		const rest = tagMatch[2]?.trim() ?? ''
		if (tag !== '' && rest !== '') {
			return {
				tag,
				tagTone: inferTagTone(tag),
				text: rest,
			}
		}
	}
	return { tag: null, tagTone: 'neutral', text: trimmed }
}

function trimBlankEdgeLines(lines: readonly string[]): string | null {
	let start = 0
	let end = lines.length

	while (start < end) {
		const line = lines[start]
		if (line !== undefined && line.trim() === '') {
			start += 1
		} else {
			break
		}
	}

	while (end > start) {
		const line = lines[end - 1]
		if (line !== undefined && line.trim() === '') {
			end -= 1
		} else {
			break
		}
	}

	if (start >= end) {
		return null
	}
	return lines.slice(start, end).join('\n')
}

function parseBlocks(text: string): readonly BodyBlock[] {
	const trimmed = text.trim()
	if (trimmed === '') {
		return []
	}

	const chunks = trimmed
		.split(/\n[ \t]*\n+/)
		.map((chunk) => chunk.trim())
		.filter((chunk) => chunk !== '')

	const blocks: BodyBlock[] = []

	for (const chunk of chunks) {
		const lines = chunk.split('\n')
		let paragraphLines: string[] = []
		let bulletItems: BulletItem[] = []
		let commandItems: CommandItem[] = []

		const flushParagraph = (): void => {
			if (paragraphLines.length > 0) {
				blocks.push({ kind: 'paragraph', text: paragraphLines.join('\n') })
				paragraphLines = []
			}
		}
		const flushBullets = (): void => {
			if (bulletItems.length > 0) {
				blocks.push({ kind: 'bullets', items: bulletItems })
				bulletItems = []
			}
		}
		const flushCommands = (): void => {
			if (commandItems.length > 0) {
				blocks.push({ kind: 'commands', items: commandItems })
				commandItems = []
			}
		}

		for (const line of lines) {
			const bulletMatch = BULLET_RE.exec(line)
			if (bulletMatch !== null) {
				flushParagraph()
				flushCommands()
				const content = bulletMatch[1]
				if (content !== undefined) {
					bulletItems.push(parseBulletLine(content))
				}
				continue
			}

			const cmdMatch = COMMAND_LINE_RE.exec(line.trim())
			if (cmdMatch !== null) {
				flushParagraph()
				flushBullets()
				const label = cmdMatch[1]?.trim() ?? ''
				const command = cmdMatch[2]?.trim() ?? ''
				if (label !== '' && command !== '') {
					commandItems.push({ label, command })
				}
				continue
			}

			flushBullets()
			flushCommands()
			paragraphLines.push(line)
		}

		flushParagraph()
		flushBullets()
		flushCommands()
	}

	return blocks
}

function extractPreview(blocks: readonly BodyBlock[]): string {
	for (const block of blocks) {
		if (block.kind === 'paragraph') {
			return block.text.replaceAll('\n', ' ').slice(0, 140)
		}
		if (block.kind === 'bullets' && block.items[0] !== undefined) {
			const first = block.items[0]
			const prefix = first.tag !== null ? `[${first.tag}] ` : ''
			return `${prefix}${first.text}`.slice(0, 140)
		}
	}
	return ''
}

export function parseAlertBody(rawBody: string, explicitPrompt: string | null): ParsedAlertBody {
	const normalizedBody = rawBody.replaceAll('\r\n', '\n')

	if (explicitPrompt !== null) {
		const normalizedPrompt = explicitPrompt.replaceAll('\r\n', '\n')
		const prompt = trimBlankEdgeLines(normalizedPrompt.split('\n'))
		const introBlocks = parseBlocks(normalizedBody)
		return {
			introBlocks,
			agentPrompt: prompt,
			outroBlocks: [],
			previewText: extractPreview(introBlocks),
		}
	}

	const lines = normalizedBody.split('\n')
	const delimiterIndices: number[] = []
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index]
		if (line !== undefined && line.trim() === DELIMITER_LINE) {
			delimiterIndices.push(index)
		}
	}

	const firstDelimiter = delimiterIndices[0]
	if (firstDelimiter === undefined) {
		const introBlocks = parseBlocks(normalizedBody)
		return {
			introBlocks,
			agentPrompt: null,
			outroBlocks: [],
			previewText: extractPreview(introBlocks),
		}
	}

	const secondDelimiter = delimiterIndices[1]
	const introText = lines.slice(0, firstDelimiter).join('\n')
	const promptLines =
		secondDelimiter === undefined
			? lines.slice(firstDelimiter + 1)
			: lines.slice(firstDelimiter + 1, secondDelimiter)
	const outroText = secondDelimiter === undefined ? '' : lines.slice(secondDelimiter + 1).join('\n')

	const introBlocks = parseBlocks(introText)
	const outroBlocks = parseBlocks(outroText)

	return {
		introBlocks,
		agentPrompt: trimBlankEdgeLines(promptLines),
		outroBlocks,
		previewText: extractPreview(introBlocks),
	}
}
