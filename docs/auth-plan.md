# Plano de Auth — register, login, refresh, logout

Base: contexto do vault (`Projetos/Aliancas eternas/index.md`), `prisma/schema.prisma`, `src/app.js`, `src/config/env.js` e `AGENTS.md`.

Objetivo: implementar autenticação própria (credenciais no Postgres via Prisma) usando **cookies http-only**, **middlewares** e **sem CSRF token**. O Supabase continua apenas para Storage; não usamos Supabase Auth.

---

## 1. Decisões de arquitetura

### Tokens

| Token   | Formato                                      | Onde vive                                                | TTL           | Observação                                                                      |
| ------- | -------------------------------------------- | -------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------- |
| Access  | JWT HS256 (`jose`)                           | Cookie `access_token` http-only                          | 15 min (env)  | Stateless. Payload mínimo: `sub` (user id), `role`, `iat`, `exp`, `iss`, `aud`. |
| Refresh | String aleatória opaca (32 bytes, base64url) | Cookie `refresh_token` http-only + hash SHA-256 no banco | 30 dias (env) | Só o hash é salvo (`refresh_tokens.token_hash`). Rotacionado a cada refresh.    |

- Access em JWT para o `requireAuth` não consultar o banco a cada requisição.
- Refresh opaco + hash no banco para permitir **revogação real** (logout) e **rotação com detecção de reuso**.
- `role` vai no access token; mudança de role reflete no próximo refresh/login (máx. 15 min de defasagem).

### Cookies

```
access_token:  httpOnly, secure (prod), sameSite=lax, path=/,     maxAge=15min
refresh_token: httpOnly, secure (prod), sameSite=lax, path=/auth, maxAge=30d
```

- `path=/auth` no refresh: ele só é enviado para `/auth/*` (refresh e logout).
- `secure` apenas quando `NODE_ENV === 'production'`.
- `COOKIE_DOMAIN` opcional (não setar em localhost).
- `clearCookie` sempre com as mesmas opções (`path`, `sameSite`, `secure`, `domain`) do `cookie`.
- Frontend precisa usar `fetch(..., { credentials: 'include' })` (ou `withCredentials` no axios).

### CSRF sem token (requisito do usuário)

Sem CSRF token, a proteção fica em três camadas:

1. **SameSite=Lax** nos dois cookies: POST/PUT/PATCH/DELETE cross-site não enviam cookie.
2. **Middleware `requireTrustedOrigin`**: em métodos não seguros (POST/PUT/PATCH/DELETE) valida `Origin` (fallback `Referer`) contra `FRONTEND_URL` e contra a própria origem da API. Sem header ou origem estranha → `403`. Aplicado nos routers que usam cookie auth — **não global**, para não bloquear o webhook de pagamento (server-to-server, sem Origin).
3. **JSON apenas**: `express.json()` + rejeitar mutações que não sejam `application/json` (form HTML não consegue forjar esse content-type).

Restrição importante: com `SameSite=Lax` e sem CSRF token, frontend e API precisam ser **same-site** (mesmo domínio ou subdomínios, ex.: `app.dominio.com` + `api.dominio.com`; `localhost:5173` + `localhost:3000` é same-site). Se um dia forem domínios diferentes, será necessário `SameSite=None; Secure` + CSRF token ou enviar access token via header `Authorization`.

### Senha

- `argon2` (argon2id, defaults da lib) para hash e verify.
- `password_hashed` já existe no schema.
- Nunca retornar `passwordHashed` (usar `select` explícito/`toPublicUser`).
- `POST /auth/register` **não aceita `role`**: Zod remove chaves desconhecidas e o default do banco é `USER`. Admin inicial é definido manualmente no banco (fora do escopo).

### Rate limit

- `express-rate-limit` em `register`/`login` (ex.: 20 req / 15 min por IP) e em `refresh` (ex.: 60 req / 15 min por IP), retornando `429 { error: 'Muitas requisições' }`.
- Se houver proxy reverso, configurar `app.set('trust proxy', 1)` (ver observação do express-rate-limit sobre trust proxy).

### Dependências novas

```
npm install argon2 jose cookie-parser cors express-rate-limit
```

- `argon2` — hash/verify de senha.
- `jose` — assinar/verificar JWT HS256 (`SignJWT`, `jwtVerify`).
- `cookie-parser` — popular `req.cookies` no Express 5.
- `cors` — liberar `FRONTEND_URL` com `credentials: true` (se frontend em outra origem same-site).
- `express-rate-limit` — rate limit em auth.
- `node:crypto` (built-in) — gerar refresh token e SHA-256.

### Prisma

