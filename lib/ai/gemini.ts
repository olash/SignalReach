import { GoogleGenAI } from '@google/genai';
import { env } from '@/lib/env';

let client: GoogleGenAI | null = null;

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
  const res = await getClient().models.generateContent({
    model: opts.model ?? env.geminiModel(),
    contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
    config: { systemInstruction: opts.system, temperature: opts.temperature ?? 0.8 },
  });
  const text = res.text?.trim();
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}
