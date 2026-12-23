# Tasks — Auth (register, login, refresh, logout)

Baseado em `docs/auth-plan.md`. Status: **implementado e testado manualmente**.

> Nota de banco: o Supabase atual não tem histórico de migrations (`_prisma_migrations` inexistente), então `prisma migrate dev` pediria reset do schema `public`. O model `RefreshToken` foi aplicado com `npx prisma db push` (script `npm run db:push`), preservando os dados. Criar baseline de migrations fica como tarefa futura, se desejado.

## 0. Decisões assumidas

- Base das rotas: `/auth` (register, login, refresh, logout, me).
- Registro faz auto-login (seta cookies no `201`).
- `GET /auth/me` incluído.
- Access: JWT HS256 15 min; refresh: opaco 30 dias, hash SHA-256 no banco, rotação + detecção de reuso.
- Sem CSRF token: `SameSite=Lax` + `requireTrustedOrigin` + JSON.
- Frontend e API same-site.

## 1. Dependências

- [x] Instalar `argon2`, `jose`, `cookie-parser`, `cors`, `express-rate-limit`
- [x] Conferir que `package.json` e `package-lock.json` foram atualizados

## 2. Prisma

- [x] Adicionar model `RefreshToken` em `prisma/schema.prisma` (`id`, `userId`, `tokenHash @unique`, `expiresAt`, `revokedAt?`, `createdAt`, índices `userId`/`expiresAt`, `@@map("refresh_tokens")`)
- [x] Adicionar relação `refreshTokens RefreshToken[]` em `User`
- [x] Validar schema (`npx prisma validate`)
- [x] Aplicar schema no banco (`npx prisma db push` — substitui `migrate dev` por falta de histórico de migrations; ver nota acima)
- [x] Regenerar client (`npm run db:generate`)

## 3. Ambiente

- [x] `src/config/env.js`: adicionar `JWT_ACCESS_SECRET` (`min(32)`), `ACCESS_TOKEN_TTL_MINUTES` (default 15), `REFRESH_TOKEN_TTL_DAYS` (default 30), `FRONTEND_URL` (`z.url()`), `COOKIE_DOMAIN` (opcional)
- [x] `.env.example`: documentar as novas variáveis
- [x] `.env` local: adicionar `JWT_ACCESS_SECRET` (>= 32 chars), `FRONTEND_URL` etc.

## 4. Libs (`src/lib/`)

- [x] `password.js`: `hashPassword` (argon2id default) e `verifyPassword` (retorna `false` em erro de digest)
- [x] `tokens.js`:
  - [x] `signAccessToken(user)` — HS256, `sub`, `role`, `iss`, `aud`, `iat`, `exp`
  - [x] `verifyAccessToken(token)` — valida assinatura, `iss`, `aud`; retorna `null` em falha
  - [x] `generateRefreshToken()` — 32 bytes `base64url`
  - [x] `hashRefreshToken(token)` — SHA-256 hex
- [x] `cookies.js`: constantes dos cookies, `setAuthCookies`, `clearAuthCookies` (opções iguais no clear: `path`, `sameSite`, `secure`, `domain`)
- [x] `http-error.js`: `HttpError(status, message)`

## 5. Middlewares (`src/middlewares/`)

- [x] `validate.js`: `validateBody(schema)` substituindo `req.body` pelo resultado do parse
- [x] `auth.js`:
  - [x] `requireAuth` — lê `access_token`, verifica JWT, seta `req.user = { id, role }`; falha → `401 { error: "Não autorizado" }`
  - [x] `requireRole(...roles)` — `403 { error: "Acesso negado" }` quando role não permitida
- [x] `origin.js`: `requireTrustedOrigin` — ignora GET/HEAD/OPTIONS; valida `Origin` (fallback `Referer`) contra `FRONTEND_URL` e origem da API; falha → `403 { error: "Origem inválida" }`
- [x] `rate-limit.js`: `authLimiter` (20 req / 15 min) e `refreshLimiter` (60 req / 15 min), resposta JSON `429`

