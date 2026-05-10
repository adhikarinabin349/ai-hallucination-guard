/**
 * Proxies to Anthropic, Gemini, OpenAI, or Groq.
 * Server secrets OR optional BYOK: body.clientApiKey + body.clientProvider,
 * or headers X-LLM-API-Key + X-LLM-Provider (CI/workflows).
 */

import {
  availableProviders,
  pickAutoProvider,
  PROVIDER_ORDER,
  KEY_ENV,
  callProvider,
  buildEffectiveEnv,
} from '../lib/providers.js';

const MAX_INPUT_CHARS = 100000;

export async function onRequestPost(ctx) {
  const { request, env } = ctx;
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: { message: 'Invalid JSON body', type: 'invalid_request' } }, { status: 400 });
  }

  const userText =
    body.messages &&
    body.messages[0] &&
    typeof body.messages[0].content === 'string'
      ? body.messages[0].content
      : '';
  if (userText.length > MAX_INPUT_CHARS) {
    return Response.json(
      { error: { message: 'Input exceeds maximum length', type: 'invalid_request' } },
      { status: 413 }
    );
  }

  if (!body.system || !Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json(
      { error: { message: 'Missing system or messages', type: 'invalid_request' } },
      { status: 400 }
    );
  }

  const { env: effEnv, usedClientKey } = buildEffectiveEnv(env, body, request);
  const avail = availableProviders(effEnv);
  const want = typeof body.provider === 'string' ? body.provider.toLowerCase() : 'auto';

  let selected;
  if (want === 'auto') {
    selected = pickAutoProvider(effEnv);
    if (!selected) {
      return Response.json(
        {
          error: {
            message:
              'No LLM API key available. Set secrets on the worker, or send clientApiKey + clientProvider in the JSON body, or headers X-LLM-API-Key and X-LLM-Provider.',
            type: 'config',
            keysPresent: avail,
            hint:
              'Cloudflare: wrangler pages secret put ANTHROPIC_API_KEY — or BYOK in UI / workflow headers.',
          },
        },
        { status: 501 }
      );
    }
  } else if (!PROVIDER_ORDER.includes(want)) {
    return Response.json(
      { error: { message: 'Invalid provider. Use auto, anthropic, gemini, openai, or groq.', type: 'invalid_request' } },
      { status: 400 }
    );
  } else if (!avail[want]) {
    return Response.json(
      {
        error: {
          message: `No API key for "${want}". Set ${KEY_ENV[want]} on the worker, or pass clientApiKey + clientProvider (${want}), or matching BYOK headers.`,
          type: 'config',
          keysPresent: avail,
          missingKey: KEY_ENV[want],
        },
      },
      { status: 501 }
    );
  } else {
    selected = want;
  }

  const modelOverride =
    typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;

  const result = await callProvider(selected, effEnv, {
    system: body.system,
    messages: body.messages,
    max_tokens: body.max_tokens,
    model: modelOverride,
  });

  const headers = {
    'Cache-Control': 'no-store',
    'X-LLM-Provider': selected,
  };
  if (usedClientKey) headers['X-LLM-Key-Source'] = 'client';

  function attachMeta(d) {
    if (!d || typeof d !== 'object') return d;
    const meta = { ...(d._meta || {}) };
    if (usedClientKey) meta.keySource = 'client';
    else meta.keySource = 'server';
    return { ...d, _meta: meta };
  }

  if (!result.ok) {
    let payload = result.data;
    if (payload && typeof payload === 'object' && selected === 'gemini') {
      const msg = String((payload.error && payload.error.message) || payload.message || '');
      const quotaHit =
        result.status === 429 ||
        /quota|RESOURCE_EXHAUSTED|rate.limit|free_tier.*limit:\s*0/i.test(msg);
      const modelNotFound =
        result.status === 404 ||
        /not found for API version|is not supported for generateContent|ListModels/i.test(msg);
      let hint = '';
      if (modelNotFound) {
        hint =
          'This Gemini model id may be retired or wrong for generateContent. Set plaintext GEMINI_MODEL to a current id (e.g. gemini-2.5-flash, gemini-2.5-flash-lite) — see https://ai.google.dev/gemini-api/docs/models';
      } else if (quotaHit) {
        hint =
          'Gemini quota or free-tier limit for this model (try GEMINI_MODEL or another model in AI Studio; enable billing; wait/retry; or use Anthropic/OpenAI/Groq).';
      }
      if (hint && payload.error && typeof payload.error === 'object') {
        payload = {
          ...payload,
          error: {
            ...payload.error,
            hint,
          },
        };
      }
    }
    return Response.json(attachMeta(payload), {
      status: result.status,
      headers,
    });
  }

  return Response.json(attachMeta(result.data), {
    status: result.status,
    headers,
  });
}
