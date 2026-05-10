# ai-hallucination-guard

How the agent prevents hallucinations — four stacked layers work together: a claim decomposer breaks complex text into atomic facts, a RAG retriever pulls evidence from Wikipedia/web/arXiv in parallel, a verifier LLM judges each claim using chain-of-thought reasoning, and a report generator returns verdicts with corrections and citations.

## Is this “better than what’s on the market”?

**Not automatically.** Enterprise guardrail products often bundle managed hosting, SLAs, compliance workflows, proprietary datasets, and integrations you pay for. This repo is a **self-hosted UI + Cloudflare proxy**: you own keys, traffic, and data; you pay only what each LLM provider charges. It’s comparable to **building your own “LLM-as-judge” JSON check**—similar in spirit to many internal tools and tutorials, with the benefit of **no lock-in for the shell** and **multi-provider** routing. It does **not** replace full safety platforms, human review for high-risk domains, or retrieval pipelines that actually hit CourtListener / CrossRef unless you implement those backends separately (the tabs describe intended architecture).

---

## Production app (Cloudflare Pages)

The UI is **`public/index.html`**. **`GET /api/config`** reports which API keys are present (booleans only—no secrets). **`POST /api/verify`** forwards to an LLM using **server-side secrets only**.

### LLM providers (priority for “Auto”)

| Order | Provider | Secret | Default model (server) |
|------|----------|--------|-------------------------|
| 1 | **Anthropic** | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| 2 | **Google Gemini** | `GEMINI_API_KEY` | `gemini-2.5-flash` (optional `GEMINI_MODEL`) |
| 3 | **OpenAI** | `OPENAI_API_KEY` | `gpt-4o-mini` |
| 4 | **Groq** (free tier, fast) | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |

If **no** keys are set, the Live demo shows a **setup banner** with links to obtain keys and the env var names. You only need **one** key for Auto to work; extra keys give fallback and manual provider choice.

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- A Cloudflare account
- At least one key from the table above

### Local development

```bash
npm install
cp .dev.vars.example .dev.vars
# Set at least one of: ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, GROQ_API_KEY
npm run dev
```

Open the URL Wrangler prints (often `http://localhost:8788`).

### Deploy to Cloudflare Pages

```bash
npm run deploy
```

**Secrets** (repeat for each provider you use):

```bash
npx wrangler pages secret put ANTHROPIC_API_KEY --project-name ai-hallucination-guard
npx wrangler pages secret put GEMINI_API_KEY --project-name ai-hallucination-guard
# … OPENAI_API_KEY, GROQ_API_KEY as needed
```

Or use the dashboard: **Workers & Pages** → your project → **Settings** → **Variables and Secrets** → **Encrypt** each key.

Never put API keys in client-side Pages environment variables — only in Functions secrets.

### Bring your own key (browser or workflows)

If you **don’t** set server secrets, you can still call `/api/verify` by passing credentials **per request** (not stored by the worker):

**JSON body** (same origin web UI does this):

```json
{
  "provider": "anthropic",
  "clientApiKey": "sk-ant-api03-...",
  "clientProvider": "anthropic",
  "system": "...",
  "messages": [{ "role": "user", "content": "Verify this text:\n\n..." }]
}
```

**Headers** (CI / scripts — avoids putting the secret in JSON logs if you prefer):

```bash
curl -sS "$ORIGIN/api/verify" \
  -H "Content-Type: application/json" \
  -H "X-LLM-API-Key: $ANTHROPIC_API_KEY" \
  -H "X-LLM-Provider: anthropic" \
  -d '{"provider":"anthropic","system":"You return JSON...","messages":[{"role":"user","content":"Verify:\n\nHello"}]}'
```

`clientProvider` / `X-LLM-Provider` must be one of: `anthropic`, `gemini`, `openai`, `groq`.

### Gemini quota / “limit: 0” / free tier / unknown model

Google may return **RESOURCE_EXHAUSTED** or messages like `free_tier_*_limit: 0` for a specific model. That is a **Google AI billing/quota** issue, not this app’s proxy. Mitigations:

- Set optional **`GEMINI_MODEL`** (plaintext variable — not a secret) to another model your Google project allows, e.g. `gemini-2.5-flash-lite`. Use `.dev.vars` locally; in Cloudflare Pages use **Settings → Variables and Secrets** (non-encrypted).
- Enable **billing** or wait/retry per Google’s message.
- Use **Auto** with keys for **Anthropic**, **OpenAI**, or **Groq** so Gemini is not selected first.

If you see **`models/… is not found for API version v1beta`**, Google has **renamed or retired** that model id for `generateContent`. Check the current list at [Gemini models](https://ai.google.dev/gemini-api/docs/models) and set **`GEMINI_MODEL`** accordingly.

### What was removed

Older standalone HTML demos were superseded by **`public/index.html`** (deleted): `hallucination_guard_*.html`, root `ai-hallucination-agent.html`.

### Hardening for real traffic

- Rate limiting / Bot Fight Mode on `/api/verify`
- Turnstile before verify (not wired here)
- Billing alerts on each LLM provider

---

## Unified demo UI (`public/index.html`)

- **Standard / Enhanced / Severity** modes (prompt-shaped verification).
- **Provider** dropdown: Auto or force Anthropic / Gemini / OpenAI / Groq (options gray out if that key is missing).

Illustrative Python names in the docs (`hallucination_guard`, `GuardAgent`) are a **future** library shape; this repo ships the Pages UI + proxy today.
