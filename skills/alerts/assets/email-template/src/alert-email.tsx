import {
	Body,
	Button,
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
import type { BodyBlock, BulletTone } from './parse-body.js'

export const ALERT_SEVERITIES = ['info', 'success', 'warning', 'error'] as const
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number]

export type AlertEmailProps = {
	readonly subject: string
	readonly severity: AlertSeverity
	readonly introBlocks: readonly BodyBlock[]
	readonly agentPrompt: string | null
	readonly outroBlocks: readonly BodyBlock[]
	readonly previewText: string
	readonly source: string | null
	readonly sentAt: string
	readonly logoUrl: string | null
	readonly iconUrl?: string | null
	readonly actionUrl?: string | null
	readonly actionLabel?: string | null
}

type StatusTheme = {
	readonly label: string
	readonly statusHeadline: string
	readonly color: string
	readonly backgroundColor: string
	readonly borderColor: string
	readonly pixelColor: string
	readonly iconFilename: string
}

// Exact NextNode design tokens (tokens/tokens.css): Paper ground, Ink neutrals, Teal for success, Amber for warning, Red for danger.
const STATUS_THEMES: Readonly<Record<AlertSeverity, StatusTheme>> = {
	success: {
		label: 'Success',
		statusHeadline: 'Opérationnel',
		color: '#08786C',
		backgroundColor: '#E5FDF8',
		borderColor: '#9DF3E5',
		pixelColor: '#0D9488',
		iconFilename: 'icon-success-v1.png',
	},
	error: {
		label: 'Error',
		statusHeadline: 'Anomalie détectée',
		color: '#B32130',
		backgroundColor: '#FFF2F1',
		borderColor: '#FFDFDD',
		pixelColor: '#D02A3A',
		iconFilename: 'icon-error-v1.png',
	},
	warning: {
		label: 'Warning',
		statusHeadline: 'Attention requise',
		color: '#8C5003',
		backgroundColor: '#FFF5E8',
		borderColor: '#FFE7C8',
		pixelColor: '#8C5003',
		iconFilename: 'icon-warning-v1.png',
	},
	info: {
		label: 'Info',
		statusHeadline: 'Notification',
		color: '#3C445E',
		backgroundColor: '#E9EBF1',
		borderColor: '#D5D9E3',
		pixelColor: '#525A72',
		iconFilename: 'icon-info-v1.png',
	},
}

const TAG_THEMES: Readonly<
	Record<BulletTone, { readonly color: string; readonly bg: string; readonly pixel: string }>
