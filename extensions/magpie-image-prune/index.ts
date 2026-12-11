/**
 * magpie-image-prune — wraps the `magpie` provider's `openai-completions` stream to prune old base64 images in
 * cache-safe batches before they leave the client.
 *
 * Works in both Pi CLI (auto-discovered from `~/.pi/agent/extensions`) and Pots (`pi-durable-bot`, when listed in
 * `~/.pots/settings.json` `extensions`), composing cleanly on top of `~/.pi/agent/models.json` without duplicating
 * models, baseUrl, or auth configuration.
 */

import { openAICompletionsApi } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { pruneHistoricalImages } from "./prune.ts";

const upstream = openAICompletionsApi();

export default function registerMagpieImagePrune(pi: ExtensionAPI): void {
	pi.registerProvider("magpie", {
		api: "openai-completions",
		streamSimple(model, context, options) {
			if (model.api !== "openai-completions") {
				throw new Error(`magpie-image-prune expected api "openai-completions", got "${model.api}"`);
			}
			return upstream.streamSimple(model, pruneHistoricalImages(context), options);
		},
	});
}
