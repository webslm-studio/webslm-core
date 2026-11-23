// Copyright 2026 The WebSLM Authors
// SPDX-License-Identifier: Apache-2.0
//
// Two engines with one interface:
//   BrowserEngine - llama.cpp compiled to WebAssembly/WebGPU via wllama (MIT)
//
// engine.chat({ messages, temperature, max_tokens, think, sampling, signal, onDelta, onReading, tools, onToolCall })
//   -> { text, reasoning, chunks, ms, firstMs, finish, usage, timings, toolCalls }

import { Wllama, CacheManager } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { sameDigest, sha256OfBlob } from './sha256.js';

const MAX_TOOL_ROUNDS = 3;

// Model URLs whose bytes have been hashed and matched, so a reload doesn't hash them again:
// { [url]: '<sha256>:<bytes>' }. Only a same-origin script can write this or touch the stored
// file, and a same-origin script already runs in the page, so this is about not re-reading a
// gigabyte on every start, not about trusting the network.
const VERIFIED_KEY = 'webslm:verified';
const readVerified = () => {
  try { return JSON.parse(localStorage.getItem(VERIFIED_KEY) || '{}'); } catch { return {}; }
};
const markVerified = (url, digest, bytes) => {
  try {
    const all = readVerified();
    all[url] = `${digest}:${bytes}`;
    localStorage.setItem(VERIFIED_KEY, JSON.stringify(all));
  } catch { /* storage blocked: hash it again next time */ }
};
const forgetVerified = (url) => {
  try {
    const all = readVerified();
    delete all[url];
    localStorage.setItem(VERIFIED_KEY, JSON.stringify(all));
  } catch { /* nothing to forget */ }
};

// Fetches the model if it isn't already here, checks the bytes against the SHA-256 published for
// the file, and returns them only if it matches.
//
// This is the step between the network and a GGUF parser. wllama does read Hugging Face's own
// hash, but only as a storage key, and it reads it from the same place as the file, so it can't
// say anything about a file that arrived wrong. The hash checked here was recorded at build time
// (src/models.js, src/catalog.js) and ships with the app, so a file that isn't the one the
// catalog describes is deleted instead of parsed.
//
// One file per model: scripts/build-catalog.mjs skips split GGUFs (`-00001-of-00003`), so there
// is a single blob to hash. A split model would need each part hashed and passed together.
export async function verifiedModelBlob(cache, model, { onProgress, onVerify, signal } = {}) {
  const expected = model.sha256 || model.catalog?.sha256;
  const name = model.name || model.url;
  if (!sameDigest(expected, expected)) {
    throw new Error(`No usable SHA-256 for ${name}, so a download can't be checked. Not loading it.`);
  }
  await cache.download(model.url, {
    progressCallback: ({ loaded, total }) => onProgress?.(total ? loaded / total : 0),
    ...(signal ? { signal } : {}),
  });
  const blob = await cache.open(model.url);
  if (!blob) throw new Error(`${name} is not in browser storage after downloading it.`);

  // A file that isn't what the catalog describes is not parsed, and doesn't stay on disk to be
  // picked up as "already downloaded" next time.
  const reject = async (message) => {
    forgetVerified(model.url);
    await cache.delete(model.url).catch(() => {});
    throw new Error(message);
  };
  // The hash covers this too, but the size is free and tells an interrupted download apart from
  // a wrong one, which is the difference between "try again" and "something is off".
  const expectedBytes = model.bytes || model.catalog?.bytes || 0;
  if (expectedBytes && blob.size !== expectedBytes) {
    await reject(`${name} is ${blob.size} bytes but should be ${expectedBytes}: the download is incomplete or came from somewhere else. It has been removed; try again.`);
  }
  if (readVerified()[model.url] === `${expected}:${blob.size}`) return blob;

  const actual = await sha256OfBlob(blob, onVerify);
  if (!sameDigest(actual, expected)) {
    await reject(`${name} failed its integrity check and has been removed. Expected SHA-256 ${expected}, got ${actual}.`);
  }
  markVerified(model.url, expected, blob.size);
  return blob;
}

export class BrowserEngine {
  constructor() {
    this.kind = 'browser';
    this.wllama = null;
    this.model = null;
    this.cache = new CacheManager(); // model files, stored in the browser (OPFS)
  }

  get webgpu() {
    return typeof navigator !== 'undefined' && 'gpu' in navigator;
  }

  get multithread() {
    return typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  }