## 6. Módulo Auth (`src/modules/auth/`)

- [x] `auth.schemas.js`:
  - [x] `registerSchema` — `name` 2–100, `email` (`z.email()`, trim + lowercase), `password` 8–128, opcionais `gender`, `birthday` (`z.iso.date()`), `phone`, `cpf`; sem `role`
  - [x] `loginSchema` — `email`, `password`
- [x] `src/utils/public-user.js`: `publicUserSelect` + `toPublicUser` (sem `passwordHashed`, `birthday` em `YYYY-MM-DD`)
- [x] `auth.service.js`:
  - [x] `register(input)` — normaliza email, hash argon2, cria user; `P2002` → `409 Email já está em uso`
  - [x] `login(email, password)` — verify argon2; falha → `401 Email ou senha inválidos`
  - [x] `issueSession(user)` — cria refresh no banco + assina access; retorna `{ user, accessToken, refreshToken }`
  - [x] `rotateRefreshToken(raw)` — valida hash/expiração/revogação; reuso revoga todos os tokens do user; transação atômica revoga antigo + cria novo; access com role atual do banco
  - [x] `logout(raw)` — revoga token se existir, sem lançar erro
  - [x] `getUserById(id)` — para `/auth/me`
- [x] `auth.controller.js`: handlers `register`, `login`, `refresh`, `logout`, `me`; seta/limpa cookies; respostas conforme contrato
- [x] `auth.routes.js`:
  - [x] `router.use(requireTrustedOrigin)`
  - [x] `POST /register` (`authLimiter`, `validateBody`, controller)
  - [x] `POST /login` (`authLimiter`, `validateBody`, controller)
  - [x] `POST /refresh` (`refreshLimiter`, controller)
  - [x] `POST /logout` (controller)
  - [x] `GET /me` (`requireAuth`, controller)

## 7. App (`src/app.js`)

- [x] `app.set('trust proxy', 1)` em produção
- [x] `app.use(cors({ origin: env.FRONTEND_URL, credentials: true }))`
- [x] `app.use(cookieParser())`
- [x] Montar `app.use('/auth', authRouter)` antes do 404
- [x] Revisar error handler: 500 sem vazar `err.message`

## 8. Testes manuais

- [x] `POST /auth/register` → `201`, `Set-Cookie` de access + refresh, user sem `passwordHashed`
- [x] `POST /auth/register` com email repetido → `409`
- [x] `POST /auth/register` com body inválido → `400` + issues
- [x] `POST /auth/register` com `"role": "ADMIN"` → user continua `USER`
- [x] `POST /auth/login` senha errada / email inexistente → `401` genérico
- [x] `POST /auth/login` correto → `200` + cookies
- [x] `GET /auth/me` com cookie → `200`; sem cookie → `401`
- [x] `POST /auth/refresh` → `200` + cookies novos; token antigo revogado
- [x] Reusar refresh token antigo → `401` e todas as sessões do user revogadas
- [x] `POST /auth/logout` → `204` + cookies limpos; `/auth/me` e `/auth/refresh` depois → `401`
- [x] `POST /auth/refresh` sem cookie → `401` + cookies limpos
- [x] `POST /auth/logout` sem cookie → `204`
- [x] POST em `/auth/login` com `Origin` inválida → `403`
- [x] POST em `/auth/login` sem `Origin` → `403`; com `Referer` válido → `200`
- [x] Exceder rate limit em login → `429`

## 9. Documentação

- [x] Atualizar `AGENTS.md` com novas envs, dependências, estrutura e fluxo de auth
- [x] Revisar `docs/auth-plan.md` e `docs/tasks.md` (nota sobre `db push` em vez de `migrate dev`)

## 10. Fora de escopo (não fazer agora)

- [ ] Recuperação/troca de senha, verificação de email, 2FA, OAuth
- [ ] Seed/criação de admin
- [ ] Endpoints de cart/orders/admin
- [ ] Job de limpeza de refresh tokens expirados
- [ ] Webhook de pagamento
- [ ] Baseline de migrations Prisma / adotar `prisma migrate` no futuro
