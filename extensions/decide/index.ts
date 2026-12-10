/**
 * decide — a Pi tool that answers a closed question with Jev (System One) through the Magpie gateway.
 *
 * The agent settles a choice, a yes/no check, a rating, or a bounding-box lookup on text, JSON, or images
 * without spending an LLM turn: picking a tool, sorting items, inspecting screenshots, or guarding a
 * destructive action. Jev is asked at `group/decide`.
 *
 * The request, the gateway and the checks of the reply are in jev.ts.
 */

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { type Answer, type Assets, askJev, type Box, KINDS, type Kind, loadImageAsset, type Question } from "./jev.ts";

// ---------------------------------------------------------------------------------------------------------------------
// Tool parameters

const Params = Type.Object({
	// StringEnum emits {type: "string", enum}; Unsafe gives it its static type, which TypeBox cannot infer from it.
	kind: Type.Unsafe<Kind>(StringEnum(KINDS, { description: "Question type" })),
	state: Type.Union(
		[
			Type.String(),
			Type.Object({}, { additionalProperties: true }),
			Type.Array(Type.Unknown()),
		],
		{
			description:
				"The content to judge. A string for one message, passage or image reference; a JSON object for named fields or related records; " +
				"a JSON array for a sequence of messages or records. Send identifiers and exact large numbers as strings.",
		},
	),
	question: Type.String({ description: "One sharp question about the state (or target description for kind=box)" }),
	options: Type.Optional(
		Type.Array(Type.String(), {
			description: "choice: the options (2 to 255); score: the levels, lowest first (2 to 10). Not used for noul or box.",
		}),
	),
	images: Type.Optional(
		Type.Record(Type.String(), Type.String(), {
			description:
				"Optional map of reference string -> local PNG or JPEG file path. Every reference key must appear in `state`, `question`, or `options` where that image belongs (use unique tokens that cannot collide with normal words).",
		}),
	),
});

type Params = Static<typeof Params>;

// ---------------------------------------------------------------------------------------------------------------------
// Tool result

/** What the tool returns to the agent. */
type Decision = {
	answer: string | number | Box;
	confidence: number | null;
	probabilities: Record<string, number> | null;
	model: string;
};

// ---------------------------------------------------------------------------------------------------------------------
// Steps

function requireOptions(options: string[] | undefined, max: number, error: string): string[] {
	if (!options || options.length < 2 || options.length > max) throw new Error(error);
	return options;
}

function toQuestion({ kind, question, options }: Params): Question {
	switch (kind) {
		case "noul":
			return { type: "noul", instructions: question };
		case "choice": {
			const choices = requireOptions(options, 255, "choice needs 2 to 255 options");
			return { type: "choice", instructions: question, criteria: Object.fromEntries(choices.map((o) => [o, null])) };
		}
		case "score":
			return { type: "score", instructions: question, criteria: requireOptions(options, 10, "score needs 2 to 10 levels, lowest first") };
		case "box":
			return { type: "box", instructions: question };
	}
}

/** noul has no confidence from Jev: it is the distance from 0.5, scaled to 0..1 (docs.typesafe.ai/confidence.md). */
function toDecision(a: Answer, model: string): Decision {
	switch (a.type) {
		case "noul":
			return { answer: a.noul, confidence: Math.abs(2 * a.noul - 1), probabilities: null, model };
		case "choice":
			return { answer: a.choice, confidence: a.confidence, probabilities: a.probabilities, model };
		case "score":
			return { answer: a.score, confidence: a.confidence, probabilities: a.probabilities, model };
		case "box":
			return { answer: a.box, confidence: a.confidence ?? null, probabilities: null, model };
	}
}

function resolveImagePath(cwd: string, filePath: string): string {
	if (filePath.startsWith("~/")) return join(homedir(), filePath.slice(2));
	return resolve(cwd, filePath);
}

async function loadAssets(cwd: string, images: Record<string, string> | undefined): Promise<Assets | undefined> {
	if (!images) return undefined;
	const entries = Object.entries(images);
	if (!entries.length) return undefined;
	const assets: Assets = {};
	for (const [ref, filePath] of entries) {
		if (!ref.trim()) throw new Error("decide: image reference keys must be non-empty");
		assets[ref] = await loadImageAsset(resolveImagePath(cwd, filePath));
	}
	return assets;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tool

const decideTool = defineTool({
	name: "decide",
	label: "Decide",
	description:
		"Answer one closed question about a given state (text, JSON, or PNG/JPEG images) with Jev, a fast decision model (no text generation). " +
		"kind=choice picks one of `options`; kind=noul gives the probability (0 to 1) that the yes/no `question` is true; " +
		"kind=score rates on ordered `options` levels, lowest first, and returns a position from 0 to n-1; " +
		"kind=box locates a target in an image and returns {top, bottom, left, right} fractions (0 to 1). " +
		"Pass `images` as {ref: path} and place each ref string where the image belongs in `state`, `question`, or `options`. " +
		"Returns the answer with its confidence and probabilities. Ask one sharp judgement per call; keep arithmetic, counting and date comparisons in code.",
	promptSnippet: "Settle a closed question (choice, yes/no, rating, image box) with the Jev decision model",
	promptGuidelines: [
		"Use decide for a closed judgement on text or PNG/JPEG images you already have (which option fits, is this destructive, how severe, locate a visual target) instead of reasoning it out at length.",
		"Treat decide answers as signals: act on a choice only when its confidence is at least 0.4; read a noul of 0.7 or more as yes, 0.3 or less as no, and ask the user in between.",
		"Before a destructive or irreversible action, call decide with kind=noul and ask whether the action destroys or irreversibly changes data; if the answer is not clearly no, confirm with the user.",
		"Do not use decide for arithmetic, counting, comparing dates or generating text.",
	],
	parameters: Params,

	async execute(_toolCallId, params, signal, _onUpdate, ctx) {
		const assets = await loadAssets(ctx.cwd, params.images);
		const { model, answer } = await askJev(ctx, params.state, toQuestion(params), signal, assets);
		const decision = toDecision(answer, model);
		return { content: [{ type: "text", text: JSON.stringify(decision) }], details: decision };
	},
});

export default function (pi: ExtensionAPI) {
	pi.registerTool(decideTool);
}
