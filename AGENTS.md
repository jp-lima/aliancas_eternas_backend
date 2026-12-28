# AGENTS.md

Express + Prisma 7 (PostgreSQL/Supabase) backend for the "Alianças Eternas" ecommerce.

## Rules

- response messages from the endpoints must always be in Brazilian Portuguese
- IF you are the agent `build` never create tests (unit, integration, e2e) or test scripts in this repository — do not add new test files; only run existing tests if asked.

## Commands

- `npm run dev` — start API with `node --watch src/server.js`
- `npm run start` — start API
- `npm install` — roda `postinstall` (`prisma generate`) e gera o Prisma Client automaticamente
- `npm run db:generate` — regenerate Prisma Client into `src/generated/prisma` (gitignored)
- `npm run db:push` — sync schema to the live DB with `prisma db push` (current workflow)
- `npm run db:migrate` — run `prisma migrate dev` (requires live Supabase DB)
  - Gotcha: the current Supabase DB was created via `db push` and has **no `_prisma_migrations` history**, so `prisma migrate dev` wants to reset the `public` schema. Use `npm run db:push` for additive schema changes until a baseline migration is created; never accept the reset on the live DB.
- `npm run db:studio` — open Prisma Studio
- `npm test` — run unit + integration tests (Vitest)
- `npm run test:unit` — unit tests (`tests/unit`)
- `npm run test:integration` — integration tests (`tests/integration`, SQLite)
- `npm run test:watch` — Vitest watch mode
- `npx prisma validate` / `npx prisma format` — schema checks, work without a DB

There is no linter or typecheck script.

## Prisma / generated client gotchas

- **Run `npm run db:generate` after any `prisma/schema.prisma` change and after a fresh clone.** `src/generated/` is gitignored.
- Prisma 7 setup: `prisma/schema.prisma` intentionally has **no `url`** in `datasource db`. The URL comes from `SUPABASE_CONNECTION_STRING`, read by `prisma.config.js` for CLI commands and by `@prisma/adapter-pg` in `src/lib/prisma.js` at runtime. Keep both in sync; do not add `url = env(...)` to the schema.
- `src/lib/prisma.js` imports the client from `../generated/prisma/client.ts` (with `.ts` extension). All regular source files are plain ESM JavaScript with `.js` relative imports (project uses `"type": "module"` and Node >= 22.18).
- Schema convention: PascalCase singular models (`Product`, `Order`, `OrderItem`, `CartItem`), camelCase Prisma fields mapped via `@map` to snake_case/Portuguese DB columns (`nome`, `preco`, `created_at`, `password_hashed`), and `@@map` to snake_case plural tables.
- Domain rules encoded in schema: products keep `Product.active` (default `true`) for availability/listing, `Product.pair` (default `false`) distinguishing pair rings, and optional non-unique `Product.sku`; sizes and stock live in `ProductSize` (numeric `size` in mm, `type` enum `FEMININO`/`MASCULINO`/`UNICO`, `stock`, unique `(productId, type, size)`, FK `onDelete: Cascade`), and `Product` has no `size`/`stock`/`weight`; `DELETE /admin/products/:id` is a **hard delete** (`ProductSize`/`ProductMedia` rows cascade); `ProductMedia` is unique per `(productId, position)` (positions `0–2`, max 3 per product); `Cart` is unique per user; `CartItem` has `createdAt` and unique `(cartId, productId)`, with `cart`/`product` cascade; `OrderItem` has `onDelete: Restrict` on `product`/`order` to preserve order history (a product referenced by an order cannot be hard-deleted); `OrderItem.materialChoice` is nullable and the PRATA-only rule is expected to be enforced in Zod, not the DB.

## Environment

