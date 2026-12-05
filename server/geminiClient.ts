import { GoogleGenAI } from '@google/genai';

/** A browser may bring its own API key. Hosted credentials always stay on the server. */
export function configuredSpeechClient(headerKey?: string): GoogleGenAI | undefined {
  const apiKey = headerKey?.trim();
  if (apiKey) return new GoogleGenAI({ apiKey, vertexai: false });
  if (process.env.GOOGLE_GENAI_USE_VERTEXAI?.toLowerCase() === 'true') {
    const project = process.env.GOOGLE_CLOUD_PROJECT;
    const location = process.env.GOOGLE_CLOUD_LOCATION;
    if (!project || !location) return undefined;
    return new GoogleGenAI({ vertexai: true, project, location });
  }
  const serverKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (serverKey) return new GoogleGenAI({ apiKey: serverKey, vertexai: false });
  return undefined;
}
