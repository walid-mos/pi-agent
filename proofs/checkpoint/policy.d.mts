declare const policy: {
	accept(current: boolean, overflow: boolean, knownSize: boolean, after: number, limit: number): boolean;
};

export default policy;
