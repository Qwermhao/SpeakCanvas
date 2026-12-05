"""Read mono 16 kHz signed little-endian PCM from stdin and print recognized speech."""
import json
import os
import sys

import numpy as np
from faster_whisper import WhisperModel

samples = np.frombuffer(sys.stdin.buffer.read(), dtype="<i2").astype(np.float32) / 32768.0
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=int(os.getenv("SPEAKCANVAS_WHISPER_THREADS", "2")), local_files_only=True)
segments, _ = model.transcribe(samples, language="en", beam_size=3, condition_on_previous_text=False)
print(json.dumps({"text": " ".join(segment.text.strip() for segment in segments).strip()}))