Adicionar enum? Não precisa. Apenas o model:

```prisma
model RefreshToken {
  id        String    @id @default(uuid())
  userId    String    @map("user_id")
  tokenHash String    @unique @map("token_hash")
  expiresAt DateTime  @map("expires_at")
  revokedAt DateTime? @map("revoked_at")
  createdAt DateTime  @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
  @@map("refresh_tokens")
}
```

E em `User`: `refreshTokens RefreshToken[]`.

- Migration: `npx prisma migrate dev --name add_refresh_tokens` (exige banco vivo).
  - **Nota pós-implementação:** o banco Supabase atual não tem `_prisma_migrations`, então `migrate dev` pedia reset. Foi usado `npx prisma db push` para aplicar o model sem perder dados; `npm run db:push` adicionado ao `package.json`.
- Depois: `npm run db:generate`.

### Novas variáveis de ambiente (`src/config/env.js` + `.env.example`)

| Var                        | Schema                               | Default     | Uso                              |
| -------------------------- | ------------------------------------ | ----------- | -------------------------------- |
| `JWT_ACCESS_SECRET`        | `z.string().min(32)`                 | obrigatória | Assinatura HS256 do access token |
| `ACCESS_TOKEN_TTL_MINUTES` | `z.coerce.number().int().positive()` | `15`        | TTL do access                    |
| `REFRESH_TOKEN_TTL_DAYS`   | `z.coerce.number().int().positive()` | `30`        | TTL do refresh (cookie + banco)  |
| `FRONTEND_URL`             | `z.url()`                            | obrigatória | CORS + validação de Origin       |
| `COOKIE_DOMAIN`            | `z.string().min(1).optional()`       | —           | Domínio do cookie em produção    |

---

## 2. Endpoints e contratos

Base: `/auth`. Todas as respostas são JSON (exceto `204`). Erros seguem o padrão já existente em `src/app.js`: `{ "error": "..." }` e, para Zod, `{ "error": "Erro de validação", "issues": [...] }` (mensagens em pt-BR via `src/config/zod.js`).

### `PublicUser` (shape de resposta)

```json
{
  "id": "uuid",
  "email": "maria@example.com",
  "name": "Maria",
  "gender": null,
  "birthday": "1995-08-20",
  "phone": null,
  "cpf": null,
  "role": "USER",
  "createdAt": "2026-12-23T12:00:00.000Z",
  "updatedAt": "2026-12-23T12:00:00.000Z"
}
```

`birthday` serializado como `YYYY-MM-DD`. Nunca inclui `passwordHashed`.

### `POST /auth/register`

Request body (JSON):

```json
{
  "name": "Maria",
  "email": "maria@example.com",
  "password": "senha-forte-123",
  "gender": "F",
  "birthday": "1995-08-20",
  "phone": "11999999999"
}
```

Validação Zod:

- `name`: string trim, 2–100
- `email`: `z.email()` (top-level Zod 4), trim + lowercase
- `password`: string 8–128 (mínimo; pode exigir letra + número se quiser)
- `gender`, `phone`, `cpf`: opcionais/nullable, limites de tamanho
- `birthday`: `z.iso.date()` opcional (formato `YYYY-MM-DD`; converter para `Date` no service)
- `role` e outros campos desconhecidos são removidos pelo Zod (default `USER`).

Comportamento: hash da senha com argon2 → cria user → emite sessão (cria refresh token no banco + assina access) → seta cookies. Auto-login após registro.

Respostas:

- `201` `{ "user": PublicUser }` + `Set-Cookie` (access + refresh)
- `400` validação
- `409` `{ "error": "Email já está em uso" }` (catch Prisma `P2002`)
- `429` rate limit

### `POST /auth/login`

Request body:

```json
{ "email": "maria@example.com", "password": "senha-forte-123" }
```

Validação: `email` (`z.email()`, lowercase), `password` min 1 max 128.

Comportamento: busca user por email → `argon2.verify` → se qualquer um falhar, `401 { "error": "Email ou senha inválidos" }` (mensagem genérica, evita enumeração; opcionalmente rodar um verify "dummy" quando o email não existe para uniformizar tempo). Sucesso: cria refresh token no banco, seta cookies.

Respostas:

- `200` `{ "user": PublicUser }` + `Set-Cookie`
- `400` validação
- `401` credenciais inválidas
- `429`

### `POST /auth/refresh`

Request: sem body. Lê o cookie `refresh_token`.

Comportamento:

