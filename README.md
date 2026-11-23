# WebSLM Core

The small, open-source browser core behind [WebSLM](https://www.webslm.org/). This repo contains the browser model runner, incremental SHA-256 verification, local document passage selection, and a standalone chat example. It is licensed under Apache-2.0.

The example can download one verified model, **SmolLM2 360M Instruct** (about 390 MB), or open a GGUF file from your computer. It runs inference locally through [wllama](https://github.com/ngxson/wllama). No model weights, account service, analytics, feedback backend, or production website code are included. The full hosted WebSLM app has additional features and is maintained separately.

## Run

Requires Node.js 20 or newer and a recent desktop browser.

```sh
npm ci
npm test
npm run dev
```

Open the local URL printed by Vite. Choose a model and ask a question. To try document grounding, download [sample-note.txt](sample-note.txt), attach it, and ask: **What are the next steps and who owns them?** The selected source passages are displayed below the answer. Small models can make mistakes, so verify important answers against the passage.

`npm run build` creates a static site in `dist/`. You can host it on any static host. The model download comes directly from Hugging Face; local GGUF files stay in the current browser tab. The downloaded catalog model is stored in browser storage. Clear your browser storage to remove it.

## Scope and provenance

`src/engines.js`, `src/sha256.js`, and `src/document-sources.js` are copied from the WebSLM production code at the public release commit. The wrapper UI in this repo is intentionally smaller. It does not provide WebSLM's sign-in, PDF/Word readers, audio, account features, or full model catalog. Its SmolLM2 URL, size, and SHA-256 are the same verified values used by the hosted app.

When the browser runner changes upstream, compare these three files with the production versions and copy reviewed changes. Do not copy credentials, account code, deployment configuration, user data, or unpublished research into this public repo.

## Security

The built-in model's bytes are checked against the pinned SHA-256 before parsing. A user-selected GGUF is checked for its header and size, but is not authenticated by this project; use files from a trusted source. Do not put private information in a GitHub issue. Report a vulnerability privately through the repository's security advisory flow.
