import {buildKnowledgeBasePrompt} from '../data/seeratKb';
import type {Article, ChatMessage} from '../types';

const FIRST_CHUNK_TIMEOUT_MS = 25000;

function extractText(j: unknown): string {
  const o = j as {
    text?: string;
    candidates?: Array<{content?: {parts?: Array<{text?: string}>}}>;
  };
  if (o?.text) return o.text;
  const parts = o?.candidates?.[0]?.content?.parts;
  return parts ? parts.map((p) => p.text || '').join('') : '';
}

/**
 * AI উত্তর আনে আপনার নিজের Cloudflare Worker থেকে।
 * Worker URL ফাঁকা থাকলে বা সংযোগ না হলে false/exception দেয়, আর অ্যাপ নিজে থেকেই
 * অ্যাপের ভেতরের অফলাইন স্মার্ট উত্তরে চলে যায়।
 */
export async function streamServerChat(
  question: string,
  history: ChatMessage[],
  articles: Article[],
  workerUrl: string,
  onChunk: (piece: string) => void,
  signal: AbortSignal
): Promise<boolean> {
  const base = (workerUrl || '').trim().replace(/\/+$/, '');
  if (!base) return false;

  const contents = [
    ...history
      .slice(-8)
      .filter((h) => h && typeof h.t === 'string' && h.t.trim().length > 0)
      .map((h) => ({role: h.u ? 'user' : 'model', parts: [{text: h.t}]})),
    {role: 'user', parts: [{text: question}]},
  ];

  const payload = {
    systemInstruction: {parts: [{text: buildKnowledgeBasePrompt(articles)}]},
    contents,
    generationConfig: {temperature: 0.3, maxOutputTokens: 2048},
  };

  // নিজস্ব controller: ব্যবহারকারী থামালে অথবা প্রথম অংশ আসতে দেরি হলে বন্ধ হবে
  const inner = new AbortController();
  const onOuterAbort = () => inner.abort();
  signal.addEventListener('abort', onOuterAbort);
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => inner.abort(), FIRST_CHUNK_TIMEOUT_MS);
  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  try {
    const response = await fetch(`${base}?stream=1`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify(payload),
      signal: inner.signal,
    });
    if (!response.ok) throw new Error(`Worker ${response.status}`);

    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const text = extractText(await response.json());
      if (!text) throw new Error('Empty JSON reply');
      clearTimer();
      onChunk(text);
      return true;
    }

    if (!response.body) throw new Error('No body');
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let gotAny = false;

    while (true) {
      if (signal.aborted) break;
      const {value, done} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, {stream: true});
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const piece = extractText(JSON.parse(data));
          if (piece) {
            gotAny = true;
            clearTimer();
            onChunk(piece);
          }
        } catch {
          // অসম্পূর্ণ লাইন উপেক্ষা
        }
      }
    }

    if (!gotAny && !signal.aborted) throw new Error('Empty stream');
    return gotAny;
  } finally {
    clearTimer();
    signal.removeEventListener('abort', onOuterAbort);
  }
}
