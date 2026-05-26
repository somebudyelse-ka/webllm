#!/usr/bin/env node
/**
 * make_chunks.mjs
 * Downloads mlc-ai/SmolLM2-135M-Instruct-q0f16-MLC from HuggingFace,
 * base64-encodes each file, splits into ≤15 MB JS chunks, and writes
 * chunk_NNN.js + chunk_manifest.js to ./chunks/ (or --out <dir>).
 *
 * Node 18+ required (built-in fetch, no npm deps).
 * Usage:  node make_chunks.mjs [--out <dir>]
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// ── Config ────────────────────────────────────────────────────────────────────

const HF_BASE =
  "https://huggingface.co/mlc-ai/SmolLM2-135M-Instruct-q0f16-MLC/resolve/main/";

const MODEL_FILES = [
  "mlc-chat-config.json",
  "ndarray-cache.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "vocab.json",
  "merges.txt",
  "params_shard_0.bin",
  "params_shard_1.bin",
  "params_shard_2.bin",
  "params_shard_3.bin",
  "params_shard_4.bin",
  "params_shard_5.bin",
  "params_shard_6.bin",
  "params_shard_7.bin",
];

// 15 MB of base64 *text* per output JS file
const MAX_CHUNK_B64_BYTES = 15 * 1024 * 1024;

// ── CLI args ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
let outDir = "./chunks";
let cacheDir = "./model_cache";

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out" && args[i + 1]) outDir = args[++i];
  if (args[i] === "--cache" && args[i + 1]) cacheDir = args[++i];
}

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });

// ── Helpers ───────────────────────────────────────────────────────────────────

function pad(n, width) {
  return String(n).padStart(width, "0");
}

async function downloadFile(filename) {
  const cachePath = path.join(cacheDir, filename.replace(/\//g, "__"));
  if (fs.existsSync(cachePath)) {
    console.log(`  [cache] ${filename}`);
    return fs.readFileSync(cachePath);
  }

  const url = HF_BASE + filename;
  console.log(`  [fetch] ${url}`);

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cachePath, buf);
  console.log(`  [saved] ${filename} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
  return buf;
}

// ── Main ──────────────────────────────────────────────────────────────────────

(async () => {
  // manifest: filename → list of chunk keys
  const manifest = {};

  // global chunk counter
  let chunkIndex = 0;

  for (const filename of MODEL_FILES) {
    console.log(`\nProcessing: ${filename}`);

    const buf = await downloadFile(filename);
    const b64 = buf.toString("base64");

    const chunkKeys = [];
    let offset = 0;

    while (offset < b64.length) {
      const slice = b64.slice(offset, offset + MAX_CHUNK_B64_BYTES);
      offset += MAX_CHUNK_B64_BYTES;

      const key = `chunk_${pad(chunkIndex, 3)}`;
      const outPath = path.join(outDir, `${key}.js`);

      const js =
        `self.__mlcChunks=self.__mlcChunks||{};\n` +
        `self.__mlcChunks[${JSON.stringify(key)}]=${JSON.stringify(slice)};\n`;

      fs.writeFileSync(outPath, js, "utf8");
      console.log(
        `  wrote ${key}.js  (${(slice.length / 1024 / 1024).toFixed(2)} MB b64, file ${filename})`
      );

      chunkKeys.push(key);
      chunkIndex++;
    }

    manifest[filename] = chunkKeys;
  }

  // Write manifest
  const manifestPath = path.join(outDir, "chunk_manifest.js");
  const manifestJs = `self.__mlcManifest=${JSON.stringify(manifest, null, 2)};\n`;
  fs.writeFileSync(manifestPath, manifestJs, "utf8");
  console.log(`\nWrote chunk_manifest.js  (${chunkIndex} total chunks)`);

  console.log("\nDone! Commit the", outDir, "directory to GitHub, tag it,");
  console.log("then set the jsDelivr URL in webllm.html:");
  console.log("  https://cdn.jsdelivr.net/gh/USER/REPO@TAG/chunks");
})();
