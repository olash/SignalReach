import { GoogleGenAI } from '@google/genai';
import { env } from '@/lib/env';

let client: GoogleGenAI | null = null;

export interface ModelTransport {
  json(opts: { system: string; prompt: string; schema: object; model: string; temperature: number }): Promise<unknown>;
  text(opts: { system: string; prompt: string; model: string; temperature: number }): Promise<string>;
}

let transport: ModelTransport | null = null;

/** Sends model calls somewhere else (the lead evaluation script uses this). Null restores the SDK. */
export function setModelTransport(t: ModelTransport | null) {
  transport = t;
}

function getClient(): GoogleGenAI {
  const apiKey = env.geminiApiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  client ??= new GoogleGenAI({ apiKey, httpOptions: { timeout: 45_000 } });
  return client;
}

export async function geminiJson(opts: {
  system: string;
  prompt: string;
  schema: object;
  model?: string;
  temperature?: number;
}): Promise<unknown> {
  if (transport) {
    return transport.json({ ...opts, model: opts.model ?? env.geminiModel(), temperature: opts.temperature ?? 0.2 });
  }
  const res = await getClient().models.generateContent({
    model: opts.model ?? env.geminiModel(),
    contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
    config: {
      systemInstruction: opts.system,
      temperature: opts.temperature ?? 0.2,
      responseMimeType: 'application/json',
      responseJsonSchema: opts.schema,
    },
  });
  const text = res.text;
  if (!text) throw new Error('Empty response from Gemini');
  return JSON.parse(text);
}

export async function geminiText(opts: {
  system: string;
  prompt: string;
  model?: string;
  temperature?: number;
}): Promise<string> {
  if (transport) {
    return (await transport.text({ ...opts, model: opts.model ?? env.geminiModel(), temperature: opts.temperature ?? 0.8 })).trim();
  }
  const res = await getClient().models.generateContent({
    model: opts.model ?? env.geminiModel(),
    contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
    config: { systemInstruction: opts.system, temperature: opts.temperature ?? 0.8 },
  });
  const text = res.text?.trim();
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}
