import { defineConfig } from 'tsdown'

export default defineConfig({
	entry: { send: 'src/send.ts' },
	format: ['esm'],
	platform: 'node',
	target: 'node24',
	dts: false,
	clean: true,
	sourcemap: false,
	outDir: 'dist',
})
