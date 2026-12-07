/**
 * Jev (System One) through the Magpie gateway: one closed question about a state, answered without generating text.
 * The `decide` tool and the `background-watchdog` extension ask it.
 *
 * Uses the `magpie` provider configured in Pi (models.json for the address, auth.json for the key): the
 * address and key come from Pi's model registry. No other network call, no file read or written, no dependency.
 *
 * Jev API: https://docs.typesafe.ai/api/system-one.md
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

const PROVIDER = "magpie";
const MODEL = "group/decide";
const TIMEOUT_MS = 10_000;

export const KINDS = ["choice", "noul", "score"] as const;
export type Kind = (typeof KINDS)[number];

export type Question =
	| { type: "noul"; instructions: string }
	| { type: "choice"; instructions: string; criteria: Record<string, null> }
	| { type: "score"; instructions: string; criteria: string[] };

const Probabilities = Type.Record(Type.String(), Type.Number());

/** Answer shape per kind, required fields only. noul carries no confidence and no probabilities. */
const Answers = {
	noul: Type.Object({ type: Type.Literal("noul"), noul: Type.Number() }),
	choice: Type.Object({ type: Type.Literal("choice"), choice: Type.String(), confidence: Type.Number(), probabilities: Probabilities }),
	score: Type.Object({ type: Type.Literal("score"), score: Type.Number(), confidence: Type.Number(), probabilities: Probabilities }),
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

/** Parses Jev's reply and checks it answers the kind of question that was asked. */
function parseReply(text: string, kind: Kind): { model: string; answer: Answer } {
	const body: unknown = JSON.parse(text);
	check(Reply, body, "", text);
	const answer = body.answers.q;
	check(Answers[kind], answer, "/answers/q", text);
	return { model: body.model, answer };
}

/** Asks Jev one question about `state`, within TIMEOUT_MS or until `signal` aborts. */
export async function askJev(
	ctx: ExtensionContext,
	state: unknown,
	q: Question,
	signal: AbortSignal | undefined,
): Promise<{ model: string; answer: Answer }> {
	const { url, key } = await gateway(ctx);
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const res = await fetch(url, {
		method: "POST",
		headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "pi-decide" },
		body: JSON.stringify({ model: MODEL, state, questions: { q } }),
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	const text = await res.text();
	if (!res.ok) throw new Error(`jev: HTTP ${res.status} ${text.slice(0, 300)}`);
	return parseReply(text, q.type);
}
