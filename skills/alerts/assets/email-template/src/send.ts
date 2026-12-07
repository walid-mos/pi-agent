import { writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

import { createEmailManager, renderTemplate } from '@nextnode-solutions/email-manager'

import { ALERT_SEVERITIES, AlertEmail } from './alert-email.js'
import { parseAlertBody } from './parse-body.js'

import type { EmailErrorCode } from '@nextnode-solutions/email-manager'
import type { AlertEmailProps, AlertSeverity } from './alert-email.js'

const MAX_ATTEMPTS = 5 // absorbs brief DNS/network blips right after a Mac wakes from sleep
const RETRY_DELAY_MS = 10_000 // keeps total retry window under a minute

const RETRYABLE_ERROR_CODES: ReadonlySet<EmailErrorCode> = new Set([
	'NETWORK_ERROR',
	'RATE_LIMIT_ERROR',
	'PROVIDER_ERROR',
	'UNKNOWN_ERROR',
])

type CliMode =
	| { readonly kind: 'send' }
	| {
			readonly kind: 'render'
			readonly htmlPath: string
			readonly textPath: string | null
	  }

function fail(message: string): never {
	process.stderr.write(`send-alert: ${message}\n`)
	process.exit(1)
}

function parseCliMode(argv: readonly string[]): CliMode {
	if (argv.length === 0) {
		return { kind: 'send' }
	}

	let htmlPath: string | null = null
	let textPath: string | null = null

	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index]
		if (arg === '--render-html') {
			const next = argv[index + 1]
			if (next === undefined || next.trim() === '') {
				fail('--render-html requires an output file path')
			}
			htmlPath = next
			index += 1
		} else if (arg === '--render-text') {
			const next = argv[index + 1]
			if (next === undefined || next.trim() === '') {
				fail('--render-text requires an output file path')
			}
			textPath = next
			index += 1
		} else {
			fail(`unknown argument '${arg ?? ''}'`)
		}
	}

	if (htmlPath === null) {
		fail('--render-text must be paired with --render-html <file>')
	}

	return { kind: 'render', htmlPath, textPath }
}

function parseSeverity(raw: string | undefined): AlertSeverity {
	if (raw === undefined || raw.trim() === '') {
		return 'info'
	}
	for (const candidate of ALERT_SEVERITIES) {
		if (raw === candidate) {
			return candidate
		}
	}
	return fail(`invalid severity '${raw}': expected one of ${ALERT_SEVERITIES.join(', ')}`)
}

function readOptionalNonBlank(raw: string | undefined): string | null {
	if (raw === undefined) {
		return null
	}
	const trimmed = raw.trim()
	return trimmed === '' ? null : trimmed
}

function parseOptionalHttpsUrl(name: string, raw: string | undefined): string | null {
	const value = readOptionalNonBlank(raw)
	if (value === null) {
		return null
	}
	let parsed: URL
	try {
		parsed = new URL(value)
	} catch {
		fail(`${name} must be a valid https:// URL`)
	}
	if (parsed.protocol !== 'https:') {
		fail(`${name} must use https://`)
	}
	return parsed.toString()
}

function formatTimestamp(date: Date): string {
	const formatter = new Intl.DateTimeFormat('en-GB', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
		timeZoneName: 'short',
	})
	const parts = formatter.formatToParts(date)
	const partOf = (type: Intl.DateTimeFormatPartTypes): string =>
		parts.find((part) => part.type === type)?.value ?? ''
	const year = partOf('year')
	const month = partOf('month')
	const day = partOf('day')
	const hour = partOf('hour')
	const minute = partOf('minute')
	const tz = partOf('timeZoneName')
	return `${year}-${month}-${day} ${hour}:${minute} ${tz}`.trim()
}

async function readStdin(): Promise<string> {
	const chunks: Buffer[] = []
	for await (const chunk of process.stdin) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
	}
	return Buffer.concat(chunks).toString('utf8')
}

function buildProps(body: string, logoUrl: string | null): AlertEmailProps {
	const subject = readOptionalNonBlank(process.env.ALERT_SUBJECT)
	if (subject === null) {
		fail('subject must not be blank')
	}

	if (body.trim() === '') {
		fail('body must not be blank')
	}

	const severity = parseSeverity(process.env.ALERT_SEVERITY)
	const source = readOptionalNonBlank(process.env.ALERT_SOURCE)
	const explicitPrompt = readOptionalNonBlank(process.env.ALERT_PROMPT)
	const actionUrl = parseOptionalHttpsUrl('ALERT_ACTION_URL', process.env.ALERT_ACTION_URL)
	const actionLabel = readOptionalNonBlank(process.env.ALERT_ACTION_LABEL)
	const parsed = parseAlertBody(body, explicitPrompt)

	return {
		subject,
		severity,
		introBlocks: parsed.introBlocks,
		agentPrompt: parsed.agentPrompt,
		outroBlocks: parsed.outroBlocks,
		previewText: parsed.previewText,
		source,
		sentAt: formatTimestamp(new Date()),
		logoUrl,
		actionUrl,
		actionLabel,
	}
}

async function renderToFiles(
	props: AlertEmailProps,
	htmlPath: string,
	textPath: string | null,
): Promise<void> {
	const rendered = await renderTemplate(AlertEmail, props, {
		plainText: textPath !== null,
		pretty: false,
	})
	if (!rendered.success) {
		fail(`template render failed (${rendered.error.code}): ${rendered.error.message}`)
	}
	await writeFile(htmlPath, rendered.data.html, 'utf8')
	if (textPath !== null) {
		await writeFile(textPath, rendered.data.text ?? '', 'utf8')
	}
}

async function sendAlertEmail(props: AlertEmailProps): Promise<void> {
	const apiKey = readOptionalNonBlank(process.env.RESEND_API_KEY)
	const from = readOptionalNonBlank(process.env.MAIL_FROM)
	const to = readOptionalNonBlank(process.env.MAIL_TO)

	delete process.env.RESEND_API_KEY
	delete process.env.MAIL_FROM
	delete process.env.MAIL_TO

	if (apiKey === null || from === null || to === null) {
		fail('core:/tools/alerts must define RESEND_API_KEY, MAIL_FROM and MAIL_TO')
	}

	const manager = await createEmailManager({
		provider: 'resend',
		providerConfig: { apiKey },
		defaultFrom: from,
		templateOptions: { plainText: true },
	})

	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
		const result = await manager.send({
			to,
			subject: props.subject,
			template: AlertEmail,
			props,
		})

		if (result.success) {
			return
		}

		const retryable = RETRYABLE_ERROR_CODES.has(result.error.code)
		if (!retryable || attempt === MAX_ATTEMPTS) {
			fail(`Resend send failed (${result.error.code}): ${result.error.message}`)
		}

		await delay(RETRY_DELAY_MS)
	}
}

async function main(): Promise<void> {
	const mode = parseCliMode(process.argv.slice(2))
	const logoUrl = parseOptionalHttpsUrl('ALERT_LOGO_URL', process.env.ALERT_LOGO_URL)
	const body = await readStdin()
	const props = buildProps(body, logoUrl)

	switch (mode.kind) {
		case 'render':
			await renderToFiles(props, mode.htmlPath, mode.textPath)
			return
		case 'send':
			await sendAlertEmail(props)
			return
		default: {
			const unhandled: never = mode
			fail(`unexpected CLI mode: ${String(unhandled)}`)
		}
	}
}

main().catch((error: unknown) => {
	const message = error instanceof Error ? error.message : String(error)
	fail(message)
})
