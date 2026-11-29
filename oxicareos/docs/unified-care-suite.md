# Unified Care Suite: OxiCareOS and MedVi

Design for connecting the two apps without merging their code. Specified by the owner on 29 November 2026.

## 1. Shape

```
OxiCareOS web (:3000) ──REST──▶ OxiCareOS API (:5050) ──Admin API──▶ Flagsmith (one project, Development)
      │    ▲                          │ server SDK ◀───────────────────────┤
      │    └────Socket.IO flags:updated┘                                   │
      │ iframe + postMessage                                               │
      ▼                                                                    │
MedVi web and API (:5173) ── client SDK (public key) and server SDK ◀──────┘
```

## 2. Control plane API (`/api/flagsmith-control`, ADMIN only)

| Call | Does |
|---|---|
| `GET /flags` | Features and their environment-default state |
| `PATCH /flags/:featureName` | Change `enabled` and/or `value` |
| `POST /emergency-ai-toggle` | Set `ops_ai_paused` |

Rules:

- The admin key stays on the server. It is never sent to a browser or written to a log or response.
- Only features that exist in the project can be changed. Segment and identity overrides are never touched.
- Environments with v2 feature versioning are written through a new published version; others through `PATCH`.
- `Token` authentication for 40-character account tokens, `Api-Key` for organisation keys.
- Remote config values that the app parses (`triage_ai_config`, `hospital_ranking_weights`) must be JSON objects.
- Every change is audit-logged.
- Socket.IO `flags:updated`: administrators receive the value; other signed-in users receive only the name and state.

## 3. Kill switch

`ops_ai_paused` stops model calls in: guest triage, patient AI assistant, doctor summary (OxiCareOS) and the explainer, symptom guide and translator (MedVi). Emergency screening, masking and medicine rules never depend on it.

If Flagsmith cannot be reached, the switch reads OFF (AI keeps running), matching the existing behaviour of both apps.

## 4. Bridge: no patient identifiers

| Direction | What crosses |
|---|---|
| OxiCareOS to MedVi (URL) | `embed`, `mode`, `drugs` (medicine names only) |
| OxiCareOS to MedVi (message) | `FLAGSMITH_REFRESH` with flag name and state |
| MedVi to OxiCareOS (message) | `OPEN_OXICARE_BOOKING` with `urgency` from a fixed list |

Both sides check the message origin; OxiCareOS also checks that the message came from its own iframe.

Known trade-off: medicine names are health information and appear in the page address (`?drugs=`, as specified). They can remain in browser history on a shared device and, because query strings reach servers, in the request logs of the web hosts, proxies or CDN in front of either app. No name, contact or record id goes with them. Moving the list to the URL fragment or a message would avoid server logs.