> = {
	success: { color: '#08786C', bg: '#E5FDF8', pixel: '#0D9488' },
	error: { color: '#B32130', bg: '#FFF2F1', pixel: '#D02A3A' },
	warning: { color: '#8C5003', bg: '#FFF5E8', pixel: '#8C5003' },
	info: { color: '#3C445E', bg: '#E9EBF1', pixel: '#525A72' },
	neutral: { color: '#525A72', bg: '#F5F7FA', pixel: '#61687E' },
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
		maxWidth: '620px',
		width: '100%',
	},
	header: {
		borderBottom: '1px solid #E9EBF1',
		padding: '20px 28px',
	},
	logo: {
		display: 'block',
		height: '26px',
		width: '115px',
	},
	badgeCell: {
		textAlign: 'right',
		verticalAlign: 'middle',
	},
	badge: {
		borderRadius: '2px',
		display: 'inline-block',
		fontFamily: FONT_SANS,
		fontSize: '12px',
		fontWeight: 600,
		letterSpacing: '0.01em',
		lineHeight: '16px',
		padding: '4px 9px',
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
		padding: '24px 28px 26px 28px',
	},
	// Status callout banner: full border + tint (never a single-side colored bar, per DESIGN.md).
	statusHero: {
		borderRadius: '6px',
		marginBottom: '16px',
		padding: '18px 20px',
	},
	statusIconCell: {
		paddingRight: '16px',
		verticalAlign: 'middle',
		width: '42px',
	},
	statusIcon: {
		display: 'block',
		height: '42px',
		width: '42px',
	},
	statusTitleCell: {
		verticalAlign: 'middle',
	},
	statusSubtitle: {
		fontFamily: FONT_SANS,
		fontSize: '12px',
		fontWeight: 600,
		letterSpacing: '0.005em',
		lineHeight: '16px',
		margin: '0 0 4px 0',
		textAlign: 'left',
	},
	heading: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '19px',
		fontWeight: 700,
		letterSpacing: '-0.018em',
		lineHeight: '1.3',
		margin: 0,
		textAlign: 'left',
	},
	metaStrip: {
		backgroundColor: '#F5F7FA',
		border: '1px solid #D5D9E3',
		borderRadius: '6px',
		marginBottom: '20px',
		padding: '12px 16px',
	},
	metaCol: {
		paddingRight: '12px',
		verticalAlign: 'top',
	},
	metaLabel: {
		color: '#61687E',
		fontFamily: FONT_SANS,
		fontSize: '11px',
		fontWeight: 600,
		lineHeight: '14px',
		margin: '0 0 3px 0',
		textAlign: 'left',
	},
	metaValue: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '13px',
		fontWeight: 600,
		lineHeight: '18px',
		margin: 0,
		textAlign: 'left',
	},
	metaValueMono: {
		color: '#141A30',
		fontFamily: FONT_MONO,
		fontSize: '12px',
		fontWeight: 500,
		lineHeight: '18px',
		margin: 0,
		textAlign: 'left',
	},
	paragraph: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '15px',
		lineHeight: '1.6',
		margin: '0 0 14px 0',
		textAlign: 'left',
	},
	paragraphLast: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '15px',
		lineHeight: '1.6',
		margin: 0,
		textAlign: 'left',
	},
	outroParagraph: {
		color: '#525A72',
		fontFamily: FONT_SANS,
		fontSize: '13.5px',
		lineHeight: '1.55',
		margin: '14px 0 0 0',
		textAlign: 'left',
	},
	listCard: {
		backgroundColor: '#FFFFFF',
		border: '1px solid #D5D9E3',
		borderRadius: '6px',
		margin: '0 0 16px 0',
	},
	listRow: {
		borderBottom: '1px solid #E9EBF1',
		padding: '12px 16px',
	},
	listRowLast: {
		padding: '12px 16px',
	},
	listPixelCell: {
		paddingRight: '10px',
		paddingTop: '6px',
		verticalAlign: 'top',
		width: '16px',
	},
	listPixel: {
		borderRadius: '0px',
		display: 'block',
		height: '6px',
		width: '6px',
	},
	listTextCell: {
		verticalAlign: 'top',
	},
	listText: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '14px',
		lineHeight: '1.5',
		margin: 0,
		textAlign: 'left',
	},
	inlineTag: {
		borderRadius: '2px',
		display: 'inline-block',
		fontFamily: FONT_SANS,
		fontSize: '11px',
		fontWeight: 600,
		lineHeight: '14px',
		marginRight: '8px',
		padding: '2px 6px',
		verticalAlign: 'middle',
	},
	commandsCard: {
		backgroundColor: '#F5F7FA',
		border: '1px solid #D5D9E3',
		borderRadius: '6px',
		margin: '16px 0 0 0',
		padding: '14px 16px',
	},
	commandsTitle: {
		color: '#525A72',
		fontFamily: FONT_SANS,
		fontSize: '12px',
		fontWeight: 600,
		lineHeight: '16px',
		margin: '0 0 10px 0',
		textAlign: 'left',
	},
	commandRow: {
		margin: '0 0 10px 0',
	},
	commandRowLast: {
		margin: 0,
	},
	commandLabel: {
		color: '#525A72',
		fontFamily: FONT_SANS,
		fontSize: '12.5px',
		fontWeight: 500,
		lineHeight: '18px',
		margin: '0 0 4px 0',
		textAlign: 'left',
	},
	commandCode: {
		backgroundColor: '#FFFFFF',
		border: '1px solid #D5D9E3',
		borderRadius: '4px',
		color: '#141A30',
		display: 'block',
		fontFamily: FONT_MONO,
		fontSize: '12px',
		lineHeight: '1.5',
		margin: 0,
		overflowWrap: 'break-word',
		padding: '7px 10px',
		textAlign: 'left',
		wordBreak: 'break-word',
	},
	promptSection: {
		marginTop: '18px',
	},
	promptLabel: {
		color: '#141A30',
		fontFamily: FONT_SANS,
		fontSize: '13px',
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
	ctaSection: {
		marginTop: '22px',
	},
	ctaButton: {
		backgroundColor: '#141A30',
		borderRadius: '4px',
		color: '#F5F7FA',
		display: 'inline-block',
		fontFamily: FONT_SANS,
		fontSize: '14px',
		fontWeight: 600,
		lineHeight: '20px',
		padding: '11px 18px',
		textDecoration: 'none',
	},
	footer: {
		backgroundColor: '#FBFCFE',
		borderBottomLeftRadius: '8px',
		borderBottomRightRadius: '8px',
		borderTop: '1px solid #E9EBF1',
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

function resolveIconUrl(props: AlertEmailProps, theme: StatusTheme): string | null {
	if (props.iconUrl !== undefined && props.iconUrl !== null && props.iconUrl.trim() !== '') {
		return props.iconUrl
	}
	if (props.logoUrl === null) {
		return null
	}
	try {
		return new URL(theme.iconFilename, props.logoUrl).toString()
	} catch {
		return null
	}
}

function renderLines(text: string): readonly ReactElement[] {
	const lines = text.split('\n')
	return lines.map((line, index) => (
		<Fragment key={`${String(index)}-${line}`}>
			{index > 0 ? <br /> : null}
			{line}
		</Fragment>
	))
}

function renderBlocks(
	blocks: readonly BodyBlock[],
	theme: StatusTheme,
	isOutro: boolean,
	hasFollowingContent: boolean,
): readonly ReactElement[] {
	return blocks.map((block, index) => {
		const isLast = index === blocks.length - 1 && !hasFollowingContent

		if (block.kind === 'paragraph') {
			return (
				<Text
					key={`p-${String(index)}-${block.text.slice(0, 20)}`}
					style={isOutro ? styles.outroParagraph : isLast ? styles.paragraphLast : styles.paragraph}
				>
					{renderLines(block.text)}
				</Text>
			)
		}

		if (block.kind === 'bullets') {
			return (
				<Section key={`b-${String(index)}`} style={styles.listCard}>
					{block.items.map((item, itemIdx) => {
						const itemIsLast = itemIdx === block.items.length - 1
						const tone = item.tag !== null ? TAG_THEMES[item.tagTone] : null
						const pixelColor = tone !== null ? tone.pixel : theme.pixelColor
						return (
							<Row
								key={`bi-${String(itemIdx)}-${item.text.slice(0, 20)}`}
								style={itemIsLast ? styles.listRowLast : styles.listRow}
							>
								<Column style={styles.listPixelCell}>
									<span
										aria-hidden="true"
										style={{ ...styles.listPixel, backgroundColor: pixelColor }}
									/>
								</Column>
								<Column style={styles.listTextCell}>
									<Text style={styles.listText}>
										{item.tag !== null && tone !== null ? (
											<span
												style={{
													...styles.inlineTag,
													backgroundColor: tone.bg,
													color: tone.color,
												}}
											>
												{item.tag}
											</span>
										) : null}
										{item.text}
									</Text>
								</Column>
							</Row>
						)
					})}
				</Section>
			)
		}

		return (
			<Section key={`c-${String(index)}`} style={styles.commandsCard}>
				<Text style={styles.commandsTitle}>Actions rapides</Text>
				{block.items.map((item, itemIdx) => (
					<Section
						key={`ci-${String(itemIdx)}-${item.label}`}
						style={itemIdx === block.items.length - 1 ? styles.commandRowLast : styles.commandRow}
					>
						<Text style={styles.commandLabel}>{item.label}</Text>
						<Text style={styles.commandCode}>{item.command}</Text>
					</Section>
				))}
			</Section>
		)
	})
}

export function AlertEmail(props: AlertEmailProps): ReactElement {
	const theme = STATUS_THEMES[props.severity]
	const iconUrl = resolveIconUrl(props, theme)
	const previewText = props.previewText !== '' ? props.previewText : props.subject
	const metadataLine =
		props.source === null
			? `Envoyé le ${props.sentAt}`
			: `Envoyé le ${props.sentAt} · Source : ${props.source}`

	return (
		<Html lang="fr">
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
										width={115}
										height={26}
										style={styles.logo}
									/>
								</Column>
							)}
							<Column style={styles.badgeCell}>
								<span
									style={{
										...styles.badge,
										backgroundColor: theme.backgroundColor,
										border: `1px solid ${theme.borderColor}`,
										color: theme.color,
									}}
								>
									<span
										aria-hidden="true"
										style={{
											...styles.badgePixel,
											backgroundColor: theme.pixelColor,
										}}
									/>
									{theme.label}
								</span>
							</Column>
						</Row>
					</Section>

					<Section style={styles.content}>
						<Section
							style={{
								...styles.statusHero,
								backgroundColor: theme.backgroundColor,
								border: `1px solid ${theme.borderColor}`,
							}}
						>
							<Row>
								{iconUrl === null ? null : (
									<Column style={styles.statusIconCell}>
										<Img
											src={iconUrl}
											alt={theme.label}
											width={42}
											height={42}
											style={styles.statusIcon}
										/>
									</Column>
								)}
								<Column style={styles.statusTitleCell}>
									<Text style={{ ...styles.statusSubtitle, color: theme.color }}>
										{theme.statusHeadline}
									</Text>
									<Heading as="h1" style={styles.heading}>
										{props.subject}
									</Heading>
								</Column>
							</Row>
						</Section>

						<Section style={styles.metaStrip}>
							<Row>
								<Column style={{ ...styles.metaCol, width: '28%' }}>
									<Text style={styles.metaLabel}>Statut</Text>
									<Text style={{ ...styles.metaValue, color: theme.color }}>{theme.label}</Text>
								</Column>
								<Column style={{ ...styles.metaCol, width: '38%' }}>
									<Text style={styles.metaLabel}>Source</Text>
									<Text style={styles.metaValueMono}>{props.source ?? 'homelab'}</Text>
								</Column>
								<Column style={{ width: '34%', verticalAlign: 'top' }}>
									<Text style={styles.metaLabel}>Date</Text>
									<Text style={styles.metaValueMono}>{props.sentAt}</Text>
								</Column>
							</Row>
						</Section>

						{renderBlocks(
							props.introBlocks,
							theme,
							false,
							props.agentPrompt !== null || props.outroBlocks.length > 0,
						)}

						{props.agentPrompt === null ? null : (
							<Section style={styles.promptSection}>
								<Text style={styles.promptLabel}>Prompt agent</Text>
								<Section style={styles.promptWell}>
									<pre style={styles.promptCode}>{props.agentPrompt}</pre>
								</Section>
							</Section>
						)}

						{renderBlocks(props.outroBlocks, theme, true, false)}

						{props.actionUrl !== undefined &&
						props.actionUrl !== null &&
						props.actionUrl.trim() !== '' ? (
							<Section style={styles.ctaSection}>
								<Button href={props.actionUrl} style={styles.ctaButton}>
									{props.actionLabel ?? 'Ouvrir le dashboard'}
								</Button>
							</Section>
						) : null}
					</Section>

					<Section style={styles.footer}>
						<Text style={styles.footerMeta}>{metadataLine}</Text>
						<Text style={styles.footerNote}>
							Alerte automatique NextNode Ops. Désactive le watcher ou le job planifié correspondant
							pour arrêter la répétition.
						</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	)
}
