import { useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasBoardState, UtteranceProcessResponse } from '../../shared/schema';

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface Options {
  apiKey: string;
  onInterimTranscript: (text: string) => void;
  onFinalUtterance: (text: string) => Promise<void> | void;
  boardRef?: React.MutableRefObject<CanvasBoardState>;
  onLivePatchFromWs?: (text: string, patch: UtteranceProcessResponse) => void;
  onLiveStatusChange?: (detail: string) => void;
}

type Mode = 'waiting' | 'native' | 'clip' | 'browser';
const RATE = 16000;
const silentBars = [18, 28, 22, 32, 20];

function encodePcm(samples: Float32Array) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = x < 0 ? x * 32768 : x * 32767;
  }
  return pcm;
}

export function useVoiceInput(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const [isMicOn, setIsMicOn] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [audioLevels, setAudioLevels] = useState(silentBars);
  const generation = useRef(0);
  const mic = useRef<{ close: () => void; flush: () => void } | null>(null);
  const work = useRef(Promise.resolve());
  const report = useCallback((message: string) => {
    setVoiceStatus(message);
    latest.current.onLiveStatusChange?.(message);
  }, []);

  const stopMic = useCallback(() => {
    generation.current++;
    mic.current?.close();
    mic.current = null;
    setIsMicOn(false);
    setAudioLevels(silentBars);
    latest.current.onInterimTranscript('');
    report('');
  }, [report]);

  const enqueue = useCallback((input: string | Int16Array, id: number) => {
    work.current = work.current.then(async () => {
      if (generation.current !== id) return;
      let text: string;
      let engine = '';
      if (typeof input === 'string') text = input.trim();
      else {
        report('Transcribing audio…');
        const response = await fetch('/api/speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', ...(latest.current.apiKey ? { 'x-gemini-api-key': latest.current.apiKey } : {}) },
          body: new Uint8Array(input.buffer as ArrayBuffer, input.byteOffset, input.byteLength),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Speech recognition failed.');
        text = result.text?.trim() || '';
        engine = result.engine;
      }
      if (generation.current !== id) return;
      if (!text) { report('No intelligible speech detected.'); return; }
      latest.current.onInterimTranscript(text);
      report(engine ? 'Recognized by ' + engine + ' · updating canvas…' : 'Updating canvas…');
      await latest.current.onFinalUtterance(text);
      if (generation.current !== id) return;
      latest.current.onInterimTranscript('');
      report(mic.current ? 'Listening for speech' : (engine ? 'Recognized by ' + engine : ''));
    }).catch((e) => {
      if (generation.current === id) report(e instanceof Error ? e.message : 'Speech processing failed.');
    });
    return work.current;
  }, [report]);

  const importRecording = useCallback(async (file: File) => {
    stopMic();
    const id = generation.current;
    if (file.size > 20 * 1024 * 1024) { report('Choose an audio clip under 20 MB.'); return; }
    let audio: AudioContext | undefined;
    try {
      report('Reading audio…');
      audio = new AudioContext({ sampleRate: RATE });
      const decoded = await audio.decodeAudioData(await file.arrayBuffer());
      if (decoded.duration > 45) throw new Error('Choose an audio clip up to 45 seconds long.');
      const mono = new Float32Array(decoded.length);
      for (let i = 0; i < decoded.numberOfChannels; i++) {
        const channel = decoded.getChannelData(i);
        for (let j = 0; j < mono.length; j++) mono[j] += channel[j] / decoded.numberOfChannels;
      }
      await enqueue(encodePcm(mono), id);
    } catch (e) {
      if (generation.current === id) report(e instanceof Error ? e.message : 'Could not read this recording.');
    } finally {
      await audio?.close().catch(() => {});
    }
  }, [enqueue, report, stopMic]);

  const toggleMic = useCallback(async () => {
    if (mic.current) {
      const current = mic.current;
      current.flush();
      current.close();
      mic.current = null;
      setIsMicOn(false);
      setAudioLevels(silentBars);
      report('Microphone off');
      return;
    }
    stopMic();
    const id = generation.current;
    let mode: Mode = 'waiting';
    let closed = false;
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let socket: WebSocket | undefined;
    let recognition: BrowserRecognition | undefined;
    let timer: number | undefined;
    let queued: Float32Array[] = [];
    let frames: Float32Array[] = [];
    let preRoll: Float32Array[] = [];
    let quiet = 0;
    const close = () => {
      closed = true;
      window.clearTimeout(timer);
      if (recognition) {
        recognition.onend = null;
        recognition.onerror = null;
        recognition.abort();
      }
      socket?.close();
      stream?.getTracks().forEach(t => t.stop());
      context?.close().catch(() => {});
    };
    const fail = (message: string) => {
      if (closed) return;
      stopMic();
      report(message);
    };
    const flush = () => {
      if (!frames.length) return;
      const data = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
      let offset = 0;
      for (const f of frames) { data.set(f, offset); offset += f.length; }
      frames = [];
      quiet = 0;
      void enqueue(encodePcm(data), id);
    };
    const receive = (samples: Float32Array) => {
      let power = 0;
      for (const x of samples) power += x * x;
      const rms = Math.sqrt(power / samples.length);
      setAudioLevels(silentBars.map((v) => Math.min(100, Math.round(v + rms * 220))));
      if (mode === 'waiting') {
        queued.push(samples);
        if (queued.length > 32) queued.shift();
      } else if (mode === 'native' && socket?.readyState === WebSocket.OPEN) {
        const bytes = new Uint8Array(encodePcm(samples).buffer);
        socket.send(JSON.stringify({ type: 'audio_chunk', pcmBase64: btoa(String.fromCharCode(...bytes)) }));
      } else if (mode === 'clip') {
        if (rms > 0.009) {
          if (!frames.length) frames.push(...preRoll);
          preRoll = [];
          frames.push(samples);
          quiet = 0;
        } else if (frames.length) {
          frames.push(samples);
          quiet += samples.length;
        } else {
          preRoll.push(samples);
          if (preRoll.length > 2) preRoll.shift();
        }
        if (frames.length && (quiet > RATE || frames.length * samples.length >= 30 * RATE)) flush();
      }
    };
    const select = (next: Mode, message: string) => {
      if (closed || mode === next) return;
      mode = next;
      window.clearTimeout(timer);
      report(message);
      if (next === 'browser') {
        // Browser recognition owns the stream in this mode. Never process a second transcript.
        const w = window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition };
        const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
        if (!Ctor) return fail('This browser has no speech recognition. Configure a speech service or switch browsers.');
        recognition = new Ctor();
        recognition.lang = 'en-US';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event) => {
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const value = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) void enqueue(value, id);
            else latest.current.onInterimTranscript(value);
          }
        };
        recognition.onerror = ({ error }) => {
          if (error !== 'no-speech') fail('Browser speech recognition failed (' + error + '). Check microphone permission and connectivity.');
        };
        recognition.onend = () => {
          if (!closed) { try { recognition?.start(); } catch { fail('Browser speech recognition stopped.'); } }
        };
        try { recognition.start(); } catch { fail('Browser speech recognition could not start.'); }
      }
      const pending = queued;
      queued = [];
      if (next !== 'browser') pending.forEach(receive);
    };
    mic.current = { close, flush };
    report('Requesting microphone access…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone requires HTTPS and a supported browser.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (closed) { stream.getTracks().forEach(t => t.stop()); return; }
      context = new AudioContext({ sampleRate: RATE });
      await context.resume();
      if (closed) return;
      setIsMicOn(true);
      report('Connecting speech recognition…');
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(2048, 1, 1);
      source.connect(processor);
      processor.connect(context.destination);
      processor.onaudioprocess = e => {
        if (!closed) receive(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(protocol + '//' + location.host + '/ws/live');
      socket.onopen = () => socket?.send(JSON.stringify({ type: 'init_live', apiKey: latest.current.apiKey }));
      const switchToBrowser = () => {
        if (mode === 'waiting' || mode === 'native') select('browser', 'Listening with browser speech recognition');
      };
      timer = window.setTimeout(() => { switchToBrowser(); socket?.close(); }, 10000);
      socket.onerror = switchToBrowser;
      socket.onclose = switchToBrowser;
      socket.onmessage = e => {
        if (closed || mode === 'browser') return;
        const msg = JSON.parse(e.data);
        if (msg.type === 'live_status' && ['clip', 'native', 'browser'].includes(msg.mode)) select(msg.mode, msg.detail);
        if (msg.type === 'live_caption' && mode === 'native' && msg.text) {
          if (msg.finished) void enqueue(msg.text, id);
          else latest.current.onInterimTranscript(msg.text);
        }
      };
    } catch (e) {
      if (closed) return;
      fail(e instanceof DOMException && e.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow microphone access in your browser or choose a recording.'
        : e instanceof Error ? e.message : 'Microphone could not start.');
    }
  }, [enqueue, report, stopMic]);

  useEffect(() => () => { generation.current++; mic.current?.close(); }, []);
  return { isMicOn, audioLevels, voiceStatus, importRecording, toggleMic, stopMic };
}