1. Sem cookie → limpa cookies e `401`.
2. `hashRefreshToken(raw)` (SHA-256) → busca no banco (include user).
3. Não encontrado, expirado (`expiresAt <= now`) ou revogado → se revogado, **reuso detectado**: revoga todos os refresh tokens ativos do usuário; limpa cookies; `401`.
4. Válido → em transação: marca o atual como `revokedAt = now`, cria novo refresh token, assina novo access JWT com `sub`/`role` atuais do user → seta os dois cookies → `200 { "user": PublicUser }`.

Respostas:

- `200` `{ "user": PublicUser }` + novos `Set-Cookie`
- `401` token ausente/inválido/expirado/revogado (cookies são limpos)
- `429`

> **Concorrência no frontend:** chamadas paralelas que recebam `401` e disparem dois `refresh` ao mesmo tempo fazem o segundo parecer reuso e derrubam a sessão inteira. O frontend deve usar **single-flight refresh** (uma promise compartilhada para o refresh e retry único da requisição original). Alternativa futura: janela de graça de alguns segundos para token recém-rotacionado.

### `POST /auth/logout`

Request: sem body. Lê `refresh_token` se existir.

Comportamento: se houver cookie, revoga a linha correspondente (`revokedAt = now`); **sempre** limpa `access_token` e `refresh_token`; `204` (idempotente, nunca retorna 401).

Respostas:

- `204` (sem body)

### `GET /auth/me` (recomendado, além dos 4 pedidos)

Usa `requireAuth`. Busca user por `req.user.id` no banco e retorna `200 { "user": PublicUser }`. Serve para o frontend hidratar sessão/role sem depender do payload do JWT.

Respostas:

- `200` `{ "user": PublicUser }`
- `401` sem token/access inválido/expirado (frontend então chama `/auth/refresh`)
- `401` se o user não existir mais

---

## 3. Fluxos completos

### Registro

```
POST /auth/register
  → validateBody(registerSchema)
  → authLimiter
  → authService.register (argon2.hash → prisma.user.create)
  → authService.issueSession (refresh aleatório → sha256 → prisma.refreshToken.create; sign access JWT)
  → res.cookie(access) + res.cookie(refresh)
  → 201 { user }
```

### Login

```
POST /auth/login
  → validateBody(loginSchema)
  → authLimiter
  → authService.login (find user + argon2.verify; erro genérico 401)
  → issueSession → cookies
  → 200 { user }
```

### Requisição autenticada (ex.: futuras rotas de cart/orders/admin)

```
Request com Cookie: access_token=...
  → requireAuth (jwtVerify: assinatura + exp + iss + aud)
  → req.user = { id: payload.sub, role: payload.role }
  → requireRole('ADMIN') (quando for rota admin)
  → controller
Se access expirado (401):
  → frontend faz POST /auth/refresh (single-flight, credentials: include)
  → recebe novos cookies (access + refresh rotacionado)
  → retenta a requisição original UMA vez
  → se refresh também falhar (401) → estado deslogado / redireciona login
```

### Refresh

```
POST /auth/refresh (cookie refresh_token, path=/auth)
  → hash SHA-256 → busca RefreshToken (include user)
  → ausente/inexistente/expirado → clear cookies, 401
  → revokedAt != null → reuso: revoga todos os tokens do user, clear cookies, 401
  → válido → transaction(revoga antigo, cria novo) + novo access JWT
  → set cookies → 200 { user }
```

### Logout

```
POST /auth/logout (cookie refresh_token)
  → se existir: hash → marca revokedAt
  → clear access_token + refresh_token
  → 204
```

### Boot do frontend

```
App carrega → (opcional) chama GET /auth/me
  → 200: sessão ativa
  → 401: chama POST /auth/refresh uma vez
       → 200: sessão restaurada
       → 401: deslogado
```

---

## 4. Middlewares

### Já existentes (em `src/app.js`)

| Middleware       | Onde       | Comportamento                                    |
| ---------------- | ---------- | ------------------------------------------------ |
| `express.json()` | global     | parseia JSON                                     |
| 404 handler      | após rotas | `404 { error: 'Não encontrado' }`                |
| error handler    | final      | `ZodError` → `400`; demais → `err.status ?? 500` |

### Novos

