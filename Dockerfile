FROM node:22-bookworm-slim

# Keep the English speech fallback available when the event model reaches quota.
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/voice && /opt/voice/bin/pip install --no-cache-dir faster-whisper==1.2.1
RUN HF_HUB_DISABLE_XET=1 /opt/voice/bin/python -c 'from huggingface_hub import snapshot_download; snapshot_download("Systran/faster-whisper-small.en", revision="d1d751a5f8271d482d14ca55d9e2deeebbae577f", local_dir="/opt/voice-model", allow_patterns=["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"])'
ENV SPEAKCANVAS_WHISPER_PYTHON=/opt/voice/bin/python SPEAKCANVAS_WHISPER_MODEL=/opt/voice-model SPEAKCANVAS_WHISPER_THREADS=2

WORKDIR /app

COPY package*.json ./
RUN npm ci --include=dev

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["npm", "run", "start"]
