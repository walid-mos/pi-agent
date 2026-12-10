/**
 * Jev (System One) through the Magpie gateway: one closed question about a state (text, JSON, or images),
 * answered without generating text. The `decide` tool, `goal` extension and `background-watchdog` ask it.
 *
 * Uses the `magpie` provider configured in Pi (models.json for the address, auth.json for the key): the
 * address and key come from Pi's model registry. No other network call, no file written, no extra dependency.
 *
 * Jev API: https://docs.typesafe.ai/api/system-one.md
 * Images & Box: https://docs.typesafe.ai/images.md
 */

import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

const PROVIDER = "magpie";
const MODEL = "group/decide";
const TIMEOUT_MS = 10_000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

/** Opt-in header required by TypeSafe System One whenever a request carries image assets or a box question. */
export const IMAGES_HEADER = "TypeSafe-Danger-Zone-Images";

export const KINDS = ["choice", "noul", "score", "box"] as const;
export type Kind = (typeof KINDS)[number];

export type ImageFormat = "png" | "jpg" | "jpeg";
export type ImageAsset = { type: "image"; format: ImageFormat; data_base64: string };
export type Assets = Record<string, ImageAsset>;

export type Question =
	| { type: "noul"; instructions: string }
	| { type: "choice"; instructions: string; criteria: Record<string, null> }
	| { type: "score"; instructions: string; criteria: string[] }
	| { type: "box"; instructions: string };

const Probabilities = Type.Record(Type.String(), Type.Number());
const BoxEdges = Type.Object({
	top: Type.Number(),
	bottom: Type.Number(),
	left: Type.Number(),
	right: Type.Number(),
});

export type Box = Static<typeof BoxEdges>;

/** Answer shape per kind, required fields only. noul carries no confidence and no probabilities; box confidence may be null. */
const Answers = {
	noul: Type.Object({ type: Type.Literal("noul"), noul: Type.Number() }),
	choice: Type.Object({ type: Type.Literal("choice"), choice: Type.String(), confidence: Type.Number(), probabilities: Probabilities }),
	score: Type.Object({ type: Type.Literal("score"), score: Type.Number(), confidence: Type.Number(), probabilities: Probabilities }),
	box: Type.Object({
		type: Type.Literal("box"),
		box: BoxEdges,
		confidence: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
	}),
};

export type Answer = Static<(typeof Answers)[Kind]>;

/** The envelope; the answer is checked against the schema of the kind that was asked. */
const Reply = Type.Object({ model: Type.String(), answers: Type.Object({ q: Type.Unknown() }) });

/** `/systemone` endpoint and key of the `magpie` provider: baseUrl from models.json, key from auth.json. */
async function gateway(ctx: ExtensionContext): Promise<{ url: string; key: string }> {
	const base = ctx.modelRegistry.getProvider(PROVIDER)?.baseUrl;
	if (!base) throw new Error(`jev: provider "${PROVIDER}" has no baseUrl in models.json`);
	const key = await ctx.modelRegistry.getApiKeyForProvider(PROVIDER);
	if (!key) throw new Error(`jev: provider "${PROVIDER}" has no key in auth.json`);
	return { url: `${base}/systemone`, key };
}

/** Throws with the first schema error; `at` is where `value` sits in the reply, for the message. */
function check<T extends TSchema>(schema: T, value: unknown, at: string, text: string): asserts value is Static<T> {
	const [error] = Value.Errors(schema, value);
	if (error) throw new Error(`jev: unexpected reply (${at}${error.instancePath} ${error.message}): ${text.slice(0, 300)}`);
}

/** Infers TypeSafe's supported image format (png/jpeg) from file bytes first, then extension. */
function detectImageFormat(bytes: Buffer, filePath: string): ImageFormat {
	if (bytes.length >= PNG_MAGIC.length && bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) return "png";
	if (bytes.length >= JPEG_MAGIC.length && bytes.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)) return "jpeg";
	const ext = extname(filePath).toLowerCase();
	if (ext === ".png") return "png";
	if (ext === ".jpg") return "jpg";
	if (ext === ".jpeg") return "jpeg";
	throw new Error(`jev: unsupported image format for "${filePath}" (TypeSafe System One accepts PNG and JPEG only)`);
}

/** Reads a local PNG or JPEG image into a TypeSafe System One inline base64 asset. */
export async function loadImageAsset(filePath: string): Promise<ImageAsset> {
	const bytes = await readFile(filePath);
	const format = detectImageFormat(bytes, filePath);
	return { type: "image", format, data_base64: bytes.toString("base64") };
}

/** Builds headers and JSON body for `/systemone`, adding the opt-in images header when assets or `box` are used. */
export function buildSystemOneRequest(
	state: unknown,
	q: Question,
	assets?: Assets,
): { headers: Record<string, string>; body: { model: string; state: unknown; assets?: Assets; questions: { q: Question } } } {
	const hasAssets = Boolean(assets && Object.keys(assets).length > 0);
	const usesImages = hasAssets || q.type === "box";
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		"User-Agent": "pi-decide",
		...(usesImages ? { [IMAGES_HEADER]: "true" } : {}),
	};
	const body = hasAssets
		? { model: MODEL, state, assets, questions: { q } }
		: { model: MODEL, state, questions: { q } };
	return { headers, body };
}

/** Parses Jev's reply and checks it answers the kind of question that was asked. */
export function parseReply(text: string, kind: Kind): { model: string; answer: Answer } {
	const body: unknown = JSON.parse(text);
	check(Reply, body, "", text);
	const answer = body.answers.q;
	check(Answers[kind], answer, "/answers/q", text);
	return { model: body.model, answer };
}

/** Asks Jev one question about `state` (with optional image `assets`), within TIMEOUT_MS or until `signal` aborts. */
export async function askJev(
	ctx: ExtensionContext,
	state: unknown,
	q: Question,
	signal: AbortSignal | undefined,
	assets?: Assets,
): Promise<{ model: string; answer: Answer }> {
	const { url, key } = await gateway(ctx);
	const { headers, body } = buildSystemOneRequest(state, q, assets);
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const res = await fetch(url, {
		method: "POST",
		headers: { Authorization: `Bearer ${key}`, ...headers },
		body: JSON.stringify(body),
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`jev: HTTP ${res.status} ${text.slice(0, 300)}`);
	return parseReply(text, q.type);
}
