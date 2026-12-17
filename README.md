# SpecForge (stages 1–4: Idea → Model → Interview → Conflicts)

SpecForge turns a product idea into an authorization specification that is traced to OWASP ASVS 5.0, the OWASP API Security Top 10 (2023), CWE and NIST SP 800-53 Rev. 5. This repository implements the first four stages from the SDS (§7 architecture):

1. **Idea**: the user describes the product. Claude (or the offline heuristic extractor) proposes a domain model.
2. **Model**: the user edits roles, entities, ownership, actions and sensitive fields. Validation issues must be fixed before the model can be confirmed.
3. **Interview**: deterministic, tiered questions generated from the confirmed model and the rule catalogue. Every answer derives decisions for role × entity × action cells.
   When every question is settled the interview shows **the full picture**: every role against every record (View, Edit, Create, Delete), sensitive actions, and per-cell overrides.
4. **Conflicts**: answers that contradict each other or the security rules (cross-organisation access, self-approval, privilege escalation, editing more than you can see, mass assignment), each with a suggested fix and a "Fix it" link back to the question.

5. **Spec** and 6. **Verify (preview)**: for the three reviewed sample projects, the authorization SRS, the deny-by-default JSON policy, the build prompt and the access tests the policy implies. A new idea stops at Conflicts in this release.

## Architecture

```
packages/core   Pure TypeScript domain core: catalogue (JSON, validated on load), model
                validation, interview builder, decision derivation, review matrix. No I/O.
apps/server     Node 20+/Express 5 API, PostgreSQL (plain SQL migrations), sessions,
                owner-scoped project storage, Claude gateway with offline fallback.
apps/web        React 19 + Vite SPA (hash routing), served by the API in production.
e2e             Playwright end-to-end script with screenshots.
```

The core is deterministic: Claude is only used to *propose* a domain model and to *explain* a question in plain words. It never answers questions or recommends a decision, and every Claude output is re-validated with zod before use. If Claude is unavailable or returns anything invalid, the server falls back to the heuristic extractor.

## Running locally

Requirements: Node 20+, PostgreSQL 14+.

```bash
cp .env.example .env          # set DATABASE_URL, SESSION_SECRET, optionally ANTHROPIC_API_KEY
npm install                   # .npmrc sets legacy-peer-deps
npm run build
npm run migrate
cd apps/server && node dist/server.js     # http://localhost:8080
```

Development with hot reload: `npm run dev:server` and `npm run dev:web` (Vite on :5173, proxies `/api` to :8080).

Docker (written but not yet tested): `docker compose up --build`.

### Static demo on Vercel

`vercel.json` builds a browser-only version (`npm run build:static`, output `apps/web/dist`). In that build the same deterministic core runs in the browser and projects are saved in the browser's localStorage, with a demo user signed in automatically and Claude off. It shows a "Browser demo" badge in the header. In Vercel, import the repo with the Root Directory left as the repo root and no other settings. The full app with accounts, PostgreSQL and Claude needs the Node server (above), which Vercel's static hosting does not run.

### Claude

Set `ANTHROPIC_API_KEY` (or sign in with `ant auth login`) to enable the Claude decomposer. The model defaults to `claude-opus-5-5` (`CLAUDE_MODEL` overrides it). Requests use structured JSON output and server-side refusal fallbacks (`fallbacks: "default"`). Without credentials, the app runs fully on the offline extractor and three built-in samples (Rentdesk, Agency, Clinic).

## Tests

```bash
npm test            # core (34) + server API/LLM (29). server tests use TEST_DATABASE_URL (default postgres://specforge:specforge@localhost:5432/specforge_test)
npm run test:e2e    # Playwright, needs the server running on :8080 and Chrome
```

Last run: core 34/34, server 29/29, e2e 34/34 (both the server build and the browser-only build).

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health, /api/meta, /api/catalogue | status, versions, rule catalogue |
| POST | /api/auth/register, /login, /logout; GET /me | session auth |
| GET/POST | /api/projects | list / create |
| GET/PATCH/DELETE | /api/projects/:id | read / rename+settings / delete |
| POST | /api/projects/:id/decompose | `{mode: claude\|offline\|sample}` |
| PUT | /api/projects/:id/model; POST /model/confirm | edit / confirm model |
| GET | /api/projects/:id/interview | questions, progress, gate |
| PUT/DELETE | /api/projects/:id/answers/:qid | `{value}` or `{deferred:true}` |
| POST | /api/projects/:id/explain/:qid | plain-language explanation |
| GET | /api/projects/:id/review; PUT /overrides/:cell | matrix and overrides |
| GET | /api/projects/:id/export, /audit | decisions JSON, audit trail |

## Security notes

- Passwords hashed with scrypt; sessions are random tokens stored as SHA-256 hashes, sent in an HttpOnly, SameSite=Strict cookie.
- State-changing requests require the `x-specforge: 1` header (CSRF defence).
- Every project query is scoped to the owner; another user's project returns 404 (BOLA tests included).
- zod strict schemas reject unknown fields (mass assignment); answers are stored with `source='user'` enforced by a CHECK constraint.
- helmet CSP, JSON body limit 100 kB, login rate limiting, audit events for every change.

## Standards mapping

See `SpecForge-Question-Mapping.pdf` in the project's defence-docs folder for the question-by-question mapping to OWASP and NIST. The catalogue itself is `packages/core/src/catalogue.json`.
