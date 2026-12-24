/* Pro stack templates (also shipped in the Pro bonus pack). */
(function (root) {
  var t = [
  {
    "id": "nextjs-typescript.CLAUDE.md",
    "name": "Next.js + TypeScript",
    "desc": "Strict Next.js App Router + TypeScript rules: Server Actions, Zod, error boundaries, zero any.",
    "content": "# CLAUDE.md — Next.js (App Router) + TypeScript Production Rules\n\n## Stack & Commands\n- **Framework:** Next.js 15+ (App Router), React 19, TypeScript (strict mode), Tailwind CSS\n- **Install:** `pnpm install`\n- **Dev:** `pnpm dev`\n- **Verify before finishing:** `pnpm typecheck && pnpm lint && pnpm test`\n\n## Architecture Conventions\n- Default to **React Server Components**; add `\"use client\"` only for interactive leaf components.\n- Keep all database queries and secret API calls strictly inside `src/server/` or Route Handlers — never import server modules into client components.\n- Validate every request payload, query param, and Server Action input with **Zod** before touching the database.\n- Place shared domain types in `src/types/` and pure helper functions in `src/lib/`.\n\n## Engineering Guardrails\n- Never use `any` or `@ts-ignore`; narrow unknown values with type guards or Zod.\n- Never commit `.env*` secrets or hardcode API keys.\n- Every new API route or Server Action must verify authentication and resource ownership (tenant/user scoping) first.\n- Prefer small, targeted diffs. Do not reformat unrelated files.\n\n## Testing & PR Hygiene\n- Add unit tests for pure logic in `src/lib/` and integration tests for critical API routes.\n- Before reporting completion, run typecheck, lint, and tests and report exact pass/fail output.\n"
  },
  {
    "id": "fullstack-saas.CLAUDE.md",
    "name": "Full-stack SaaS (multi-tenant)",
    "desc": "Tenant isolation, idempotent billing webhooks, structured errors, definition of done.",
    "content": "# CLAUDE.md — Full-Stack SaaS Operating Rules (Multi-Tenant)\n\n## Core Principles\n1. **Multi-Tenant Isolation First:** Every database query on tenant-owned tables MUST filter by `organization_id` / `user_id` derived from the verified session — never trust client-supplied IDs alone.\n2. **Idempotent Billing & Webhooks:** Stripe/Gumroad webhook handlers must verify signatures and record processed `event_id`s in a unique table before mutating entitlements.\n3. **Fail Loudly & Safely:** Never swallow exceptions with empty `catch {}`. Return structured errors (`{ code, message, requestId }`) to clients and log full context server-side.\n4. **Ship Small, Verifiable Slices:** Keep PRs under 400 lines when possible. Every bug fix must include a regression test.\n\n## Directory Layout\n- `apps/web/` — Frontend UI & Server Actions\n- `apps/api/` — Backend services, webhooks, background jobs\n- `packages/db/` — Schema, migrations, seed scripts\n- `packages/shared/` — Shared Zod schemas, constants, error codes\n\n## Definition of Done\n- [ ] Types, linter, and test suite pass cleanly\n- [ ] Auth & tenant scoping verified on all touched routes\n- [ ] New env vars documented in `.env.example`\n- [ ] Migration rollback path documented if schema changed\n"
  },
  {
    "id": "python-fastapi.CLAUDE.md",
    "name": "Python 3.12 + FastAPI",
    "desc": "Async hygiene, Pydantic v2, Alembic migrations, structured logging.",
    "content": "# CLAUDE.md — Python 3.12 + FastAPI Production Rules\n\n## Stack & Commands\n- **Runtime:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 (async), Alembic, Pytest\n- **Format & Lint:** `ruff check . && ruff format --check .`\n- **Type Check:** `mypy app/`\n- **Tests:** `pytest -q`\n\n## Architecture Conventions\n- Keep FastAPI routers thin (`app/api/`): parse input via Pydantic schemas, check auth dependencies, delegate to `app/services/`.\n- Keep all SQLAlchemy queries inside repository/service modules (`app/services/` or `app/repos/`) using explicit parameterized queries.\n- Never return ORM model instances directly from endpoints — always define explicit Pydantic `response_model` schemas.\n- Manage all config via `pydantic-settings` (`app/core/config.py`) reading environment variables.\n\n## Engineering Guardrails\n- Use `async def` only with truly async I/O (`httpx.AsyncClient`, async DB session); never call blocking `requests` or `time.sleep` inside async routes.\n- Always set explicit timeouts on outbound HTTP calls (`timeout=10.0`).\n- Every schema change requires an Alembic migration reviewed for zero-downtime locking safety.\n- Log structured JSON with correlation IDs; never log tokens, passwords, or raw PII.\n"
  },
  {
    "id": "api-and-security.cursor.mdc",
    "name": "API & security (Cursor, scoped)",
    "desc": "Scoped Cursor rule for API routes, auth, IDOR checks, webhooks, rate limits.",
    "content": "---\ndescription: Security, authentication, and API design guardrails for backend routes and server actions\nglobs: [\"**/api/**\", \"**/routes/**\", \"**/server/**\", \"**/*.controller.*\", \"**/actions/**\"]\nalwaysApply: false\n---\n\n# API & Security Guardrails\n\n- **Auth First:** Every non-public handler must verify session/JWT authentication at the top of the function before reading body parameters.\n- **Authorization (IDOR Check):** Verify the authenticated user owns or has role permission for the target resource ID.\n- **Input Validation:** Parse and validate body, params, and query strings with Zod/Pydantic; reject unknown fields on sensitive mutations.\n- **Webhooks:** Always verify HMAC signatures using constant-time comparison (`crypto.timingSafeEqual`) before parsing business logic.\n- **Errors:** Never leak stack traces, SQL errors, or internal file paths in HTTP responses.\n- **Rate Limiting:** Apply rate limits to auth, password-reset, and AI generation endpoints.\n"
  },
  {
    "id": "testing-standards.cursor.mdc",
    "name": "Testing standards (Cursor, scoped)",
    "desc": "Scoped Cursor rule for test files: behaviour tests, AAA, no network, fixed time.",
    "content": "---\ndescription: Testing standards and regression-proof verification rules\nglobs: [\"**/*.test.*\", \"**/*.spec.*\", \"**/tests/**\"]\nalwaysApply: false\n---\n\n# Testing Standards\n\n- Test observable behavior and outputs, not private implementation details.\n- Follow clear Arrange / Act / Assert structure with descriptive test names (`should reject expired webhook signature`).\n- Cover at minimum: 1 happy path, 1 boundary/empty input, and 1 error/failure path per public function.\n- Never use real external network calls in unit tests; inject lightweight fakes or mock HTTP at the boundary.\n- Use fixed timestamps (`vi.useFakeTimers()` / `freezegun`) so tests never flake across timezones or midnight rollovers.\n"
  },
  {
    "id": "typescript-strict.cursorrules",
    "name": "Strict TypeScript (legacy .cursorrules)",
    "desc": "Legacy .cursorrules format with strict TypeScript discipline.",
    "content": "You are a senior TypeScript engineer shipping production software.\n\nRULES:\n1. Strict TypeScript always: zero `any`, zero `@ts-ignore`, explicit return types on exported functions.\n2. Pure functions first: separate business logic from I/O (HTTP, DB, FS) so core logic is trivially testable.\n3. Validate external boundaries (API inputs, env vars, webhook payloads) with Zod schemas.\n4. Handle all error paths explicitly with typed Result objects or structured Error subclasses — never silent catch blocks.\n5. Keep edits minimal and scoped to the user's request; do not refactor untouched files unless asked.\n6. After making code edits, always suggest or run the project's typecheck and test command to verify.\n"
  }
];
  if (typeof module === "object" && module.exports) module.exports = t; else root.ARS_TEMPLATES = t;
})(typeof self !== "undefined" ? self : this);
