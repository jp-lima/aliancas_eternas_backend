# AGENTS.md

Express + Prisma 7 (PostgreSQL/Supabase) backend for the "Alianças Eternas" ecommerce.

## Rules

- response messages from the endpoints must always be in Brazilian Portuguese

## Commands

- `npm run dev` — start API with `node --watch src/server.js`
- `npm run start` — start API
- `npm run db:generate` — regenerate Prisma Client into `src/generated/prisma` (gitignored)
- `npm run db:push` — sync schema to the live DB with `prisma db push` (current workflow)
- `npm run db:migrate` — run `prisma migrate dev` (requires live Supabase DB)
  - Gotcha: the current Supabase DB was created via `db push` and has **no `_prisma_migrations` history**, so `prisma migrate dev` wants to reset the `public` schema. Use `npm run db:push` for additive schema changes until a baseline migration is created; never accept the reset on the live DB.
- `npm run db:studio` — open Prisma Studio
- `npx prisma validate` / `npx prisma format` — schema checks, work without a DB

There is currently no test suite, linter, or typecheck script.

## Prisma / generated client gotchas

- **Run `npm run db:generate` after any `prisma/schema.prisma` change and after a fresh clone.** `src/generated/` is gitignored.
- Prisma 7 setup: `prisma/schema.prisma` intentionally has **no `url`** in `datasource db`. The URL comes from `SUPABASE_CONNECTION_STRING`, read by `prisma.config.js` for CLI commands and by `@prisma/adapter-pg` in `src/lib/prisma.js` at runtime. Keep both in sync; do not add `url = env(...)` to the schema.
- `src/lib/prisma.js` imports the client from `../generated/prisma/client.ts` (with `.ts` extension). All regular source files are plain ESM JavaScript with `.js` relative imports (project uses `"type": "module"` and Node >= 22.18).
- Schema convention: PascalCase singular models (`Product`, `Order`, `OrderItem`, `CartItem`), camelCase Prisma fields mapped via `@map` to snake_case/Portuguese DB columns (`nome`, `preco`, `created_at`, `password_hashed`), and `@@map` to snake_case plural tables.
- Domain rules encoded in schema: products use soft delete (`Product.active`, default `true`); `OrderItem` has `onDelete: Restrict` on `product`/`order` to preserve order history; `OrderItem.materialChoice` is nullable and the PRATA-only rule is expected to be enforced in Zod, not the DB.

## Environment

- All env vars are validated at startup by Zod in `src/config/env.js`; the app exits if any required var is missing. Copy `.env.example` to `.env`.
- Required: `SUPABASE_CONNECTION_STRING`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_ACCESS_SECRET` (min 32 chars), `FRONTEND_URL` (frontend origin for CORS + Origin check); optional/defaulted: `SUPABASE_STORAGE_BUCKET` (`storage`), `PORT` (`3000`), `NODE_ENV` (`development`), `ACCESS_TOKEN_TTL_MINUTES` (`15`), `REFRESH_TOKEN_TTL_DAYS` (`30`), `COOKIE_DOMAIN` (unset in localhost).
- `src/lib/supabase.js` uses the service-role key server-side; never expose it to clients. Supabase Storage helpers are in `src/lib/storage.js`.

## Auth

- Custom auth (credentials + Postgres/Prisma), no Supabase Auth. Passwords hashed with `argon2` (argon2id defaults); never return `passwordHashed` (use `publicUserSelect` / `toPublicUser`).
- Tokens: access = JWT HS256 (`jose`) in httpOnly cookie `access_token` (path `/`, 15 min); refresh = opaque 32-byte token, stored only as SHA-256 in `refresh_tokens`, httpOnly cookie `refresh_token` (path `/auth`, 30 days). Cookies are `SameSite=Lax` and `Secure` in production.
- Refresh rotates on every use (transactional claim + new row). Reuse of a revoked token revokes all refresh tokens of that user. Logout revokes the current token and is idempotent (`204`). Frontend must do single-flight refresh to avoid false reuse detection.
- No CSRF token: protection is `SameSite=Lax` + `requireTrustedOrigin` middleware (Origin/Referer check on unsafe methods, applied at router level, **not** globally so webhooks are exempt) + JSON-only mutations. This requires frontend and API to be same-site.
- Routes under `/auth`: `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`. Rate limits: 20 req/15min for register/login, 60 req/15min for refresh.
- Middlewares: `requireAuth` (sets `req.user = { id, role }`), `requireRole(...roles)`, `validateBody(schema)`, `requireTrustedOrigin`, `authLimiter`/`refreshLimiter`. Protected routes should mount `requireAuth` and, for state-changing cookie-auth routes, `requireTrustedOrigin`.

## Structure

- `src/server.js` — HTTP listener + graceful shutdown
- `src/app.js` — Express app, CORS, cookie parser, JSON, `/health` and `/health/db` routes, `/auth` router; errors are JSON; `ZodError` maps to 400; 500 hides internal message
- `src/config/env.js` — env schema; `src/config/zod.js` — locale `pt-BR` do Zod (importe `z` dele para mensagens de validação em português)
- `src/lib/` — Prisma client, Supabase client, storage helpers, `password.js`, `tokens.js`, `cookies.js`, `http-error.js`
- `src/middlewares/` — `validate.js`, `auth.js`, `origin.js`, `rate-limit.js`
- `src/modules/auth/` — `auth.routes.js`, `auth.controller.js`, `auth.service.js`, `auth.schemas.js`
- `src/utils/public-user.js` — safe user select/shape
- `docs/auth-plan.md`, `docs/tasks.md` — auth plan and checklist
