# WebSLM Core

**A small, open-source reference for running a language model in the browser.** WebSLM Core contains the model runner, model-file integrity check, local text passage selection, and a standalone chat example used to demonstrate the approach behind [WebSLM](https://www.webslm.org/).

## Our goal

We want people to be able to **find an AI model that fits their device and task, run it locally, and understand what it is using to answer**. A small language model (SLM) is useful here when it can run well on the hardware a person already owns; there is no single parameter cutoff that fits every device.

The broader WebSLM direction is to make local AI practical for everyday work:

1. **Make model choice understandable.** Show a model's source, licence, download size, and expected device requirements before someone commits time or storage to it.
2. **Keep personal work under the user's control.** Run inference and process prompts and documents on the device wherever the model and task allow it.
3. **Make answers easier to check.** Show the document passages supplied to a model, and be clear about the limits of small models and retrieved context.
4. **Meet users on their hardware.** Start with an accessible browser experience and develop other local options where the browser is too constrained. Device-aware model selection and better context budgeting are directions we want to explore and measure.
5. **Grow carefully across modalities.** Extend the platform to audio, video, and other model types when each path can be made reliable and clear to users.

This repository is the small, open foundation for that work. It demonstrates browser inference, model integrity checks, and local text passage selection. The table below describes what is implemented today; the goals above describe where we want WebSLM to go.

## What works today

| Capability | In this repository |
| --- | --- |
| Browser inference | [wllama 4.1.0](https://github.com/ngxson/wllama/releases/tag/4.1.0) runs a GGUF model through llama.cpp compiled to WebAssembly, with WebGPU where supported. |
| Verified model download | The example offers [SmolLM2 360M Instruct Q8_0](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF), approximately 390 MB. Its SHA-256 is pinned in the app and checked before the model is parsed. |
| Your own model | Open a local, single-file GGUF under 2 GB. The app checks its size and GGUF header; compatibility and provenance depend on the file you choose. |
| Document questions | Attach a text file under 1 MB. Relevant passages are selected in the browser, included in the prompt, and shown below the answer. |
| Simple chat | Ask questions and see a streamed answer. Conversation state lasts for the current page session. |

No account, analytics, chat API, model weights, or hosted WebSLM backend is included. The example does not read PDF or Word files, process audio or video, train models, or provide the hosted app's full model catalog and chat history.

## Architecture

There are two independent steps: **load a model**, then **ask it a question**. Both paths end in the same browser runtime.

### 1. Load a model

```mermaid
flowchart LR
    HF["Hugging Face<br/>built-in GGUF"] -->|download| Cache
    File["GGUF file<br/>on your device"] -->|choose file| CheckFile

    subgraph Browser["Inside your browser"]
        Cache["Model storage<br/>OPFS"] --> Hash["Check pinned<br/>SHA-256"]
        CheckFile["Check size and<br/>GGUF header"]
        Hash --> Runner["BrowserEngine + wllama<br/>llama.cpp in WebAssembly / WebGPU"]
        CheckFile --> Runner
    end
```

The two arrows into the runner are **alternative ways to load a model**. The built-in model is fetched directly from Hugging Face and stored in browser storage. Its pinned digest is checked before parsing; later loads can reuse verification metadata for the same cached file. A user-selected GGUF is read from the file picker and is not uploaded or added to the model cache. Its header and size are checked, but its origin is not verified.

### 2. Ask a question

```mermaid
flowchart LR
    Question["Question you type"] --> Prompt
    File["Optional text file<br/>on your device"] --> Select

    subgraph Browser["Inside your browser"]
        Select["Read text and<br/>select passages"] --> Prompt["Build prompt"]
        Select --> Passages["Show passages<br/>sent to the model"]
        Prompt --> Model["Loaded browser model"] --> Answer["Stream answer<br/>to the page"]
    end
```

The document path is optional. Passage selection uses overlapping text windows and keyword matching to fit relevant text into the prompt. It can miss a relevant paraphrase, and the model's answer can still be wrong. Compare important answers with the displayed passages.

The static host serves the app files. Selecting the built-in model can contact Hugging Face for file metadata even when the weights are cached. Opening your own GGUF skips that request. Prompts, documents and answers stay in the browser. Obtain local files from a source you trust and check the model’s licence.

## Run the example

You need Node.js 20 or newer, a recent desktop browser, and enough memory and storage for the model you choose. WebGPU can improve performance where available; the browser runner can also use the processor.

```sh
npm ci
npm test
npm run dev
```

Open the local URL printed by Vite. Download the built-in model, or select a GGUF file on your computer. The first built-in download is about 390 MB. To try document questions, attach [sample-note.txt](sample-note.txt) and ask **“Who will update the website, and by when?”** Open **Passages sent to the model** to compare the answer with the text it received.

For a production build, run `npm run build`. Vite writes static files to `dist/`; `npm run preview` serves that build locally. Static hosting is possible, but this example does not install an offline service worker. A cached model alone does not guarantee that the page can be reopened without a connection.

## Embed the browser API

Use a Vite project with the `src/` modules and the dependency versions pinned here. Import the module from a browser entry point. Connect loading to a user action so visitors can see the model size and licence before a download.

```js
import { createWebSLM } from './src/api.js';

const session = createWebSLM();
loadButton.onclick = async () => {
  await session.load({ onProgress: fraction => progress.value = fraction });
};
stopButton.onclick = () => session.stop();
askButton.onclick = async () => {
  if (!session.ready) return;
  try {
    const result = await session.ask(question.value, {
      document: attachment.files[0],
      onDelta: ({ text }) => { output.textContent = text; },
    });
    output.textContent = result.text;
  } catch (error) {
    output.textContent = error.name === 'AbortError' ? 'Stopped' : error.message;
  }
};
```

Use `open(file)` for a local GGUF. `clear()` resets the conversation. `unload()` releases the model. `cachedBytes()` reports saved built-in weights and `removeDownload()` deletes them. A session accepts one task at a time. Stop cancels generation or an active transfer. Engine initialization may need to finish first.

## Browser compatibility and local checks

| Environment | Evidence |
| --- | --- |
| Chromium 148 headless, Windows | Tested the production build with the official SmolLM2 file served locally. Download verification, cache reuse, a document question, cancellation, reset, local opening and removal worked. |
| Chrome and Edge desktop | Test on the target device. Hardware acceleration and available storage vary. |
| Firefox and Safari | Unverified for this build. Check browser storage, model loading and generation before relying on it. |
| Mobile browsers | Unverified. Memory limits may interrupt a load. |

Select **Run four checks** with a loaded model or call `session.benchmark()`. Each check uses a fresh prompt, temperature zero and a 20-token output limit. The score requires an exact short answer. Compare the individual responses alongside elapsed time and generation speed. Model quality, device conditions and browser support all affect results.

A local Chromium 148 run of SmolLM2 360M Q8_0 with wllama 4.1.0 passed 1 of 4 checks. It returned the correct name in the reading check. Arithmetic produced the right calculation with extra text, which failed the single-digit requirement. Instruction and reasoning checks also missed their targets. The per-check generation rates were 14.1, 12.8, 12.8 and 13.8 tokens per second in test order. This is a single CPU run on a Windows host. Other devices may differ.

## Repository map

| Path | Purpose |
| --- | --- |
| `src/api.js` | Session API, verified download, controls and local benchmark. |\n| `src/main.js` | Demo UI, model choices, text-file handling, and chat flow. |
| `src/engines.js` | Browser model loading, cache management, and streamed generation. |
| `src/sha256.js` | Incremental model-file hashing. |
| `src/document-sources.js` | Local passage selection and source labels. |
| `test/` | Tests for passage selection, runtime packaging and software notices. |
| `sample-note.txt` | Fictional document for trying the demo. |

The three original core modules were copied from the WebSLM application for this public release. They are maintained here as a small, reviewable subset; changes are not automatically synchronized with the hosted app. Please keep account code, credentials, deployment configuration, user data, and model weights out of contributions to this repository.

## Contributing and security

Issues and pull requests are welcome for the browser runner, integrity check, document selection, demo, tests, and documentation. For a bug report, include your browser, device, model file or model card, and steps to reproduce. Use fictional or redacted prompts and documents. For a security concern, contact the maintainers through the [WebSLM feedback form](https://www.webslm.org/feedback/) rather than posting exploit details in a public issue.

## Licences and hosted service

| Component | Licence and scope |
| --- | --- |
| WebSLM Core | [Apache 2.0](LICENSE) covers the demo and its source code. |
| Browser runtime | [wllama](https://github.com/ngxson/wllama) and [llama.cpp](https://github.com/ggml-org/llama.cpp) use the MIT licence. The build includes their copyright and permission notices in [NOTICE](NOTICE). |
| Model files | The optional [SmolLM2 download](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF) uses Apache 2.0. Check the publisher’s terms for any other GGUF you choose. |

Keep the licence and notice files with copies of the demo. The hosted [WebSLM app](https://www.webslm.org/app/) has separate [terms of use](https://www.webslm.org/terms/) and a [privacy policy](https://www.webslm.org/privacy/).
