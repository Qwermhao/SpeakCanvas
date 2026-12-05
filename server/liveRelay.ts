import type http from 'node:http';
import { Modality, type Session } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import { configuredSpeechClient } from './geminiClient';
import { localSpeechConfigured, preferLocalSpeech } from './speech';

export function attachLiveRelay(server: http.Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/ws/live') return;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws: WebSocket) => {
    let initialized = false;
    let closed = false;
    let allowNative = true;
    let session: Session | undefined;
    let text = '';
    let hasClient = false;
    const send = (payload: object) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };
    const fallback = () => {
      if (!allowNative || closed) return;
      allowNative = false;
      const useClips = localSpeechConfigured() || hasClient;
      send({ type: 'live_status', mode: useClips ? 'clip' : 'browser',
        detail: useClips ? 'Listening for speech' : 'Listening with browser speech recognition' });
    };
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'init_live' && !initialized) {
          initialized = true;
          const ai = configuredSpeechClient(typeof msg.apiKey === 'string' ? msg.apiKey : undefined);
          hasClient = Boolean(ai);
          if (preferLocalSpeech() || !ai) return fallback();
          const model = process.env.GEMINI_LIVE_MODEL || 'gemini-4-live';
          session = await ai.live.connect({
            model,
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              systemInstruction: 'Listen to the speaker. The application uses input transcriptions. Respond as briefly as possible.',
            },
            callbacks: {
              onmessage: (message) => {
                const content = message.serverContent;
                if (!allowNative || !content) return;
                text += content.inputTranscription?.text || '';
                const finished = Boolean(content.inputTranscription?.finished || content.turnComplete);
                if (text.trim()) send({ type: 'live_caption', text: text.trim(), finished });
                if (finished) text = '';
              },
              onerror: fallback,
              onclose: fallback,
            },
          });
          if (closed || !allowNative) session.close();
          else send({ type: 'live_status', mode: 'native', detail: 'Listening with ' + model });
        } else if (msg.type === 'audio_chunk' && session && allowNative &&
          typeof msg.pcmBase64 === 'string' && msg.pcmBase64.length <= 16384) {
          session.sendRealtimeInput({ audio: { data: msg.pcmBase64, mimeType: 'audio/pcm;rate=16000' } });
        } else if (msg.type === 'stop_live') {
          ws.close();
        }
      } catch {
        fallback();
      }
    });
    ws.on('close', () => { closed = true; session?.close(); });
  });
}
