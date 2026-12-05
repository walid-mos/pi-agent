import {
	Body,
	Column,
	Container,
	Font,
	Head,
	Heading,
	Html,
	Img,
	Preview,
	Row,
	Section,
	Text,
} from '@react-email/components'
import { Fragment } from 'react'

import type { CSSProperties, ReactElement } from 'react'

export const ALERT_SEVERITIES = ['info', 'warning', 'error'] as const
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number]

export type AlertEmailProps = {
	readonly subject: string
	readonly severity: AlertSeverity
	readonly introParagraphs: readonly string[]
	readonly agentPrompt: string | null
	readonly outroParagraphs: readonly string[]
	readonly source: string | null
	readonly sentAt: string
	readonly logoUrl: string | null
}

type BadgeTheme = {
	readonly label: string
	readonly color: string
	readonly backgroundColor: string
}

const BADGE_THEMES: Readonly<Record<AlertSeverity, BadgeTheme>> = {
	info: {
		label: 'Info',
		color: '#08786C',
		backgroundColor: '#E5FDF8',
	},
	warning: {
		label: 'Warning',
		color: '#8C5003',
		backgroundColor: '#FFF5E8',
	},
	error: {
		label: 'Error',
		color: '#D02A3A',
		backgroundColor: '#FFF2F1',
	},
}

const FONT_SANS =
	'"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif'
const FONT_MONO =
	'"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

const PLUS_JAKARTA_WOFF2 =
	'https://fonts.gstatic.com/s/plusjakartasans/v12/LDIoaomQNQcsA88c7O9yZ4KMCoOg4Ko20yygg_vb.woff2'
const JETBRAINS_MONO_WOFF2 =
	'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwgknk-4.woff2'

const styles = {
	body: {
		backgroundColor: '#F5F7FA',
		color: '#141A30',
		fontFamily: FONT_SANS,
		margin: 0,
		padding: '32px 16px',
	},
	card: {
		backgroundColor: '#FFFFFF',
		border: '1px solid #D5D9E3',
		borderRadius: '8px',
		margin: '0 auto',
		maxWidth: '600px',
		width: '100%',
	},
	header: {
		borderBottom: '1px solid #D5D9E3',
		padding: '24px 28px 20px 28px',
	},
	logo: {
		display: 'block',
		height: '28px',
		width: '124px',
	},
	badgeCell: {
		textAlign: 'right',
		verticalAlign: 'middle',
	},
	badge: {
		borderRadius: '2px',
		display: 'inline-block',
		fontFamily: FONT_SANS,
		fontSize: '13px',
		fontWeight: 600,
		letterSpacing: '0.005em',
		lineHeight: '16px',
		padding: '4px 8px',
		whiteSpace: 'nowrap',
	},
	badgePixel: {
		borderRadius: '0px',
		display: 'inline-block',
		height: '6px',
		marginRight: '6px',
		verticalAlign: 'middle',
		width: '6px',
	},
	content: {
		padding: '24px 28px 24px 28px',
	},
	heading: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '20px',
		fontWeight: 700,
		letterSpacing: '-0.014em',
		lineHeight: '1.3',
		margin: '0 0 16px 0',
		textAlign: 'left',
	},
	paragraph: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '15px',
		lineHeight: '1.6',
		margin: '0 0 12px 0',
		textAlign: 'left',
	},
	paragraphLast: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '15px',
		lineHeight: '1.6',
		margin: '0',
		textAlign: 'left',
	},
	outroParagraph: {
		color: '#525A72',
		fontFamily: FONT_SANS,
		fontSize: '14px',
		lineHeight: '1.55',
		margin: '16px 0 0 0',
		textAlign: 'left',
	},
	promptSection: {
		marginTop: '20px',
	},
	promptLabel: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '14px',
		fontWeight: 600,
		letterSpacing: '-0.01em',
		lineHeight: '1.35',
		margin: '0 0 8px 0',
		textAlign: 'left',
	},
	promptWell: {
		backgroundColor: '#F5F7FA',
		border: '1px solid #D5D9E3',
		borderRadius: '4px',
		padding: '16px 18px',
	},
	promptCode: {
		color: '#141A30',
		fontFamily: FONT_MONO,
		fontSize: '12.5px',
		lineHeight: '1.55',
		margin: 0,
		overflowWrap: 'break-word',
		textAlign: 'left',
		whiteSpace: 'pre-wrap',
		wordBreak: 'break-word',
	},
	footer: {
		backgroundColor: '#FBFCFE',
		borderBottomLeftRadius: '8px',
		borderBottomRightRadius: '8px',
		borderTop: '1px solid #D5D9E3',
		padding: '16px 28px 20px 28px',
	},
	footerMeta: {
		color: '#61687E',
		fontFamily: FONT_SANS,
		fontSize: '12px',
		lineHeight: '1.5',
		margin: '0 0 4px 0',
		textAlign: 'left',
	},
	footerNote: {
		color: '#61687E',
		fontFamily: FONT_SANS,
		fontSize: '12px',
		lineHeight: '1.5',
		margin: 0,
		textAlign: 'left',
	},
} as const satisfies Record<string, CSSProperties>