| Middleware                                              | Arquivo                         | Aplicação                                                                                           | Comportamento / falha                                                                                                                                             |
| ------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cookieParser()`                                        | `src/app.js` (global)           | todas as rotas                                                                                      | popula `req.cookies`                                                                                                                                              |
| `cors({ origin: env.FRONTEND_URL, credentials: true })` | `src/app.js` (global)           | todas as rotas                                                                                      | libera frontend same-site; se não houver frontend em outra origem, pode ficar condicional                                                                         |
| `validateBody(schema)`                                  | `src/middlewares/validate.js`   | rotas com body                                                                                      | `req.body = schema.parse(req.body)`; `ZodError` cai no handler global → `400`                                                                                     |
| `requireAuth`                                           | `src/middlewares/auth.js`       | rotas protegidas (`GET /auth/me` e futuras)                                                         | lê `req.cookies.access_token`; `jwtVerify` (secret, `iss`, `aud`); sucesso → `req.user = { id, role }`; falha → `401 { error: 'Não autorizado' }`                   |
| `requireRole(...roles)`                                 | `src/middlewares/auth.js`       | rotas admin futuras (CRUD de produtos)                                                              | assume `requireAuth` antes; `403 { error: 'Acesso negado' }` se role fora da lista                                                                                    |
| `requireTrustedOrigin`                                  | `src/middlewares/origin.js`     | routers com cookie auth (auth router e futuras rotas de user/cart/orders/admin); **não** no webhook | ignora GET/HEAD/OPTIONS; valida `Origin` (fallback `Referer`) contra `FRONTEND_URL` e origem da própria API; ausente/estranho → `403 { error: 'Origem inválida' }` |
| `authLimiter`                                           | `src/middlewares/rate-limit.js` | `POST /auth/register`, `POST /auth/login`                                                           | 20 req / 15 min / IP; excedeu → `429 { error: 'Muitas requisições' }`                                                                                              |
| `refreshLimiter`                                        | `src/middlewares/rate-limit.js` | `POST /auth/refresh`                                                                                | 60 req / 15 min / IP; excedeu → `429`                                                                                                                             |

Observações:

- Express 5 encaminha rejeições de handlers `async` para o error handler automaticamente; não precisa de `asyncHandler`.
- `trust proxy`: adicionar `app.set('trust proxy', 1)` quando rodar atrás de proxy/load balancer (necessário para `secure` cookie e IP correto no rate limit).
- O error handler atual expõe `err.message` em 500; opcionalmente trocar a mensagem de 500 por genérica em produção.

---

## 5. Arquivos e estrutura

### Novos

```
docs/
  auth-plan.md                    # este plano

src/lib/
  password.js                     # hashPassword, verifyPassword (argon2)
  tokens.js                       # signAccessToken, verifyAccessToken, generateRefreshToken, hashRefreshToken
  cookies.js                      # setAuthCookies, clearAuthCookies, constantes dos cookies
  http-error.js                   # class HttpError extends Error { status }

src/middlewares/
  validate.js                     # validateBody(schema)
  auth.js                         # requireAuth, requireRole
  origin.js                       # requireTrustedOrigin
  rate-limit.js                   # authLimiter, refreshLimiter

src/modules/auth/
  auth.schemas.js                 # registerSchema, loginSchema (Zod)
  auth.service.js                 # register, login, issueSession, rotateRefreshToken, logout, getUserById
  auth.controller.js              # handlers HTTP; set/clear cookies; respostas
  auth.routes.js                  # Router com as 5 rotas + middlewares

src/utils/
  public-user.js                  # publicUserSelect + toPublicUser (birthday YYYY-MM-DD, sem passwordHashed)