- All env vars are validated at startup by Zod in `src/config/env.js`; the app exits if any required var is missing. Copy `.env.example` to `.env`.
- Required: `SUPABASE_CONNECTION_STRING`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_ACCESS_SECRET` (min 32 chars), `FRONTEND_URL` (frontend origin for CORS + Origin check), `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET`, `BACKEND_PUBLIC_URL` (public API URL used in `notification_url`); optional/defaulted: `SUPABASE_STORAGE_BUCKET` (`storage`), `PORT` (`3000`), `NODE_ENV` (`development`), `ACCESS_TOKEN_TTL_MINUTES` (`15`), `REFRESH_TOKEN_TTL_DAYS` (`30`), `COOKIE_DOMAIN` (unset in localhost), `ORDER_TIMEOUT_JOB_SCHEDULE` (`*/10 * * * *`).
- `src/lib/supabase.js` uses the service-role key server-side; never expose it to clients. Supabase Storage helpers are in `src/lib/storage.js`.

## Auth

- Custom auth (credentials + Postgres/Prisma), no Supabase Auth. Passwords hashed with `argon2` (argon2id defaults); never return `passwordHashed` (use `publicUserSelect` / `toPublicUser`).
- Tokens: access = JWT HS256 (`jose`) in httpOnly cookie `access_token` (path `/`, 15 min); refresh = opaque 32-byte token, stored only as SHA-256 in `refresh_tokens`, httpOnly cookie `refresh_token` (path `/auth`, 30 days). Cookies are `SameSite=Lax` and `Secure` in production.
- Refresh rotates on every use (transactional claim + new row). Reuse of a revoked token revokes all refresh tokens of that user. Logout revokes the current token and is idempotent (`204`). Frontend must do single-flight refresh to avoid false reuse detection.
- No CSRF token: protection is `SameSite=Lax` + `requireTrustedOrigin` middleware (Origin/Referer check on unsafe methods, applied at router level, **not** globally so webhooks are exempt) + JSON-only mutations. This requires frontend and API to be same-site.
- Routes under `/auth`: `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`. Rate limits: 20 req/15min for register/login, 60 req/15min for refresh.
- Middlewares: `requireAuth` (sets `req.user = { id, role }`), `requireRole(...roles)`, `validateBody(schema)`, `requireTrustedOrigin`, `authLimiter`/`refreshLimiter`. Protected routes should mount `requireAuth` and, for state-changing cookie-auth routes, `requireTrustedOrigin`.

## Admin Products

- Routes under `/admin/products` (all require `requireTrustedOrigin`, `requireAuth`, `requireRole('ADMIN')`): `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` (hard delete: deletes the product row, media rows cascade; `204`, or `404` if not found).
- `POST` and `PATCH` are **`multipart/form-data` only** (other Content-Type → `415 "Tipo de conteúdo não suportado"`). There are no separate media endpoints; media is managed in the same request.
- Fields: `name`, `slug` (auto from name on create when omitted; stable unless sent), `sku` (optional/nullable, non-unique, `""` → `null`), `description`, `price`, `material` (only `PRATA`, `MOEDA_ANTIGA_BANHO_OURO_18K`, `ACO_INOXIDAVEL`), `occasion` (array, min 1, unique), `pair` (boolean, default `false`; `false` allows only `UNICO` sizes, `true` requires `FEMININO` and `MASCULINO` and forbids `UNICO`), `engravingAvailable`, `active` (PATCH only), `sizes` (JSON array field `[{ "type": "UNICO", "size": 16, "stock": 3 }]`, required with min 1 on create; PATCH syncs by `(type, size)`, updating stock, creating new and deleting absent sizes when sent).
- Decimal fields (`price`, `size`) accept numeric strings and are stored with 2 decimals; responses return them as fixed 2-decimal strings. Product responses expose `pair` and `sizes: [{ id, type, size, stock }]` ordered by `size` and no longer expose `size`/`stock`/`weight`.
- Media: `files` (up to 3/request, 5 MB each, `image/jpeg|png|webp`) + `positions` (single text field with a JSON array of ints `0–2`, e.g. `[0,2]`; paired by index with `files`, unique per request, max 3 per product by slot uniqueness). On `PATCH`: occupied position is replaced (old DB row + old Storage file removed), empty position is added, positions absent are untouched; `removePositions` (single text field with JSON array e.g. `[1]`, PATCH only) removes media (empty slot is no-op); same position in `positions` and `removePositions` → `400`.
- Storage path `products/{productId}/{uuid}.{ext}`; `ProductMedia.imageUrl` stores `getPublicUrl(path)` (bucket assumed public for reading); delete old objects after commit using `storagePathFromPublicUrl` (best-effort). Upload failures clean up newly uploaded files and leave DB unchanged. Conflict on media slot → `409 "Conflito ao atualizar mídia, tente novamente"`.
- List query: `page`, `limit` (1–100, default 20), `search` (name/slug/sku, insensitive), `material`, `occasion`, `active`; ordered by `createdAt desc`.
- Product write schemas coerce multipart strings via helpers (`formNumber`, `formInt`, `formBoolean` strict `"true"/"false"`, `formArray` for `occasion`, JSON-array parsing for `positions`/`removePositions`), and `parseMediaRequest` validates `files × positions × removePositions` before service.

## Catalog

- Public routes (no auth, no cookies, no Origin requirement): `GET /catalog` (list active products) and `GET /catalog/:slug` (active product detail).
- List query: `page`, `limit` (1–100, default 20), `search` (name/description, case-insensitive, requires Postgres `mode: 'insensitive'`), `material`, `occasion`; only `active: true`; ordered by `createdAt desc`.
- Responses: `{ data, meta }` for list and `{ product }` for detail; catalog shape (`toCatalogProduct`) excludes internal `sku` and `active`; `price`/`size`/`weight` are fixed 2-decimal strings; `media` ordered by `position`.
- Inactive or nonexistent product detail → `404 "Produto não encontrado"`; invalid slug → `400` (Zod).

## Cart

- Routes under `/cart` require `requireAuth`; mutations also go through `requireTrustedOrigin`. Only logged-in users; guest cart stays in the frontend. Each user has at most one `Cart` (`Cart.userId @unique`).
- `CartItem` no longer is unique by `(cartId, productId)`: the same product can have multiple lines with different selected `ProductSize` combinations via `CartItemSize` (unique `(cartItemId, productSizeId)`). Same product + same selected sizes sums quantity.
- `GET /cart`: returns `{ cart: ... }`; if the user has no cart, returns `{ cart: {} }` (does not create a row). Items ordered by `CartItem.createdAt asc`. Each item has `id`, `productId`, `quantity`, `unitPrice`, `subtotal`, `available` (active product, valid size selection for `Product.pair`, and every selected size `stock >= quantity`), `createdAt`, selected `sizes: [{ id, type, size, stock }]`, and `product` in catalog shape (`toCatalogProduct`). `totalItems` = sum of quantities; `totalPrice` = sum of all items (including `available: false`); decimals are 2-place strings.
- `POST /cart/items` body JSON (`requireJson` → `415` otherwise): solitary `{ productId, sizeId, quantity }` (size must be `UNICO`) or pair `{ productId, femaleSizeId, maleSizeId, quantity }` (one `FEMININO` and one `MASCULINO`; `quantity` is number of pairs). Creates the cart lazily; same product+selection sums `quantity`; always returns `200 { cart }`. Nonexistent/inactive product → `404 "Produto não encontrado"`; invalid selection → `400`; insufficient stock in any selected size → `409 "Estoque insuficiente"`.
- `PATCH /cart/items/:itemId` body JSON `{ quantity }`: absolute quantity (`>= 1`); item must exist (`404 "Item não encontrado no carrinho"`); inactive product → `404 "Produto não encontrado"`; invalid selection → `409 "Produto indisponível"`; over stock → `409`.
- `DELETE /cart/items/:itemId`: removes item, `204`, or `404` if item/cart missing.
- `DELETE /cart`: deletes the user's `Cart` (items cascade), `204`, or `404 "Carrinho não encontrado"` if none.
- Cart does not store price snapshot; prices come from current `Product`. Hard-deleting a product removes its `CartItem` via cascade. `materialChoice`/engraving stay on `OrderItem` at checkout.
- `src/middlewares/json.js` provides `requireJson` (applied to cart `POST`/`PATCH`).

## Orders / Checkout / Mercado Pago

- Status flow: `OrderStatus` has `PEDIDO`, `N_PAGO`, `PAGO`, `ENVIADO`, `ENTREGUE`, `CANCELADO`, `REEMBOLSADO`. Stock classes: reserved = `PEDIDO`/`PAGO`/`ENVIADO`/`ENTREGUE` (already debited); released = `N_PAGO`/`CANCELADO`/`REEMBOLSADO` (already returned).
- `Order` fields: `totalPrice` includes `shippingPrice`; `shippingPrice` default `0`; `mercadoPagoPreferenceId`/`mercadoPagoPaymentId`; `@@index([status, createdAt])`. `OrderItem` stores snapshot (`productName`, `unitPrice`, `quantity`, `materialChoice`, `engraving*`) and selected sizes via `OrderItemSize` (`productSizeId`, `type`, `size` snapshot; `productSizeId` FK `Restrict`, unique `(orderItemId, type)`).
- `POST /checkout` (user): `requireTrustedOrigin`, `requireAuth`, `requireJson`, JSON body validated by `checkoutSchema`; body items must match cart lines by `cartItemId` exactly (set equality, no duplicates). Server computes price and shipping (`calculateShipping` mock returns `"0.00"`, no shipping cost). Validates active product (`409 "Produto indisponível"`), valid size selection, and stock of every selected `ProductSize` (`409 "Estoque insuficiente"`), creates MP Checkout Pro preference (with `order.id` as external reference) before the transaction, then in one transaction debits each selected `ProductSize` stock conditionally, creates `Order` + `OrderItem`s + `OrderItemSize`s, saves `mercadoPagoPreferenceId` and deletes the user's `Cart`. Response `201 { order, initPoint }`. MP failure → `502` with cart/stock unchanged.
- `GET /orders`, `GET /orders/:id` (user): only own orders; `404` for other user's/nonexistent order; query `page`, `limit`, `status`; `createdAt desc`; public order shape excludes user/internal MP ids; order items include selected `sizes: [{ type, size }]`; decimals are 2-place strings.
- `GET /admin/orders`, `GET /admin/orders/:id`, `PATCH /admin/orders/:id/status` (admin): router uses `requireTrustedOrigin`, `requireAuth`, `requireRole('ADMIN')`; list filters `page`, `limit`, `status`, `userId`, `createdFrom`/`createdTo` (`YYYY-MM-DD`); admin order includes `user { id, name, email }`. `PATCH` requires JSON, accepts any `OrderStatus`; same status is no-op; stock is adjusted by status class per selected `OrderItemSize` in a conditional transaction; admin may force negative stock. Missing order → `404`.
- `POST /webhooks/mercado-pago` (public, no auth/Origin/requireJson): validates `x-signature` via `validateWebhookSignature` (`WebhookSignatureValidator`, secret `MERCADO_PAGO_WEBHOOK_SECRET`, `dataId = query['data.id'] ?? body.data.id`); invalid → `401`. Ignores non-`payment` types (`200`). Fetches real payment via `getPayment` (never trusts body status; MP lookup error → `500`). Saves `mercadoPagoPaymentId`; transitions: `approved` → `PAGO` (set `paidAt` if null and `paymentMethod` from MP, allowed from `PEDIDO`/`N_PAGO`, idempotent in `PAGO`), `cancelled` → `CANCELADO`, `refunded`/`charged_back` → `REEMBOLSADO` (from `PAGO`/`ENVIADO`/`ENTREGUE`), `pending`/`in_process`/`authorized`/`in_mediation`/`rejected` unchanged. Unknown order / missing `external_reference` → `200`; transitions are idempotent and adjust stock only on status class change.
- `mercado-pago.service.js` is the only external MP boundary (`createPreference`, `getPayment`, `validateWebhookSignature`); SDK client is lazy and the shipping item is omitted when `shippingPrice` is zero. Tests mock this module.
- Timeout job (`src/jobs/order-timeout.job.js`): `runOrderTimeoutJob(now?)` scans `PEDIDO` orders with `createdAt < now - 1h`, moves each to `N_PAGO` (returns stock) via `changeOrderStatus(..., { allowedFrom: ['PEDIDO'] })`; `startOrderTimeoutJob`/`stopOrderTimeoutJob` use `node-cron` with `ORDER_TIMEOUT_JOB_SCHEDULE` and are wired in `src/server.js` startup/shutdown.

## Structure

- `src/server.js` — HTTP listener + graceful shutdown + start/stop do job de expiração
- `src/app.js` — Express app, CORS, cookie parser, JSON, `/health` and `/health/db` routes, `/auth`, `/catalog`, `/cart`, `/checkout`, `/orders`, `/admin/orders`, `/admin/products` and `/webhooks` routers; errors are JSON; `ZodError` maps to 400; 500 hides internal message
- `src/config/env.js` — env schema; `src/config/zod.js` — locale `pt-BR` do Zod (importe `z` dele para mensagens de validação em português)
- `src/lib/` — Prisma client, Supabase client, storage helpers (`storagePathFromPublicUrl`), `password.js`, `tokens.js`, `cookies.js`, `http-error.js`
- `src/middlewares/` — `validate.js` (`validateBody`, `validateQuery`, `validateParams`), `auth.js`, `origin.js`, `rate-limit.js`, `upload.js` (`requireMultipart`, `uploadImages` with multer), `json.js` (`requireJson`)
- `src/modules/auth/` — `auth.routes.js`, `auth.controller.js`, `auth.service.js`, `auth.schemas.js`
- `src/modules/cart/` — `cart.routes.js`, `cart.controller.js`, `cart.service.js`, `cart.schemas.js`
- `src/modules/catalog/` — `catalog.routes.js`, `catalog.controller.js`, `catalog.service.js`, `catalog.schemas.js`
- `src/modules/orders/` — `order.routes.js` (`checkoutRouter` + `orderRouter`), `admin-order.routes.js`, `order.controller.js`, `admin-order.controller.js`, `order.service.js`, `order.schemas.js`, `mercado-pago.service.js`
- `src/modules/webhooks/` — `webhook.routes.js`, `webhook.controller.js`
- `src/jobs/` — `order-timeout.job.js`
- `src/modules/products/` — `product.routes.js`, `product.controller.js`, `product.service.js`, `product-media.service.js`, `product.schemas.js`
- `src/utils/` — `public-user.js`, `public-product.js` (`toPublicProduct` admin + `toCatalogProduct`), `public-cart.js` (`toPublicCart` + `cartInclude`), `public-order.js` (`toPublicOrder` + `toAdminOrder`), `slug.js`
- `docs/auth-plan.md`, `docs/admin-products-plan.md`, `docs/cart-plan.md`, `docs/checkout-plan.md`, `docs/checkout-implementation-plan.md`, `docs/tasks.md`, `docs/bugs/` — plans, checklist and bug notes
- Existing tests: Vitest + Supertest in `tests/` (`tests/unit`, `tests/integration`, SQLite schema `prisma/schema.test.prisma`); do not create new tests (see Rules)