  // extra: further llama.cpp load options (e.g. n_gpu_layers: 0 to run on the CPU only).
  // onVerify(fraction): progress while the downloaded file is checked, before it is parsed.
  async load(model, { onProgress, onVerify, signal, n_ctx = 4096, ...extra } = {}) {
    // Never more than the model was trained on (TinyLlama: 2048).
    n_ctx = Math.min(n_ctx, model.catalog?.context || n_ctx);
    this.model = null; // until the new model has loaded (the old one is unloaded first)
    if (this.wllama) await this.wllama.exit().catch(() => {});
    this.wllama = null;
    // Download and check before anything is built to parse it: loadModel() is handed bytes, never
    // a URL, so a file that fails the check never reaches a GGUF parser at all.
    const blob = await verifiedModelBlob(this.cache, model, { onProgress, onVerify, signal });
    await this.startBlob(model, blob, n_ctx, extra);
  }

  // User-selected files never go through the network or the catalog cache.
  async loadLocal(file, { n_ctx = 4096, ...extra } = {}) {
    if (!(file instanceof Blob) || file.size < 8 || file.size > 2_000_000_000) throw new Error('Choose a GGUF file under 2 GB.');
    const magic = new TextDecoder().decode(await file.slice(0, 4).arrayBuffer());
    if (magic !== 'GGUF') throw new Error('This file does not have a GGUF header.');
    const model = { id: 'local-gguf', name: file.name || 'Local GGUF', sizeMB: file.size / 1e6, local: true };
    await this.startBlob(model, file, n_ctx, extra);
  }

  async startBlob(model, blob, n_ctx, extra) {
    this.model = null;
    if (this.wllama) await this.wllama.exit().catch(() => {});
    this.wllama = null;
    this.wllama = new Wllama({ default: wasmUrl }, { allowOffline: true, logger: quietLogger, cacheManager: this.cache });
    await this.wllama.loadModel([blob], {
      n_ctx,
      // Threads: wllama's default (half the logical cores). All of them read a long prompt ~25% faster
      // on the CPU but wrote 2-15x slower (LFM2.5 1.2B, Llama 3.2 1B on a 12-thread laptop).
      // Read the prompt in chunks of 256 tokens, so 'Reading…' moves smoothly (no slower than 512 here).
      n_ubatch: 256,
      reasoning_format: 'deepseek', // put <think> text in reasoning_content
      // When thinking is on, cap it so there's always room left for the actual answer.
      reasoning_budget_tokens: 512,
      ...extra,
    });
    this.model = model;
  }

  get ready() {
    return !!this.wllama?.isModelLoaded();
  }

  // think: let reasoning models (Qwen3, Qwen3.5, SmolLM3...) think before answering. Off by default:
  // small models are much faster without it, and the thinking can use up the whole answer length.
  // sampling: optional llama.cpp sampling settings (top_p, top_k, min_p, penalty_repeat, seed).
  // onReading({ done, total }): progress while the model reads the prompt, before the first word.
  // tools: OpenAI-style tool definitions. When the model calls one, onToolCall(name, args) runs it and
  // returns the result as a string; the model then continues with the result (up to MAX_TOOL_ROUNDS).
  async chat({ messages, temperature = 0.3, max_tokens = 1024, think = false, sampling = {}, signal, onDelta, onReading, tools, onToolCall }) {
    if (!this.ready) throw new Error('No model loaded');
    const t0 = performance.now();
    const toolCalls = [];
    const seen = new Set(); // name+arguments already run
    let reasoningSoFar = '';
    let stopTools = false;
    for (let round = 0; ; round++) {
      let offerTools = tools?.length && onToolCall && round < MAX_TOOL_ROUNDS && !stopTools;
      const request = () => this.wllama.createChatCompletion({
        ...sampling, messages, temperature, max_tokens, stream: true, abortSignal: signal,
        chat_template_kwargs: { enable_thinking: think },
        return_progress: !!onReading,
        ...(offerTools ? { tools } : {}),
      });
      let stream;
      try {
        stream = await request();
      } catch (e) {
        // A chat template that can't take tools: answer without them.
        if (!offerTools || signal?.aborted) throw e;
        offerTools = false; stopTools = true;
        stream = await request();
      }
      const delta = reasoningSoFar ? (d) => onDelta?.({ ...d, reasoning: `${reasoningSoFar}\n\n${d.reasoning}`.trim() }) : onDelta;
      const r = await collect(stream, delta, onReading, t0);
      r.reasoning = `${reasoningSoFar}\n\n${r.reasoning}`.trim();
      if (!offerTools || !r.calls.length || r.finish === 'stopped') {
        delete r.calls;
        // A model that ran out of tool rounds sometimes writes the call as text: drop it.
        r.text = r.text.replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/g, '').trim();
        return { ...r, toolCalls };
      }
      // Asking for the same thing again: answer with what it has.
      const fresh = r.calls.filter((c) => !seen.has(c.name + c.arguments));
      if (!fresh.length) { stopTools = true; continue; }
      r.calls = fresh;
      fresh.forEach((c) => seen.add(c.name + c.arguments));
      // Run the requested tools here, then let the model continue with their results.
      const calls = r.calls.map((c, i) => ({ id: c.id || `call_${round}_${i}`, type: 'function', function: { name: c.name, arguments: c.arguments || '{}' } }));
      const results = calls.map((c) => {
        const result = String(onToolCall(c.function.name, c.function.arguments));
        toolCalls.push({ name: c.function.name, arguments: c.function.arguments, result });
        return { role: 'tool', tool_call_id: c.id, content: result };
      });
      messages = [...messages, { role: 'assistant', content: r.text || '', tool_calls: calls }, ...results];
      reasoningSoFar = r.reasoning;
    }
  }

  async unload() {
    await this.wllama?.exit();
    this.wllama = null;
    this.model = null;
  }

  // Bytes stored for each fully downloaded model URL: { [url]: bytes }.
  // Partial downloads (tab closed mid-way) are not counted as downloaded.
  async stored(urls) {
    const out = {};
    try {
      const entries = await this.cache.list();
      for (const url of urls) {
        const name = await this.cache.getNameFromURL(url);
        const e = entries.find((x) => x.name === name);
        if (e && e.size > 0 && e.size >= (e.metadata?.originalSize || 0)) out[url] = e.size;
      }
    } catch { /* storage unavailable (private mode) */ }
    return out;
  }

  // Delete one model from browser storage, unloading it first if it is running.
  async remove(url) {
    if (this.model?.url === url) await this.unload();
    forgetVerified(url);
    await this.cache.delete(url);
  }

  // Delete every downloaded model.
  async removeAll() {
    await this.unload();
    try { localStorage.removeItem(VERIFIED_KEY); } catch { /* storage blocked */ }
    await this.cache.clear();
  }
}

