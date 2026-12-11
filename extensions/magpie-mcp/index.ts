import type { ExtensionAPI, McpExposure } from "@earendil-works/pi-coding-agent";

const PROVIDER = "magpie";
const HUB_PATH = "/mcp/magpie/hub";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		const baseUrl = ctx.modelRegistry.getProvider(PROVIDER)?.baseUrl;
		if (!baseUrl) return;

		const descriptions = ["Karakeep bookmarks, lists, and tags (tools karakeep__*)."];
		const toolExposure: Record<string, McpExposure> = { "karakeep__*": "deferred" };
		// Package extensions can add tool exposure and instructions synchronously before the hub connects.
		pi.events.emit("magpie-mcp:configure", (description: string, exposure: Record<string, McpExposure>) => {
			descriptions.push(description);
			Object.assign(toolExposure, exposure);
		});

		pi.registerMcpServer(PROVIDER, {
			url: new URL(HUB_PATH, baseUrl).href,
			auth: { provider: PROVIDER },
			description: descriptions.join(" "),
			exposure: "hidden",
			toolExposure,
		});
	});
}
