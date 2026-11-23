# WebSLM Core

**A small, open-source reference for running a language model in the browser.** WebSLM Core contains the model runner, model-file integrity check, local text passage selection, and a standalone chat example used to demonstrate the approach behind [WebSLM](https://www.webslm.org/).

## What we are building toward

WebSLM aims to make useful small language models (SLMs) easy to run on a person's own computer. A model should be simple to choose, its download and licence should be clear, and everyday prompts and documents should be processed locally. “Small” describes a model that can reasonably run on the user's available hardware; there is no single parameter cutoff that fits every device.

This repository publishes the **minimum working browser path** so developers can inspect, run, and adapt it. It is a reference implementation, not the complete hosted product or a fine-tuning system. The broader WebSLM work includes model discovery, a fuller application, and other modalities; those are separate from what this repository currently delivers.

## What this core contributes

WebSLM Core does not introduce a new language-model architecture or claim faster inference than other local runtimes. Its contribution is a small, inspectable workflow that joins three pieces:

1. **Check the model before loading it.** On first successful load, the built-in GGUF is downloaded into browser storage, hashed incrementally, and passed to wllama only when its SHA-256 matches the value pinned in this project. A mismatched blob is removed; later loads can reuse verification metadata for the same cached file.
2. **Choose document context locally.** The text selector divides a document into overlapping passages, scores them against terms in the question, and fits selected passages within a character budget. The user can see the exact passages supplied to the model. This is a simple lexical method, not semantic search; it can miss relevant paraphrases.
3. **Keep inference in the browser.** wllama and llama.cpp do the model work on the user's device. The example does not send prompts to a chat server or require an installed local API service.

[Ollama](https://docs.ollama.com/api) is a separate project that installs a local model service and exposes an API. This repository does not wrap, fork, or optimize Ollama. It makes a different deployment choice: a static web app with direct browser inference. We have not benchmarked the two, so there is no performance comparison here.

## What works today

| Capability | In this repository |
| --- | --- |
| Browser inference | [wllama](https://github.com/ngxson/wllama) runs a GGUF model through llama.cpp compiled to WebAssembly, with WebGPU where supported. |
| Verified model download | The example offers [SmolLM2 360M Instruct Q8_0](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF), approximately 390 MB. Its SHA-256 is pinned in the app and checked before the model is parsed. |
| Your own model | Open a local, single-file GGUF under 2 GB. The app checks its size and GGUF header; compatibility and provenance depend on the file you choose. |
| Document questions | Attach a text file under 1 MB. Relevant passages are selected in the browser, included in the prompt, and shown below the answer. |
| Simple chat | Ask questions and see a streamed answer. Conversation state lasts for the current page session. |

No account, analytics, chat API, model weights, or hosted WebSLM backend is included. The example does not read PDF or Word files, process audio or video, train models, or provide the hosted app's full model catalog and chat history.

## Architecture

```mermaid
flowchart LR
    HF[Hugging Face<br/>SmolLM2 GGUF] -->|first download| Cache
    Local[User-selected<br/>GGUF file] -->|file bytes| CheckLocal
    Doc[User-selected<br/>text file] -->|read in browser| Select

    subgraph Browser[User's browser]
        UI[Standalone UI<br/>src/main.js]
        Cache[Model cache<br/>OPFS]
        Hash[SHA-256 check<br/>src/sha256.js]
        CheckLocal[GGUF header and<br/>size check]
        Select[Passage selection<br/>src/document-sources.js]
        Engine[BrowserEngine<br/>src/engines.js]
        Runtime[wllama / llama.cpp<br/>WebAssembly, optional WebGPU]
        UI -->|question| Select
        Select -->|selected passages| UI
        Cache --> Hash --> Engine
        CheckLocal --> Engine
        UI -->|messages and passages| Engine --> Runtime
        Runtime -->|streamed answer| UI
    end
```

The built-in model is fetched directly from Hugging Face and stored in browser storage. The pinned digest is checked before those bytes reach the GGUF parser. A local GGUF file is read from the file picker and is not uploaded or added to the catalog cache. Attached text and prompts stay in the browser; the app has no endpoint to receive them. A static host still serves the page and receives ordinary page requests, and Hugging Face receives the model download request.

The SHA-256 check establishes that the built-in download matches the file pinned by this project. It does **not** establish that a user-selected GGUF is trustworthy. Read the model card and licence, and obtain local files from a source you trust. Passage selection helps fit a document into the model's context; it does not guarantee that the generated answer is correct or fully supported by those passages.

## Run the example

You need Node.js 20 or newer, a recent desktop browser, and enough memory and storage for the model you choose. WebGPU can improve performance where available; the browser runner can also use the processor.

```sh
npm ci
npm test
npm run dev
```

Open the local URL printed by Vite. Download the built-in model, or select a GGUF file on your computer. The first built-in download is about 390 MB. To try document questions, attach [sample-note.txt](sample-note.txt) and ask **“Who will update the website, and by when?”** Open **Passages sent to the model** to compare the answer with the text it received.

For a production build, run `npm run build`. Vite writes static files to `dist/`; `npm run preview` serves that build locally. Static hosting is possible, but this example does not install an offline service worker. A cached model alone does not guarantee that the page can be reopened without a connection.

## Repository map

| Path | Purpose |
| --- | --- |
| `src/main.js` | Demo UI, model choices, text-file handling, and chat flow. |
| `src/engines.js` | Browser model loading, cache management, and streamed generation. |
| `src/sha256.js` | Incremental model-file hashing. |
| `src/document-sources.js` | Local passage selection and source labels. |
| `test/` | Tests for passage selection. |
| `sample-note.txt` | Fictional document for trying the demo. |

The three core modules were copied from the WebSLM application for this public release. They are maintained here as a small, reviewable subset; changes are not automatically synchronized with the hosted app. Please keep account code, credentials, deployment configuration, user data, and model weights out of contributions to this repository.

## Contributing and security

Issues and pull requests are welcome for the browser runner, integrity check, document selection, demo, tests, and documentation. For a bug report, include your browser, device, model file or model card, and steps to reproduce. Use fictional or redacted prompts and documents. For a security concern, contact the maintainers through the [WebSLM feedback form](https://www.webslm.org/feedback/) rather than posting exploit details in a public issue.

WebSLM Core is licensed under [Apache-2.0](LICENSE). Its dependency and model have their own licences; see [NOTICE](NOTICE) and the [SmolLM2 model card](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF) before redistribution or use.