```

### Editados

```
prisma/schema.prisma               # + model RefreshToken + relação em User
src/config/env.js                  # + JWT_ACCESS_SECRET, ACCESS_TOKEN_TTL_MINUTES, REFRESH_TOKEN_TTL_DAYS, FRONTEND_URL, COOKIE_DOMAIN
src/app.js                         # + cors, cookieParser, trust proxy, app.use('/auth', authRouter)
.env.example                       # + novas variáveis
package.json / package-lock.json   # + dependências
AGENTS.md                          # atualizar comandos/estrutura após implementar (opcional)
```

### Detalhamento das responsabilidades

- **`tokens.js`**: `SignJWT` com `setProtectedHeader({ alg: 'HS256', typ: 'JWT' })`, `setSubject(user.id)`, `setIssuer('aliancas-eternas')`, `setAudience('aliancas-eternas-web')`, `setIssuedAt()`, `setExpirationTime(...)`, `sign(secret)`; `jwtVerify(token, secret, { issuer, audience })` retornando `null` em qualquer erro. `generateRefreshToken` usa `randomBytes(32).toString('base64url')`; `hashRefreshToken` usa `createHash('sha256')`.
- **`cookies.js`**: opções comuns (`httpOnly: true`, `secure: env.NODE_ENV === 'production'`, `sameSite: 'lax'`, `domain: env.COOKIE_DOMAIN`); `access` com `path: '/'` e `maxAge` em ms; `refresh` com `path: '/auth'` e `maxAge` de `REFRESH_TOKEN_TTL_DAYS`.
- **`auth.service.js`**:
  - `register(input)`: normaliza email, hash, cria user; catch `P2002` → `HttpError(409, 'Email já está em uso')`.
  - `login(email, password)`: find + verify; falha → `HttpError(401, 'Email ou senha inválidos')`.
  - `issueSession(user)`: gera refresh, salva hash + `expiresAt`, assina access, retorna `{ user, accessToken, refreshToken }`.
  - `rotateRefreshToken(raw)`: lookup + validações + transação de rotação + reuso.
  - `logout(raw)`: revoga se existir (sem lançar erro).
  - `getUserById(id)`: para `/auth/me`.
- **`auth.controller.js`**: orquestra service + cookies; nunca monta user na mão (usa `toPublicUser`).
- **`auth.routes.js`**:
  ```js
  router.use(requireTrustedOrigin);
  router.post("/register", authLimiter, validateBody(registerSchema), register);
  router.post("/login", authLimiter, validateBody(loginSchema), login);
  router.post("/refresh", refreshLimiter, refresh);
  router.post("/logout", logout);
  router.get("/me", requireAuth, me);
  ```

---

## 6. Pontos de segurança / casos de borda

- **Auto-promoção a admin**: `role` nunca vem do body; Zod faz strip e o banco aplica default `USER`.
- **Enumeração de usuários**: login sempre `401` genérico; registro pode retornar `409` (necessário para UX).
- **Refresh token no banco**: apenas hash SHA-256; vazamento do banco não permite usar tokens.
- **Rotação + detecção de reuso**: token revogado reapresentado revoga todas as sessões do usuário.
- **Logout idempotente**: sempre `204` e cookies limpos.
- **CSRF**: sem token, conforme pedido; depende de SameSite=Lax + `requireTrustedOrigin` + JSON.
- **HTTPS em produção**: cookies `secure`; não funciona login em produção sobre HTTP.
- **Segredos**: `JWT_ACCESS_SECRET` só no `.env` (gitignored); rotacionar invalida access tokens ativos.
- **Logs**: nunca logar senha, access token ou refresh token.
- **Limpeza de tokens expirados**: não é obrigatória no MVP; pode ser um job futuro (`deleteMany` com `expiresAt < now` ou `revokedAt` antigo).
- **Sessões múltiplas**: cada login cria uma linha nova em `refresh_tokens`; logout revoga só a sessão atual. (Se quiser "logout de todos os dispositivos", usar `revokeAllUserTokens`.)
- **Express 5**: `req.query` é getter somente leitura; o validator atual só mexe em `req.body`, então sem problema.

---

## 7. Ordem de implementação

1. `npm install argon2 jose cookie-parser cors express-rate-limit`
2. `prisma/schema.prisma` (+ `RefreshToken`, relação em `User`) → aplicar no banco (`npx prisma db push`, ver nota da seção 1) → `npm run db:generate`
3. `src/config/env.js` + `.env.example` (novas vars)
4. `src/lib/password.js`, `src/lib/tokens.js`, `src/lib/cookies.js`, `src/lib/http-error.js`
5. `src/middlewares/validate.js`, `auth.js`, `origin.js`, `rate-limit.js`
6. `src/modules/auth/{auth.schemas,auth.service,auth.controller,auth.routes}.js` + `src/utils/public-user.js`
7. `src/app.js`: `trust proxy`, `cors`, `cookieParser`, montar `/auth`, ajustar error handler se necessário
8. Testes manuais (curl / REST client):
   - register → 201 + cookies; registro duplicado → 409
   - login errado → 401; login certo → 200 + cookies
   - `GET /auth/me` com cookie → 200; sem cookie → 401
   - refresh → 200 + cookies novos; refresh com token antigo (já rotacionado) → 401 e sessões revogadas
   - logout → 204; `/auth/me` → 401; refresh → 401
   - origin inválida em POST → 403
   - body inválido → 400
9. Atualizar `AGENTS.md` com novas envs, dependências e estrutura.

---

## 8. Fora de escopo (por enquanto)

- Recuperação/troca de senha, verificação de email, 2FA, OAuth.
- Seed/criação de admin (definir `role = 'ADMIN'` manualmente no banco).
- Endpoints de cart/orders/admin (vão reutilizar `requireAuth`, `requireRole`, `requireTrustedOrigin`).
- Job de limpeza de refresh tokens expirados.
- Webhook de pagamento (não passa por `requireTrustedOrigin`; terá validação própria de assinatura).
- CSRF token (explicitamente descartado pelo usuário; reevaluar se frontend e API ficarem em sites diferentes).
