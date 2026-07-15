# Admin Intelligence Copilot

Optional, admin-only assistant. Core Production Tracker tracking does **not** depend on Ollama.

## Topology

```text
Admin browser → Next.js (apps/web on this server)
                  → /api/admin/assistant/*  (admin session only)
                  → lib/assistant (RAG + tools + anomalies + faithfulness)
                  → existing analytics builders → PostgreSQL
                  → Ollama at http://127.0.0.1:11434 (narration only)
```

- Browsers never talk to Ollama.
- Numbers come from tools that wrap admin analytics builders — never from the model.
- Analyze anomalies are **code rules** over tool facts — reproducible with Ollama offline.

## Phase status

| Phase | Scope | Status |
|-------|--------|--------|
| **0** | Ollama host, models, allowlist | Done |
| **1** | Docs knowledge assistant | Done |
| **2** | Live analytics tools + numeric faithfulness | Done |
| **3** | Analyze mode (anomalies + caveats + deep links) | **Shipped** |
| **4–6** | Uploads / reports / vision | Deferred |

## Enable

```env
ASSISTANT_ENABLED=true
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_CHAT_MODEL=qwen3:8b
OLLAMA_EMBED_MODEL=qwen3-embedding:0.6b
```

Restart Next.js. The drawer passes page `workDate` / `shiftId` into tools.

**Speed defaults:** live/analyze answers skip Ollama and return tool facts immediately (`ASSISTANT_NARRATE_TOOLS=false`). Docs still use the chat model. Tools run in parallel.

## Modes

| Mode | Trigger | Behavior |
|------|---------|----------|
| Docs (`ask`) | “what does folder mean…” | RAG over allowlisted docs |
| Metrics | “how many…”, mode=`metrics` | Tools → facts table |
| Analyze | “analyze / what’s wrong / attention…”, mode=`analyze` | Overview+issues+agent packet → code anomalies → contract caveats → deep links |

## Accuracy

1. Tools call the same builders/filters as admin APIs.
2. `facts[]` are server-authored; UI shows them as the source of truth.
3. Numeric faithfulness on any narration.
4. Unavailable metrics refused (never estimated).
5. Anomalies only reference existing fact values (no invented thresholds beyond fixed code rules).
6. Caveats come from `ANALYTICS_METRIC_CONTRACTS` + tool limitations.
7. Deep links only to real `/admin/*` routes with the same filters.

## Tests

```bash
pnpm --filter @production-tracker/web test -- src/lib/assistant
```
