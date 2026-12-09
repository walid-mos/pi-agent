export type PruneAction = { $: "Skip" } | { $: "Prune" } | { $: "Compact" };

declare const policy: {
	accept(current: boolean, overflow: boolean, knownSize: boolean, after: number, limit: number): boolean;
	decide_prune(due: boolean, halted: boolean, pruneCount: number, thrashing: boolean, maxPrunes: number): PruneAction;
};

export default policy;