function renderLines(paragraph: string): readonly ReactElement[] {
	const lines = paragraph.split('\n')
	return lines.map((line, index) => (
		<Fragment key={`${String(index)}-${line}`}>
			{index > 0 ? <br /> : null}
			{line}
		</Fragment>
	))
}

export function AlertEmail(props: AlertEmailProps): ReactElement {
	const badgeTheme = BADGE_THEMES[props.severity]
	const previewText = props.introParagraphs[0] ?? props.subject
	const metadataLine =
		props.source === null
			? `Sent ${props.sentAt}`
			: `Sent ${props.sentAt} · Source: ${props.source}`

	return (
		<Html lang="en">
			<Head>
				<Font
					fontFamily="Plus Jakarta Sans"
					fallbackFontFamily={['Arial', 'Helvetica', 'sans-serif']}
					webFont={{ url: PLUS_JAKARTA_WOFF2, format: 'woff2' }}
					fontWeight={400}
					fontStyle="normal"
				/>
				<Font
					fontFamily="Plus Jakarta Sans"
					fallbackFontFamily={['Arial', 'Helvetica', 'sans-serif']}
					webFont={{ url: PLUS_JAKARTA_WOFF2, format: 'woff2' }}
					fontWeight={600}
					fontStyle="normal"
				/>
				<Font
					fontFamily="Plus Jakarta Sans"
					fallbackFontFamily={['Arial', 'Helvetica', 'sans-serif']}
					webFont={{ url: PLUS_JAKARTA_WOFF2, format: 'woff2' }}
					fontWeight={700}
					fontStyle="normal"
				/>
				<Font
					fontFamily="JetBrains Mono"
					fallbackFontFamily="monospace"
					webFont={{ url: JETBRAINS_MONO_WOFF2, format: 'woff2' }}
					fontWeight={400}
					fontStyle="normal"
				/>
			</Head>
			<Preview>{previewText}</Preview>
			<Body style={styles.body}>
				<Container style={styles.card}>
					<Section style={styles.header}>
						<Row>
							{props.logoUrl === null ? null : (
								<Column style={{ verticalAlign: 'middle' }}>
									<Img
										src={props.logoUrl}
										alt="NextNode"
										width={124}
										height={28}
										style={styles.logo}
									/>
								</Column>
							)}
							<Column style={styles.badgeCell}>
								<span
									style={{
										...styles.badge,
										backgroundColor: badgeTheme.backgroundColor,
										color: badgeTheme.color,
									}}
								>
									<span
										aria-hidden="true"
										style={{
											...styles.badgePixel,
											backgroundColor: badgeTheme.color,
										}}
									/>
									{badgeTheme.label}
								</span>
							</Column>
						</Row>
					</Section>

					<Section style={styles.content}>
						<Heading as="h1" style={styles.heading}>
							{props.subject}
						</Heading>

						{props.introParagraphs.map((paragraph, index) => {
							const isLast =
								index === props.introParagraphs.length - 1 &&
								props.agentPrompt === null &&
								props.outroParagraphs.length === 0
							return (
								<Text
									key={`${String(index)}-${paragraph.slice(0, 24)}`}
									style={isLast ? styles.paragraphLast : styles.paragraph}
								>
									{renderLines(paragraph)}
								</Text>
							)
						})}

						{props.agentPrompt === null ? null : (
							<Section style={styles.promptSection}>
								<Text style={styles.promptLabel}>Agent prompt</Text>
								<Section style={styles.promptWell}>
									<pre style={styles.promptCode}>{props.agentPrompt}</pre>
								</Section>
							</Section>
						)}

						{props.outroParagraphs.map((paragraph, index) => (
							<Text
								key={`${String(index)}-${paragraph.slice(0, 24)}`}
								style={styles.outroParagraph}
							>
								{renderLines(paragraph)}
							</Text>
						))}
					</Section>

					<Section style={styles.footer}>
						<Text style={styles.footerMeta}>{metadataLine}</Text>
						<Text style={styles.footerNote}>
							Automated alert. Stop or remove the watcher or scheduled job that sent this message if
							it should not repeat.
						</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	)
}
