# Demo film build

How `media/SpeakCanvas-Demo-Claude.mp4` was made. The app was not scripted: every on-screen change comes from the public Cloud Run service reacting to spoken audio.

1. `tts.py` + `mic.json` / `narr.json` – Google Cloud Text-to-Speech (Gemini 2.5 Flash TTS) renders the student's spoken lines (voice "Puck") and the narrator (voice "Kore").
2. `rec.py` – headless Chromium (Playwright) opens the Cloud Run URL, replaces the microphone with an audio stream and plays the student's lines into it. The app's normal microphone pipeline transcribes them server-side and updates the canvas. Frames are captured with the Chrome DevTools screencast and every event is timestamped.
3. `cards.py` – renders the animated title and end cards.
4. `edit.py` – cuts the capture: speeds up long processing waits and inserts holds so narration never overlaps speech.
5. `final.py` – mixes audio, adds captions and joins everything into the 1080p film.

During this run the server transcribed speech with its Whisper fallback (Vertex returned quota errors), as shown in the app's Trace panel. The "set sales to twenty" and venue-comparison turns asked for the inputs to be confirmed instead of producing a verdict, so they were left out of the film.
