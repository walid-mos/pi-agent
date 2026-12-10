import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildSystemOneRequest, IMAGES_HEADER, loadImageAsset, parseReply } from "./jev.ts";

const ONE_PIXEL_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAHElEQVR4nGP4TyJgoKcGBgbsaFQDfTUQB4aDBgDAen2fpitsVAAAAABJRU5ErkJggg==",
	"base64",
);
const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

test("detects JPEG magic bytes and rejects unsupported image formats", async () => {
	const dir = mkdtempSync(join(tmpdir(), "jev-fmt-"));
	try {
		const jpgPath = join(dir, "photo.jpg");
		writeFileSync(jpgPath, FAKE_JPEG);
		const asset = await loadImageAsset(jpgPath);
		assert.deepEqual(asset, { type: "image", format: "jpeg", data_base64: FAKE_JPEG.toString("base64") });

		const webpPath = join(dir, "photo.webp");
		writeFileSync(webpPath, Buffer.from("RIFFxxxxWEBP"));
		await assert.rejects(() => loadImageAsset(webpPath), /unsupported image format/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("sends TypeSafe-Danger-Zone-Images header and assets map when images are provided", async () => {
	const dir = mkdtempSync(join(tmpdir(), "jev-test-"));
	try {
		const imgPath = join(dir, "sample.png");
		writeFileSync(imgPath, ONE_PIXEL_PNG);
		const asset = await loadImageAsset(imgPath);
		assert.deepEqual(asset, {
			type: "image",
			format: "png",
			data_base64: ONE_PIXEL_PNG.toString("base64"),
		});

		const req = buildSystemOneRequest(
			{ screenshot: "img-1" },
			{ type: "noul", instructions: "Is `screenshot` red?" },
			{ "img-1": asset },
		);
		assert.equal(req.headers[IMAGES_HEADER], "true");
		assert.deepEqual(req.body.assets, { "img-1": asset });
		assert.deepEqual(req.body.state, { screenshot: "img-1" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("omits images header and assets for text-only questions", () => {
	const req = buildSystemOneRequest("hello", { type: "noul", instructions: "Is this a greeting?" });
	assert.equal(req.headers[IMAGES_HEADER], undefined);
	assert.equal("assets" in req.body, false);
});

test("sends images header for box questions and parses box answers with numeric or null confidence", () => {
	const req = buildSystemOneRequest("img-1", { type: "box", instructions: "Locate the red square." });
	assert.equal(req.headers[IMAGES_HEADER], "true");

	const withConfidence = parseReply(
		JSON.stringify({
			model: "jev-1.14.0",
			answers: { q: { type: "box", box: { top: 0.2, bottom: 0.66, left: 0.19, right: 0.68 }, confidence: 0.92 } },
		}),
		"box",
	);
	assert.deepEqual(withConfidence.answer, {
		type: "box",
		box: { top: 0.2, bottom: 0.66, left: 0.19, right: 0.68 },
		confidence: 0.92,
	});

	const withNullConfidence = parseReply(
		JSON.stringify({
			model: "jev-preview",
			answers: { q: { type: "box", box: { top: 0.1, bottom: 0.5, left: 0.1, right: 0.5 }, confidence: null } },
		}),
		"box",
	);
	assert.deepEqual(withNullConfidence.answer, {
		type: "box",
		box: { top: 0.1, bottom: 0.5, left: 0.1, right: 0.5 },
		confidence: null,
	});
});
