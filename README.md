# Call Helen

Helen is a two-minute voice preview in Cameroon Pidgin English. Tap **Call Helen**, allow microphone access and speak after the greeting. Interrupt or mute at any time. To correct a misheard phrase, open captions, tap the pencil, edit the words and confirm. **Call history → Forget conversation** clears the saved transcript.

## Models and runtime

| Step | Model or library | Where it runs |
| --- | --- | --- |
| Speech to text | [Turaco ASR Small V3](https://huggingface.co/turaco-research/turaco-asr-wes-small-v3), Whisper Small fine-tuned for Cameroon Pidgin, ONNX Q8 | Browser CPU via Transformers.js and WebAssembly in [recognize.ts](workers/recognize.ts). The app serves weights from `public/models`. |
| Conversation | `openai/gpt-oss-20b` or `openai/gpt-oss-120b` | Groq receives text through the server-side [Next.js route](app/api/helen/route.ts). Only that route reads the API key. |
| Text to speech | [turaco-research/turaco-fako-tts-wes](https://huggingface.co/turaco-research/turaco-fako-tts-wes), Q8, voice `fako-01` | [Voice worker](workers/voice.ts) in the browser with Phonon. Weights download on first use. |
| Expressions | [visi-react](https://github.com/joshkim456/visi) | [Face component](app/face.tsx) in the browser. All 11 feelings have matching gestures. |

Speech processing is local. A connection is still required for model downloads and generated replies.

## Run locally

Use Node.js 24 and npm. From the project directory, create a local configuration on first setup.

```sh
cp .env.example .env.local
```

Set `GROQ_API_KEY` in `.env.local` using [your developer key](https://console.groq.com/keys). Keep this file private. Callers need only the app link.

```sh
npm ci
npm run dev
```

Open [the local app](http://127.0.0.1:3000). A microphone requires localhost or HTTPS. The first call loads about 460 MB, so Wi-Fi helps. Later calls reuse speech files when browser storage is available. The call clock starts after loading. **About Helen → Hear Helen** plays a four-second sample without a microphone or the large model download.

### Model loading

The first call downloads about 258 MB of ASR weights and processor files from this app, about 180 MB of Fako files from Hugging Face and the WebAssembly runtimes. No Hugging Face token is needed. The browser caches complete models when storage permits. A browser that already has Fako cached only needs the new ASR files and any uncached runtime files.

The worker uses greedy decoding with the English language token and the transcription task used in training. It pads each turn to the next whole second plus one second, up to 30 seconds. The encoder slices its position table to match, saving work on short turns. The headers in [next.config.mjs](next.config.mjs) enable up to four CPU threads in cross-origin isolated browsers. The worker uses one thread without isolation. Preserve these headers if you run behind a proxy.

## Deploy on Vercel

1. Import the directory containing this README as a Next.js project. Include the entire `public/models/turaco-asr-wes-small-v3` directory. The build verifies the size and SHA-256 digest of all seven ONNX parts. The archive excludes the private key, caches and generated runtime. Vercel runs the build configured in `vercel.json`.
2. In **Project Settings → Environment Variables**, create a **Secret** named `GROQ_API_KEY` for Production. Use a new [Groq key](https://console.groq.com/keys) and revoke any exposed key. Add a separate Preview value if preview deployments need calls. Deploy again after changing a value.
3. Before inviting the public, configure a [Vercel Firewall rate limit](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) for POST requests to `/api/helen`. Start with 6 requests per minute per IP, then adjust for shared networks. Test a real phone and a desktop call on the HTTPS deployment.

[Vercel Secrets](https://vercel.com/docs/environment-variables/sensitive-environment-variables) stay on the server when used in the function. A [NEXT_PUBLIC_ variable](https://nextjs.org/docs/app/guides/environment-variables) would ship the key to visitors. Keep the private name. A static export alone cannot protect a shared key.

## What runs where

- Browser audio capture uses an AudioWorklet, pre-roll, automatic speech detection, 700 ms of silence to end a turn and a 20-second turn cap. A worker resamples to 16 kHz and runs Turaco ASR on the CPU. After 200 ms of quiet the browser starts a provisional transcription. If speech resumes it updates the transcript. Otherwise it reuses that work when the pause reaches 700 ms. Longer turns get local interim captions. Only the final text starts a request.
- A single [streaming Next.js function](https://vercel.com/docs/functions/streaming-functions) sends a fixed persona and at most nine recent messages totaling up to 780 characters to Groq. It rejects foreign origins and invalid roles. The app does not log or persist conversations on the server. Hosting and [Groq data policies](https://console.groq.com/docs/your-data) apply.
- The browser stores up to 60 messages in local storage on this origin. Closing the page ends the call and releases the mic. It saves no recordings. Anyone using the same profile can read history. Clearing site data or private browsing may remove it.
- A local Fako worker streams 24 kHz samples into Web Audio. Interruptions cancel scheduled playback and the pending reply. [Visi](https://github.com/joshkim456/visi#speech) follows live playback volume. [SpeechMotion](lib/speech-motion.ts) estimates emphasis from rises in volume, then spaces gestures out and varies them with the reply’s mood. It uses no word timestamps or additional network requests. Helen does not infer a caller’s emotions.

## Recovery and updates

Helen pauses microphone processing during playback and briefly afterwards to prevent speaker echo from starting another turn. Use **Tap to interrupt** to speak sooner.

Helen loads transcription and voice in sequence to reduce peak memory. A failed worker gets one fresh start. Recognition retries on one thread if threaded startup fails. A call that recovers after a crash may ask the caller to repeat the interrupted phrase.

Each build generates a version ID for the page and speech workers. An idle, visible page checks `/runtime/version.json` every minute and on return. A new release shows a dismissible **Update** button. Reloading preserves local history and cached models when storage is available. If a new worker and an older page meet during setup, Helen asks the caller to update before continuing. Use a new model directory for incompatible weight updates so old cache entries stay separate.

## Returning calls

[Greeting logic](lib/welcome.ts) uses the device clock. Morning ends at noon and evening starts at 5 pm. The browser saves topic labels alongside completed exchanges in local storage. It recognizes common topics directly and can also use a silent topic tag from the normal reply. It checks the phrase against the caller's words. Correcting a transcript replaces the saved exchange and its label.

On the next call Helen reads up to four distinct topics from the last conversation and uses the most recent suitable one. “I wan learn guitar” can lead to “How dat guitar matter di go?” If there is no suitable topic, she asks about the caller's day. The greeting makes no language model request. The browser sends only message roles and text for later replies, without the local call IDs or topic labels.

This memory belongs to a browser profile, not a verified person. Clear it on shared devices. The model is instructed to skip sensitive topics, but it can make mistakes.

## Traffic and limits

[Groq lists](https://console.groq.com/docs/rate-limits) 10 requests/minute, 100 requests/day, 8,000 tokens/minute and 200,000 tokens/day for each GPT OSS model on Free. The tested account reported 100 requests/day and 8,000 tokens/minute on each. [Model pricing and capacity](https://console.groq.com/docs/models) can change. Check the organization’s limits before a large release.

The app prefers `openai/gpt-oss-20b`. When the primary budget is full, it can pick `openai/gpt-oss-120b` before making a request. Each warm instance caps each model at 10 requests in a rolling minute and 95 per day. It also checks remaining tokens and observes cooldowns. It never silently retries an upstream failure. A busy response ends the call, releases the mic and shows a retry message.

The two model budgets together theoretically allow up to 20 requests/minute. Ten simultaneous callers would average at most two requests each per minute, or four per two-minute call, if both pools remain available and token use fits. The 190-request daily budget covers about 47 calls at four requests each. Returning greetings do not count against this limit. Calls can run out sooner. The timer limits total use and cannot prevent bursts. Limits in memory are per instance and reset at cold starts. Groq applies the actual organization-wide limits. A sustained public launch at normal conversational speeds needs higher quotas.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run start -- -p 3210
```

From another terminal run `npm run test:browser` with Chrome installed. The test uses a synthetic mic and real browser speech models. It checks interruption, captions and correction, memory on reload, clearing history, a simulated 429, timer expiry and mic denial. `HELEN_LIVE_TEST=1 npm run test:browser` uses two real Groq requests and exercises a local return greeting. Run `HELEN_RECOVERY=1 npm run test:browser` to interrupt the first recognition worker request and verify automatic recovery. The test simulates an update during a call and checks that history and the model cache survive the reload. For WebKit, install with `npx playwright install webkit` and run `HELEN_WEBKIT=1 npm run test:browser`. Set `HELEN_TEST_URL` to test a specific deployment. Screenshots go under `test-results/`.

The [published V3 benchmark](https://huggingface.co/turaco-research/turaco-asr-wes-small-v3) reports 22.10% word error rate for Small V3 and 37.10% for Base with greedy decoding on the same 454 read clips. The benchmark repeats 50 held-out sentences and includes speakers heard during training. It measures the training release. Browser quantization, shorter windows, new speakers, conversational speech and background noise can change accuracy.

### Browser comparison

We ran the previous Base worker and the optimized V3 worker in desktop Chrome on the same 50 Common Voice recordings, one per distinct held-out V3 test sentence. Both used greedy decoding on 16 kHz audio. We counted insertions, substitutions and deletions after normalizing case and punctuation.

| Worker | Word errors across 355 reference words | Word error rate | Median transcription time |
| --- | ---: | ---: | ---: |
| Turaco ASR Base | 136 | 38.31% | 3.20 s |
| Turaco ASR Small V3 | 99 | 27.89% | 0.69 s |

These timings start when the loaded worker receives a complete clip. Model downloads, microphone pauses, chat requests and speech synthesis are excluded. The comparison includes changes to the encoder window and thread count. Performance on a phone will depend on available memory and CPU.

## Contributing

1. Fork the repo, create a branch and follow the local setup above. For a first change, try adding a Pidgin greeting variant and a test in [helen.test.ts](tests/helen.test.ts).
2. Keep call timing and interruptions in [call.ts](lib/call.ts), persona and model settings in [conversation.ts](lib/conversation.ts), and speech filtering in [spoken.ts](lib/spoken.ts). The client [reply parser](lib/reply.ts) strips expression tags before playback and captions.
3. Run the verification commands. For voice changes, include browser, device, expected behavior and an invented example phrase in the pull request. Never attach credentials, private transcripts or callers’ recordings.

## Files and credits

The bundled browser model comes from [Turaco ASR Small V3 at the tested revision](https://huggingface.co/turaco-research/turaco-asr-wes-small-v3/tree/01caa748e1d0d95835a85fc1a6979119787733d3). Turaco Research fine-tuned [OpenAI Whisper Small](https://huggingface.co/openai/whisper-small) on Common Voice Cameroon Pidgin recordings. See the [upstream license](public/models/turaco-asr-wes-small-v3/LICENSE.txt) and [conversion manifest](public/models/turaco-asr-wes-small-v3/conversion.json). The ONNX export uses a cached decoder, 8-bit matrix weights, shared input/output embeddings and a variable-length encoder. To rebuild the bundled files, run `npm run models` with uv, Python 3.12 and curl. Allow several GB of temporary storage. Normal builds use the checked-in parts.

[Turaco Fako](https://huggingface.co/turaco-research/turaco-fako-tts-wes) by Turaco Research is distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app uses the published Q8 checkpoint and fako-01 conditioning from revision `cd9aee50f3a07f450d7e9304896cb39615e8837b`. Fako builds on Turaco Nano and [Kyutai Pocket TTS](https://github.com/kyutai-labs/pocket-tts). The synthetic preview in `public/helen.wav` can be regenerated with `node scripts/preview.mjs`.

The app uses the [MIT license](LICENSE) and adapts capture, scheduling and caching code from Clevaway’s Turaco Nano demo. It uses Phonon 0.7.1, Transformers.js, ONNX Runtime Web, visi-react and Geist. License notices are in the project and runtime folders.
