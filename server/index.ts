import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import express from 'express';
import { speechRouter } from './speech';
import { configuredSpeechClient } from './geminiClient';
import type {
  CanvasBoardState,
  PythonWaterfallData,
  UtteranceProcessRequest,
} from '../shared/schema';
import { orchestrateUtterance } from './geminiOrchestrator';
import { runParametricFinancialAudit } from './pythonSandbox';
import { readSnapshot, createSnapshot } from './store';
import { attachLiveRelay } from './liveRelay';

export const app = express();
app.use('/api/speech', speechRouter);
app.use(express.json({ limit: '8mb' }));

app.get('/api/health', (req, res) => {
  const headerKey = req.header('x-gemini-api-key');
  const hasKey = Boolean(configuredSpeechClient(headerKey));
  res.json({
    ok: true,
    service: 'speakcanvas',
    geminiConfigured: hasKey,
    models: {
      live: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
      fastBento: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      sandbox: 'Python arithmetic verifier',
      grounding: 'Google Search Grounding',
    },
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/utterance', async (req, res) => {
  try {
    const apiKey = req.header('x-gemini-api-key');
    const body = req.body as UtteranceProcessRequest;
    if (typeof body?.utterance !== 'string' || !body.utterance.trim() || body.utterance.length > 12000 || !Array.isArray(body?.boardState?.cards)) {
      res.status(400).json({ error: 'Missing utterance or boardState' });
      return;
    }
    const result = await orchestrateUtterance(body, apiKey);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to process utterance',
    });
  }
});

// Re-verify waterfall parameters in real Python 3.14 when user drags sliders manually
app.post('/api/reverify-python', async (req, res) => {
  try {
    const { waterfall, parameters } = req.body as {
      waterfall: PythonWaterfallData;
      parameters: Record<string, number>;
    };
    if (!waterfall || !parameters) {
      res.status(400).json({ error: 'Missing waterfall or parameters' });
      return;
    }
    const audit = await runParametricFinancialAudit({
      modelName: waterfall.title,
      currency: waterfall.currency,
      parameters,
      steps: waterfall.steps.map((s) => ({
        id: s.id,
        label: s.label,
        sublabel: s.sublabel,
        kind: s.kind,
        formulaExpr: s.formulaExpr || String(s.value),
      })),
      breakEvenExpr: waterfall.breakEvenExpr || String(waterfall.breakEvenValue),
      breakEvenUnit: waterfall.breakEvenUnit,
    });
    res.json(audit);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Python verification error',
    });
  }
});

// Save & Freeze Interactive One-Pager
app.post('/api/boards/freeze', async (req, res) => {
  try {
    const board = req.body as CanvasBoardState;
    if (!board || !Array.isArray(board.cards)) {
      res.status(400).json({ error: 'Invalid board payload' });
      return;
    }
    const saved = await createSnapshot(board);
    res.json({ slug: saved.slug, board: saved });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to freeze board',
    });
  }
});

app.get('/api/boards/:slug', async (req, res) => {
  const board = await readSnapshot(req.params.slug);
  if (!board) {
    res.status(404).json({ error: 'Board not found' });
    return;
  }
  res.json(board);
});

// Serve built SPA in production / Cloud Run
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const server = http.createServer(app);
  attachLiveRelay(server);
  const port = Number(process.env.PORT || 4820);
  server.listen(port, '0.0.0.0', () => console.log(`SpeakCanvas listening on port ${port}`));
}
