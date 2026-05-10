import {
  availableProviders,
  pickAutoProvider,
  PROVIDER_ORDER,
  KEY_ENV,
  DEFAULT_MODELS,
} from '../lib/providers.js';

export async function onRequestGet({ env }) {
  const keysPresent = availableProviders(env);
  const activeProvider = pickAutoProvider(env);

  return Response.json({
    configured: !!activeProvider,
    keysPresent,
    activeProvider,
    priority: PROVIDER_ORDER,
    envVarNames: KEY_ENV,
    defaultModels: DEFAULT_MODELS,
    setup: [
      {
        rank: 1,
        id: 'anthropic',
        label: 'Anthropic (recommended)',
        env: KEY_ENV.anthropic,
        url: 'https://console.anthropic.com/',
        note: 'Strong reasoning for verification JSON; Claude Sonnet.',
      },
      {
        rank: 2,
        id: 'gemini',
        label: 'Google Gemini',
        env: KEY_ENV.gemini,
        url: 'https://aistudio.google.com/apikey',
        note: 'Free tier varies by model/region; default is gemini-2.5-flash (override with GEMINI_MODEL if Google renames models).',
      },
      {
        rank: 3,
        id: 'openai',
        label: 'OpenAI',
        env: KEY_ENV.openai,
        url: 'https://platform.openai.com/api-keys',
        note: 'gpt-4o-mini by default — fast and affordable.',
      },
      {
        rank: 4,
        id: 'groq',
        label: 'Groq (free tier)',
        env: KEY_ENV.groq,
        url: 'https://console.groq.com/keys',
        note: 'Very fast inference; Llama/Mixtral — good for high-volume checks.',
      },
    ],
  });
}
