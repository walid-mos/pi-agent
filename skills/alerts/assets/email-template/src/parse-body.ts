export type ParsedAlertBody = {
	readonly introParagraphs: readonly string[]
	readonly agentPrompt: string | null
	readonly outroParagraphs: readonly string[]
}

const DELIMITER_LINE = '---'

function splitParagraphs(text: string): readonly string[] {
	const trimmed = text.trim()
	if (trimmed === '') {
		return []
	}
	return trimmed
		.split(/\n[ \t]*\n+/)
		.map((chunk) => chunk.trim())
		.filter((chunk) => chunk !== '')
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

export function parseAlertBody(rawBody: string, explicitPrompt: string | null): ParsedAlertBody {
	const normalizedBody = rawBody.replaceAll('\r\n', '\n')

	if (explicitPrompt !== null) {
		const normalizedPrompt = explicitPrompt.replaceAll('\r\n', '\n')
		const prompt = trimBlankEdgeLines(normalizedPrompt.split('\n'))
		return {
			introParagraphs: splitParagraphs(normalizedBody),
			agentPrompt: prompt,
			outroParagraphs: [],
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
		return {
			introParagraphs: splitParagraphs(normalizedBody),
			agentPrompt: null,
			outroParagraphs: [],
		}
	}

	const secondDelimiter = delimiterIndices[1]
	const introText = lines.slice(0, firstDelimiter).join('\n')
	const promptLines =
		secondDelimiter === undefined
			? lines.slice(firstDelimiter + 1)
			: lines.slice(firstDelimiter + 1, secondDelimiter)
	const outroText = secondDelimiter === undefined ? '' : lines.slice(secondDelimiter + 1).join('\n')

	return {
		introParagraphs: splitParagraphs(introText),
		agentPrompt: trimBlankEdgeLines(promptLines),
		outroParagraphs: splitParagraphs(outroText),
	}
}
