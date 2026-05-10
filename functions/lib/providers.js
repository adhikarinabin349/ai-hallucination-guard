/**
 * Multi-provider LLM proxy — normalize all responses to Anthropic-shaped { content: [{ text }] }.
 * Priority when provider === "auto": anthropic → gemini → openai → groq
 */

export const PROVIDER_ORDER = ['anthropic', 'gemini', 'openai', 'groq'];

export const KEY_ENV = {
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  groq: 'GROQ_API_KEY',
};

export const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-4-20250514',
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  groq: 'llama-3.3-70b-versatile',
};

export function availableProviders(env) {
  const out = {};
  for (const p of PROVIDER_ORDER) {
    const k = env[KEY_ENV[p]];
    out[p] = !!(k && String(k).trim());
  }
  return out;
}

/** First configured provider in priority order, or null */
export function pickAutoProvider(env) {
  const avail = availableProviders(env);
  for (const p of PROVIDER_ORDER) {
    if (avail[p]) return p;
  }
  return null;
}

/**
 * Merge optional client-supplied API key (BYOK) into a copy of env for this request only.
 * Accepts body.clientApiKey + body.clientProvider, or headers X-LLM-API-Key + X-LLM-Provider (workflow/CI).
 */
export function buildEffectiveEnv(env, body, request) {
  let key = '';
  let prov = '';
  if (body && typeof body.clientApiKey === 'string') key = body.clientApiKey.trim();
  if (body && typeof body.clientProvider === 'string') prov = body.clientProvider.toLowerCase().trim();
  if ((!key || !prov) && request && request.headers) {
    key = (request.headers.get('X-LLM-API-Key') || request.headers.get('x-llm-api-key') || '').trim();
    prov = (request.headers.get('X-LLM-Provider') || request.headers.get('x-llm-provider') || '').toLowerCase().trim();
  }
  if (!key || !prov || !PROVIDER_ORDER.includes(prov)) {
    return { env, usedClientKey: false };
  }
  const eff = {
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    GROQ_API_KEY: env.GROQ_API_KEY,
  };
  eff[KEY_ENV[prov]] = key;
  return { env: eff, usedClientKey: true };
}

function asAnthropicShape(text) {
  return {
    content: [{ type: 'text', text: text || '' }],
  };
}

export async function callProvider(provider, env, { system, messages, max_tokens, model }) {
  const maxTok = Math.min(Math.max(Number(max_tokens) || 1200, 1), 8192);
  const userContent =
    messages &&
    messages[0] &&
    typeof messages[0].content === 'string'
      ? messages[0].content
      : '';

  if (provider === 'anthropic') {
    const key = env.ANTHROPIC_API_KEY;
    const payload = {
      model: model || DEFAULT_MODELS.anthropic,
      max_tokens: Math.min(maxTok, 4096),
      system,
      messages,
    };
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) return { ok: false, status: r.status, data };
    return {
      ok: true,
      status: r.status,
      data: { ...data, _meta: { provider: 'anthropic', model: payload.model } },
    };
  }

  if (provider === 'gemini') {
    const key = env.GEMINI_API_KEY;
    const envModel =
      env.GEMINI_MODEL && String(env.GEMINI_MODEL).trim() ? String(env.GEMINI_MODEL).trim() : '';
    const m = model || envModel || DEFAULT_MODELS.gemini;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`;
    const payload = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: {
        maxOutputTokens: Math.min(maxTok, 8192),
        temperature: 0.2,
      },
    };
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) return { ok: false, status: r.status, data };
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const normalized = asAnthropicShape(text);
    return {
      ok: true,
      status: 200,
      data: { ...normalized, _meta: { provider: 'gemini', model: m } },
    };
  }

  if (provider === 'openai') {
    const key = env.OPENAI_API_KEY;
    const m = model || DEFAULT_MODELS.openai;
    const payload = {
      model: m,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
      max_tokens: Math.min(maxTok, 4096),
      temperature: 0.2,
    };
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) return { ok: false, status: r.status, data };
    const text = data.choices?.[0]?.message?.content || '';
    const normalized = asAnthropicShape(text);
    return {
      ok: true,
      status: 200,
      data: { ...normalized, _meta: { provider: 'openai', model: m } },
    };
  }

  if (provider === 'groq') {
    const key = env.GROQ_API_KEY;
    const m = model || DEFAULT_MODELS.groq;
    const payload = {
      model: m,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
      max_tokens: Math.min(maxTok, 8192),
      temperature: 0.2,
    };
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) return { ok: false, status: r.status, data };
    const text = data.choices?.[0]?.message?.content || '';
    const normalized = asAnthropicShape(text);
    return {
      ok: true,
      status: 200,
      data: { ...normalized, _meta: { provider: 'groq', model: m } },
    };
  }

  return { ok: false, status: 400, data: { error: { message: 'Unknown provider' } } };
}
