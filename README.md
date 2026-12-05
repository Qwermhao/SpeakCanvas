# SpeakCanvas

SpeakCanvas turns a spoken explanation into a workflow or a decision model. Start speaking, describe the steps or the economics, then change an assumption aloud. You can inspect the arithmetic and share an interactive snapshot.

[Open SpeakCanvas on Google Cloud Run](https://speakcanvas-1001667344643.asia-southeast1.run.app)

## Demo films

- [The Saturday workshop demonstration (2:05)](https://speakcanvas-1001667344643.asia-southeast1.run.app/demo.mp4?film=workshop): the narrated walkthrough served by the app at `/demo`. A smaller copy is [`SpeakCanvas-Demo.mp4`](SpeakCanvas-Demo.mp4).
- [Live Cloud Run recording (1:52)](media/SpeakCanvas-Demo-Claude.mp4): synthesized speech played into the microphone of the deployed app, recorded without any scripted canvas updates. See [`media/video-build`](media/video-build) for how it was produced.

## Try it

Allow the microphone in Chrome on HTTPS or localhost. For example, describe how you collect bookings, prepare workshop materials and welcome guests. Add another step aloud. To check the budget, say that you expect to sell 30 tickets at $24 each, with $8 in cost per ticket and $400 in fixed costs. Reduce sales to 20 tickets, then compare a $280 studio with a $400 hall. The Trace panel identifies which engine produced each change. You can also select a short audio recording.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/` | React client: canvas scenes, voice dock, trace drawer and share modal |
| `server/` | Express server, Gemini orchestration, speech recognition, Python verification and snapshot storage |
| `shared/` | Schema, layout and arithmetic shared by client and server |
| `scripts/` | Regression checks (`npm run verify` and spoken-scenario tests) |
| `public/` | Poster and captions for the `/demo` page |
| `media/` | Additional demo film and the scripts that produced it |
| `SpeakCanvas-Demo.mp4` | Local fallback for `/demo.mp4`; the server loads it from the repository root |
| `Dockerfile`, `deploy-cloudrun.sh` | Cloud Run build and deployment |

## Run locally

Requires Node 22.13 or later and Python 3. Use `npm ci`, then `npm run dev`. Open http://localhost:4821. For production use `npm run build` followed by `npm start`. The server listens on `PORT` or 4820. Run `npm run typecheck`, `npm run verify` and `node --test --import tsx scripts/verify-spoken-scenarios.ts` for the regression checks.

## Speech, synthesis and verification

A compatible Gemini Live model can return microphone transcripts. The server can also transcribe speech clips with a compatible Gemini audio model. When Vertex returns a temporary quota error, Cloud Run can transcribe the same audio with a pinned English Whisper model. Google Cloud Speech-to-Text can handle overflow. The app displays the provider that recognized the actual turn. The browser and an optional local Whisper installation provide development alternatives. For local Whisper set `SPEAKCANVAS_WHISPER_PYTHON` to a Python interpreter with faster-whisper and `SPEAKCANVAS_WHISPER_MODEL` to a local model directory. No model weights or voice recordings are included.

Gemini structures the transcript into cards and can request Google Search. Search evidence links come from the model's grounding response. The local fallback can extract explicit workflows and simple unit economics. It identifies itself in Trace and labels example comparisons. Model-generated arithmetic passes through a restricted expression grammar before Python evaluates it. The client can preview sliders while waiting for a new proof.

## Deploy to Cloud Run

From Cloud Shell in the target project run `bash deploy-cloudrun.sh`. The script uses source deployment, creates a private Cloud Storage bucket for immutable board snapshots, and reads the service URL from Cloud Run. Configure the model IDs that the target project can access with `GEMINI_MODEL`, `GEMINI_AUDIO_MODEL` and `GEMINI_LIVE_MODEL`. Provide `RUNTIME_SERVICE_ACCOUNT` to select a runtime identity. It needs permission to invoke the selected model and create and read objects in the snapshot bucket. Source deployment requires Cloud Build and Artifact Registry permissions for the build identity. Set `GEMINI_KEY_SECRET` to the name of an existing accessible Secret Manager secret to use a Gemini Developer API key instead of Vertex AI. SQLite is used for local development when no bucket is configured.

The public `/demo.mp4` route streams the full-quality Saturday workshop film from the existing private snapshot bucket. Its object key is retained across film releases. With `SPEAKCANVAS_SNAPSHOT_BUCKET` set, upload the canonical video once:

```bash
gcloud storage cp --if-generation-match=0 --content-type=video/mp4 /path/to/full-quality.mp4 "gs://${SPEAKCANVAS_SNAPSHOT_BUCKET}/demo/print-sale-v2.mp4"
```

The create-only condition preserves existing media. The service account uses its existing bucket read permission. Local deployments and installations without the video object serve the smaller copy of the same film included in the repository.

Anyone who has a shared board link can see that snapshot, including the spoken transcript. The application does not write uploaded audio to snapshot storage.

## License

MIT, as specified in the project manifest. See [LICENSE](LICENSE).
