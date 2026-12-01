// ঐচ্ছিক: নিজের Cloudflare Worker বানাতে চাইলে এই কোড ব্যবহার করুন।
// Settings > Variables and Secrets-এ GEMINI_API_KEY নামে আপনার Gemini API কী দিন।
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
    };
    const json = (obj, status) =>
      new Response(JSON.stringify(obj), {status, headers: {...cors, 'content-type': 'application/json'}});

    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    if (request.method !== 'POST') return new Response('OK', {headers: cors});
    if (!env.GEMINI_API_KEY) return json({error: 'GEMINI_API_KEY নেই'}, 503);

    const body = await request.text();
    for (const model of MODELS) {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: {'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY},
          body,
        }
      );
      if (r.ok) {
        return new Response(r.body, {
          headers: {...cors, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache'},
        });
      }
    }
    return json({error: 'AI এখন অনুপলব্ধ'}, 502);
  },
};