async function collect(stream, onDelta, onReading, t0) {
  let text = '', reasoning = '', chunks = 0, firstMs = null, finish = null, usage = null, timings = null;
  const calls = []; // tool calls, streamed in pieces: { id, name, arguments }
  try {
    for await (const chunk of stream) {
      // llama.cpp reports token counts and speeds on the final chunks.
      if (chunk?.usage) usage = chunk.usage;
      if (chunk?.timings) timings = chunk.timings;
      if (chunk?.choices?.[0]?.finish_reason) finish = chunk.choices[0].finish_reason;
      // Text already in the cache (earlier turns) doesn't need reading again.
      const pp = chunk?.prompt_progress;
      if (pp && firstMs == null) onReading?.({ done: pp.processed - pp.cache, total: pp.total - pp.cache });
      const d = chunk?.choices?.[0]?.delta || {};
      for (const tc of d.tool_calls || []) {
        const c = (calls[tc.index ?? calls.length] ||= { id: '', name: '', arguments: '' });
        if (tc.id) c.id = tc.id;
        if (tc.function?.name) c.name += tc.function.name;
        if (tc.function?.arguments) c.arguments += tc.function.arguments;
      }
      const c = d.content || '';
      const rc = d.reasoning_content || '';
      if (!c && !rc) continue;
      if (firstMs == null) firstMs = performance.now() - t0;
      text += c;
      reasoning += rc;
      chunks++;
      onDelta?.(splitThink(text, reasoning));
    }
  } catch (e) {
    if (e?.name !== 'AbortError') throw e;
    finish = 'stopped';
  }
  return { ...splitThink(text, reasoning), chunks, ms: performance.now() - t0, firstMs, finish, usage, timings, calls: calls.filter((c) => c.name) };
}

// Some models (Phi-4-mini-reasoning) write <think>...</think> into the answer itself: move it to reasoning.
export function splitThink(text, reasoning = '') {
  const m = text.match(/^\s*<think>([\s\S]*?)(?:<\/think>|$)/);
  if (!m) return { text, reasoning };
  return { text: text.slice(m[0].length).trimStart(), reasoning: (reasoning + m[1]).trim() };
}

// Percent of the prompt read so far, shown only when there is a lot to read (a long message or file).
export function readingPct({ done, total }) {
  if (!(total >= 200)) return null;
  return Math.max(0, Math.min(99, Math.floor((done / total) * 100)));
}

const quietLogger = {
  debug: () => {},
  log: () => {},
  warn: (...a) => console.warn('[wllama]', ...a),
  error: (...a) => console.error('[wllama]', ...a),
};
