# Plano de Testes — Autenticação (register, login, refresh, logout, me)

> Baseado na especificação: `docs/auth-plan.md`
> Complemento de contexto: `docs/tasks.md`, `AGENTS.md`
> Bugs conhecidos: nenhum registrado ainda (`docs/bugs/auth.md` será criado quando um defeito for encontrado)

---

## 1. Objetivo

Validar o contrato e as regras de negócio do fluxo de autenticação próprio:

- `POST /auth/register` (registro + auto-login)
- `POST /auth/login`
- `POST /auth/refresh` (rotação + detecção de reuso)
- `POST /auth/logout` (idempotente)
- `GET /auth/me` (rota protegida por `requireAuth`)
- Middlewares e helpers de segurança: cookies, tokens, senha, origin, rate limit, serialização pública de usuário

O foco é **encontrar erros**, não comprovar que o sistema funciona. Todo resultado esperado é derivado de `docs/auth-plan.md`, não da implementação atual.

**Fora de escopo nesta etapa:** recuperação/troca de senha, verificação de email, 2FA, OAuth, seed/criação de admin, rotas de cart/orders/admin, job de limpeza de refresh tokens expirados, webhook de pagamento e CSRF token (decisão explícita do projeto).

**Política para respostas de erro:** por regra do projeto (`AGENTS.md`), as mensagens de resposta devem estar em português do Brasil. Por decisão do responsável, os testes validam **apenas o status code** das respostas de erro, sem fixar o texto da mensagem (registro em `docs/bugs/auth.md` — OBS-01).

---

## 2. Filosofia aplicada

- Testar para encontrar erros, não para provar que funciona.
- Resultado esperado definido antes da execução, derivado da spec.
- Entradas inválidas e inesperadas têm o mesmo peso das válidas.
- Onde houver defeito, aumentar a cobertura na mesma região.
- Ambiente de testes isolado do ambiente de desenvolvimento (SQLite local descartável, `.env` bloqueado no setup).
- Cobertura de código não é métrica de qualidade; cada teste deve ser capaz de detectar uma implementação incorreta.

---

## 3. Escopo, análise de risco e priorização

### 3.1 Fronteira do domínio

| Área | Incluído | Risco |
| --- | --- | --- |
| Registro e validação de entrada | `registerSchema`, `POST /auth/register` | Alto |
| Login e não enumeração | `loginSchema`, `POST /auth/login` | Alto |
| Sessão access/refresh | emissão, cookies, hash no banco | Crítico |
| Rotação e reuso de refresh | `POST /auth/refresh` | Crítico |
| Logout e múltiplas sessões | `POST /auth/logout` | Alto |
| Rota autenticada | `GET /auth/me`, `requireAuth`, `requireRole` | Alto |
| Proteção CSRF/Origin | `requireTrustedOrigin`, CORS | Alto |
| Rate limit | `authLimiter`, `refreshLimiter` | Médio |
| Integridade do usuário público | `toPublicUser`, `publicUserSelect` | Alto |

### 3.2 Riscos identificados

| Risco | Impacto | Probabilidade | Classificação | Casos relacionados |
| --- | --- | --- | --- | --- |
| Vazamento de `passwordHashed` em respostas | Crítico | Média | Crítico | `AUTH-REGISTER-001/002`, `AUTH-LOGIN-001`, `AUTH-REFRESH-001`, `AUTH-ME-001`, `AUTH-USER-001` |
| Refresh token salvo em texto puro no banco | Crítico | Média | Crítico | `AUTH-REGISTER-001`, `AUTH-LOGIN-001`, `AUTH-REFRESH-001`, `AUTH-TOKEN-004` |
| Reuso de refresh token não revogar todas as sessões | Crítico | Média | Crítico | `AUTH-REFRESH-004`, `AUTH-REFRESH-005`, `AUTH-REFRESH-008` |
| Auto-promoção a ADMIN via body no registro | Crítico | Baixa | Crítico | `AUTH-REGISTER-004`, `AUTH-SCHEMA-001` |
| Access JWT aceitar assinatura/emissor/audiência/expirado inválidos | Alto | Média | Alto | `AUTH-TOKEN-002`, `AUTH-ME-003` |
| Cookies sem `httpOnly`, `SameSite` ou `Path` corretos; `Secure` ausente em produção | Alto | Média | Alto | `AUTH-COOKIE-001/002/003`, `AUTH-REGISTER-001`, `AUTH-REFRESH-001`, `AUTH-LOGOUT-001` |
| CSRF sem token: Origin/Referer ausente ou inválido aceito em mutações | Alto | Média | Alto | `AUTH-ORIGIN-001..006`, `AUTH-MW-003..006` |
| Enumeração de usuários no login (status/mensagem diferentes) | Médio | Média | Médio | `AUTH-LOGIN-003`, `AUTH-LOGIN-004` |
| Logout revogar sessão de outro dispositivo | Alto | Baixa | Alto | `AUTH-LOGOUT-004` |
| Rate limit ausente ou com mensagem/status incorretos | Médio | Média | Médio | `AUTH-RATE-001..003` |
| Concorrência no refresh deixar sessão parcialmente ativa | Alto | Baixa | Alto | `AUTH-REFRESH-008` |
| Divergência SQLite vs PostgreSQL (enum/role, datas) mascarar defeito | Médio | Média | Médio | Todos os de integração; atenção ao `role` como string no schema de teste |
| Normalização de email divergente entre registro e login | Médio | Média | Médio | `AUTH-REGISTER-003`, `AUTH-LOGIN-002`, `AUTH-SCHEMA-003`, `AUTH-SCHEMA-008` |

### 3.3 Estratégia de priorização

1. **Crítico/Alto primeiro:** fluxo de sessão (register/login/refresh/logout/me), segurança de tokens/senha/cookies, Origin e autorização.
2. **Médio:** validações de schemas, limites de campos, rate limit, CORS.
3. **Baixo:** mensagens de erro não especificadas, detalhes de payload não contratuais.

---

## 4. Estratégia: Unitário vs Integração

| Tipo | O que cobre | Quando usar | Exemplos neste plano |
| --- | --- | --- | --- |
| **Unitário** | Funções puras, schemas, formatação, geração/validação de tokens e middlewares com `req/res` simulados | Sem banco, sem HTTP real e sem rede | `AUTH-SCHEMA-*`, `AUTH-TOKEN-*`, `AUTH-PASS-*`, `AUTH-USER-*`, `AUTH-COOKIE-*`, `AUTH-MW-*` |
| **Integração** | Fluxo HTTP completo: rota → middleware → controller → service → Prisma → SQLite; cookies e headers reais via Supertest | Persistência, contratos HTTP, Set-Cookie, transações, rate limit e Origin aplicados às rotas | `AUTH-REGISTER-*`, `AUTH-LOGIN-*`, `AUTH-REFRESH-*`, `AUTH-LOGOUT-*`, `AUTH-ME-*`, `AUTH-ORIGIN-*`, `AUTH-RATE-*` |

### 4.1 Regras de separação

- **Não** testar com mock a lógica que deveria ser testada (ex.: mockar `authService` em teste de integração de rota).
- Testes unitários não importam `src/app.js` nem o client Prisma.
- Testes de integração usam o banco SQLite real de teste; nunca usam o banco de desenvolvimento/Supabase.
- Cada teste de integração é independente: o setup limpa `refresh_tokens` e `users` antes de cada teste.
- Rate limit tem estado em memória: casos de rate limit ficam em arquivos dedicados (ou resetam módulos) para não contaminar os demais.
- Fixtures são criadas no próprio teste ou em `beforeEach`, pois o cleanup global roda antes de cada teste.
- Para verificar cookies e sessões, usar `request.agent(app)` quando o cenário depender do cookie jar do cliente; para inspecionar/repassar cookies manualmente, ler `res.headers['set-cookie']`.

---

## 5. Ambiente de testes configurado

```text
vitest.config.js                      # projects unit e integration; globals: true; environment: node
prisma/schema.test.prisma             # subset SQLite (User, RefreshToken); Role como String
prisma/config.test.ts                 # config Prisma CLI do banco de teste
tests/
  support/env.js                      # envs de teste; DOTENV_CONFIG_PATH -> os.devNull
  unit/
    setup.js                          # aplica env isolado
    .gitkeep
  integration/
    global-setup.js                   # gera client e aplica schema no SQLite descartável
    setup.js                          # aplica env, limpa tabelas antes de cada teste, desconecta ao final
    test-database.js                  # caminho/URL do test.db
    helpers/prisma.js                 # PrismaClient + adapter better-sqlite3
    .tmp/test.db                      # gerado e gitignored
  generated/prisma/                   # client de teste gerado e gitignored
```

- Runner: Vitest 5 (`npm test`, `npm run test:unit`, `npm run test:integration`).
- HTTP: Supertest.
- Banco: Prisma 7 + `@prisma/adapter-better-sqlite3` em arquivo SQLite local descartável.
- O plugin de `vitest.config.js` redireciona `src/lib/prisma.js` para o client SQLite durante testes, sem alterar implementação.
- Testes de integração rodam com `fileParallelism: false` (banco compartilhado por arquivo).
- Nenhuma API externa é usada no fluxo de auth; Supabase/Storage não participam destes testes.

---

## 6. Matriz de testes

### 6.1 Legenda

- **ID:** `<PREFIXO>-<OPERACAO>-<NNN>` com prefixo `AUTH`.
- **Tipo:** `Unit` ou `Integration`.
- **Caso:** nome/descrição do cenário.
- **Pré-condições:** estado necessário antes do teste.
- **Entrada:** dados, headers, cookies ou estado inicial.
- **Resultado esperado:** derivado da spec, definido antes da execução.
- **Regra validada:** referência à seção/contrato de `docs/auth-plan.md`.
- **Técnica:** particionamento de equivalência, valor-limite, tabela de decisão, transição de estados, concorrência, etc.
- **Risco / Observação:** prioridade e notas (inclui ambiguidades).

### 6.2 Testes unitários — Schemas (`AUTH-SCHEMA-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-SCHEMA-001** | Unit | Registro válido mínimo com campos opcionais omitidos | — | `{ name: "Maria", email: "maria@example.com", password: "senha-valida-123" }` | Parse OK; `role` não existe no resultado; campos opcionais ficam ausentes/`undefined` | §2 register validation | Particionamento válido | Alta |
| **AUTH-SCHEMA-002** | Unit | `name` faz trim e respeita limites 2–100 | — | `" A "`, `"AB"`, `"A".repeat(100)`, `"A".repeat(101)` | `" A "` → falha (1 após trim); `"AB"` → OK; 100 → OK; 101 → falha | §2 register: name trim 2–100 | Valor-limite | Média |
| **AUTH-SCHEMA-003** | Unit | `email` normaliza trim/lowercase e valida formato | — | `"  Maria@Example.COM  "`, `"invalido"`, `"a@b"` | Válido vira `"maria@example.com"`; inválidos falham | §2 register/login: email trim + lowercase | Particionamento + valor-limite | Média |
| **AUTH-SCHEMA-004** | Unit | Limites de `password` (registro 8–128; login 1–128) | — | registro: `"1234567"`, `"12345678"`, 128 chars, 129 chars; login: `""`, 128 chars, 129 chars | Registro: 7 falha, 8 OK, 128 OK, 129 falha; login: vazio falha, 128 OK, 129 falha | §2 register/login validation | Valor-limite | Média |
| **AUTH-SCHEMA-005** | Unit | `birthday` aceita `YYYY-MM-DD` e rejeita formatos inválidos | — | `"1995-08-20"`, `"20/08/1995"`, `"1995-8-20"`, `"data"` | Apenas `"1995-08-20"` passa | §2 register: z.iso.date() | Particionamento inválido | Média |
| **AUTH-SCHEMA-006** | Unit | Campos opcionais `gender`, `phone`, `cpf` aceitam string ou `null` e rejeitam tipo incorreto, respeitando limites 30/20/14 | — | `null`, `"F"`, `123`, `{}`, strings no limite e acima do limite | String dentro do limite e `null` passam; acima do limite (gender 31, phone 21, cpf 15) e tipos incorretos falham | §2 register: opcionais/nullable (AMB-02) | Valor-limite + tabela de decisão | Média |
| **AUTH-SCHEMA-007** | Unit | `role` e chaves desconhecidas são removidos pelo Zod | — | `{ ...válido, role: "ADMIN", isAdmin: true, extra: "x" }` | Resultado não contém `role`, `isAdmin` nem `extra` | §1/§2/§6 auto-promoção | Particionamento inválido/segurança | Crítica |
| **AUTH-SCHEMA-008** | Unit | Login válido normaliza email e rejeita campos obrigatórios ausentes | — | `{ email: " MARIA@EXAMPLE.COM ", password: "x" }`; `{}`; `{ email: "maria@example.com" }` | Primeiro OK com email lowercase; demais falham | §2 login validation | Particionamento | Média |
| **AUTH-SCHEMA-009** | Unit | Campos opcionais `null`/ausentes no registro | — | válido sem opcionais; válido com opcionais `null` | Ambos passam (ver AMB-02 para `birthday: null`) | §2 register | Tabela de decisão | Baixa/Média |

### 6.3 Testes unitários — Tokens (`AUTH-TOKEN-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-TOKEN-001** | Unit | Assinar e verificar access token | Env de teste carregado | `{ id: "user-1", role: "USER" }` | JWT HS256 com `sub`, `role`, `iss`, `aud`, `iat`, `exp`; `verifyAccessToken` retorna `{ id: "user-1", role: "USER" }` | §1 Tokens / §5 tokens.js | Round-trip | Alta |
| **AUTH-TOKEN-002** | Unit | Rejeitar access token adulterado/inválido | Token válido gerado | Token com 1 caractere alterado; token aleatório; assinatura com outro segredo; `iss` errado; `aud` errado | `verifyAccessToken` retorna `null` em todos | §4 requireAuth / §5 tokens.js | Particionamento inválido | Alta |
| **AUTH-TOKEN-003** | Unit | Rejeitar access token expirado | — | JWT expirado (exp no passado) assinado corretamente | `verifyAccessToken` retorna `null` | §4 requireAuth: exp | Valor-limite temporal | Alta |
| **AUTH-TOKEN-004** | Unit | `generateRefreshToken` gera token opaco aleatório e `hashRefreshToken` gera SHA-256 estável | — | Duas chamadas a `generateRefreshToken`; `hashRefreshToken("abc")` | Tokens diferentes, string URL-safe não-JWT (base64url de 32 bytes); hash hex 64 chars determinístico e diferente do valor original | §1 Tokens refresh / §6 vazamento | Propriedade/aleatoriedade | Alta |
| **AUTH-TOKEN-005** | Unit | Access token com payload mínimo inválido é rejeitado | — | JWT assinado corretamente sem `sub` ou sem `role` | `verifyAccessToken` retorna `null` | §1 payload mínimo / §5 tokens.js | Particionamento inválido | Média |

### 6.4 Testes unitários — Senha (`AUTH-PASS-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-PASS-001** | Unit | Hash não é texto puro, verifica senha correta e rejeita senha errada | — | `"senha-forte-123"` | Hash diferente da senha, formato argon2id; `verifyPassword(hash, senha)` = `true`; com senha errada = `false` | §1 Senha: argon2 | Round-trip + partição inválida | Crítica |
| **AUTH-PASS-002** | Unit | Salt aleatório a cada hash | — | Mesma senha hasheada duas vezes | Hashes diferentes; ambos verificam a senha | §1 Senha | Propriedade | Média |
| **AUTH-PASS-003** | Unit | Hash corrompido/inválido retorna `false` sem lançar | — | `"não-e-um-hash-argon2"` | `verifyPassword` retorna `false` | §5 password.js | Entrada inesperada | Média |

### 6.5 Testes unitários — Usuário público (`AUTH-USER-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-USER-001** | Unit | `toPublicUser` remove `passwordHashed` e formata `birthday` | — | User com `passwordHashed`, `birthday: Date("1995-08-20T00:00:00Z")`, demais campos preenchidos | Objeto contém apenas campos públicos; sem `passwordHashed`; `birthday === "1995-08-20"` | §2 PublicUser | Contrato de saída | Crítica |
| **AUTH-USER-002** | Unit | `toPublicUser` com `birthday` nulo e `publicUserSelect` sem senha | — | User com `birthday: null`; inspecionar `publicUserSelect` | `birthday === null`; `publicUserSelect` não inclui `passwordHashed` | §2 PublicUser / §1 Senha | Valor nulo + inspeção de seleção | Alta |

### 6.6 Testes unitários — Cookies (`AUTH-COOKIE-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-COOKIE-001** | Unit | `setAuthCookies` em ambiente não-produção | `NODE_ENV=test`, sem `COOKIE_DOMAIN` | `res.cookie` simulado; `{ accessToken: "a", refreshToken: "r" }` | `access_token`: httpOnly, sameSite lax, secure false, path `/`, maxAge 15 min; `refresh_token`: path `/auth`, maxAge 30 dias; sem `domain` | §1 Cookies | Tabela de opções | Alta |
| **AUTH-COOKIE-002** | Unit | `clearAuthCookies` limpa ambos os cookies com as mesmas opções base | — | `res.clearCookie` simulado | Chamado para `access_token` (path `/`) e `refresh_token` (path `/auth`), ambos com httpOnly, sameSite lax, secure correspondente ao ambiente e domain quando configurado | §1 Cookies: clearCookie mesmas opções | Tabela de opções | Alta |
| **AUTH-COOKIE-003** | Unit | `secure: true` e `domain` em produção com `COOKIE_DOMAIN` | Módulo de env recarregado com `NODE_ENV=production` e `COOKIE_DOMAIN=example.com` | `setAuthCookies` | Ambos os cookies com `secure: true` e `domain: "example.com"` | §1 Cookies: secure em prod / COOKIE_DOMAIN | Particionamento de ambiente | Média (restaurar env após o teste) |

### 6.7 Testes unitários — Middlewares (`AUTH-MW-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-MW-001** | Unit | `requireRole` sem `req.user` | — | `req` sem user | `401`; `next` não chamado | §4 requireRole | Tabela de decisão | Média |
| **AUTH-MW-002** | Unit | `requireRole` com role não permitida | `req.user = { id: "u1", role: "USER" }` | `requireRole("ADMIN")` | `403`; `next` não chamado | §4 requireRole | Tabela de decisão | Alta |
| **AUTH-MW-003** | Unit | `requireRole` com role permitida | `req.user = { id: "u1", role: "ADMIN" }` | `requireRole("ADMIN", "USER")` | `next` chamado; sem resposta de erro | §4 requireRole | Tabela de decisão | Média |
| **AUTH-MW-004** | Unit | `requireTrustedOrigin` ignora métodos seguros | — | `GET`, `HEAD`, `OPTIONS` sem `Origin` | `next` chamado | §4 requireTrustedOrigin | Tabela de decisão | Média |
| **AUTH-MW-005** | Unit | `requireTrustedOrigin` bloqueia mutação sem origem | — | `POST` sem `Origin` e sem `Referer` | `403` | §1/§4 CSRF Origin | Tabela de decisão | Alta |
| **AUTH-MW-006** | Unit | `requireTrustedOrigin` valida `Origin`, fallback `Referer` e origem da API | `FRONTEND_URL=http://localhost:5173` | `Origin` válido; `Origin` inválido; `Referer` válido; `Referer` malformado; `Origin` igual a `http://<host>` da API | Origem válida/Referer válido/origem da API → `next`; inválido/malformado → `403` | §4 requireTrustedOrigin | Tabela de decisão + partição inválida | Alta |

### 6.8 Integração — `POST /auth/register` (`AUTH-REGISTER-*`)

> Todas as requisições de integração usam `Origin` confiável (ex.: `http://localhost:5173`) quando o cenário não estiver testando Origin.

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-REGISTER-001** | Integration | Registro válido completo + auto-login | Banco vazio | `POST /auth/register` com name, email, password, gender, birthday, phone, cpf válidos | `201` `{ user }`; `user` segue `PublicUser` (sem `passwordHashed`, birthday `YYYY-MM-DD`, role `USER`); `Set-Cookie` com `access_token` e `refresh_token` (atributos §1 Cookies); banco contém user com hash argon2 (não senha pura) e refresh token com `tokenHash` SHA-256 do valor do cookie (não o valor cru); access cookie válido em `GET /auth/me` | §2 register, §1 Senha/Tokens/Cookies | Fluxo completo / caminho feliz | Crítica |
| **AUTH-REGISTER-002** | Integration | Registro válido mínimo (só obrigatórios) | Banco vazio | `{ name, email, password }` | `201`; opcionais serializados como `null`; cookies definidos; sem `passwordHashed` | §2 register / PublicUser | Particionamento válido mínimo | Alta |
| **AUTH-REGISTER-003** | Integration | Email duplicado exato | User `maria@example.com` existente | Novo registro com mesmo email | `409` (validar apenas status, não mensagem — AMB-01); apenas 1 user no banco; sem cookies de sessão; nenhum refresh token criado | §2 register 409 / §6 | Particionamento inválido | Alta |
| **AUTH-REGISTER-004** | Integration | Email duplicado após normalização | User `maria@example.com` existente | Registro com `"  MARIA@EXAMPLE.COM  "` | `409`; nenhum novo user | §2 email trim + lowercase / unicidade | Particionamento de equivalência | Média |
| **AUTH-REGISTER-005** | Integration | Tentativa de auto-promoção via `role` | Banco vazio | Body válido + `role: "ADMIN"`, `isAdmin: true` | `201`; `user.role === "USER"`; user persistido com role `USER`; campos extras não persistidos | §1/§2/§6 auto-promoção | Particionamento inválido/segurança | Crítica |
| **AUTH-REGISTER-006** | Integration | Body ausente/campos obrigatórios faltando | Banco vazio | `{}`; sem `email`; sem `password` | `400`; nenhum user/refresh token criado; sem cookies | §2 register 400 / error handler | Particionamento inválido | Alta |
| **AUTH-REGISTER-007** | Integration | Limites de validação no HTTP | Banco vazio | `name` 1 e 101 chars; `password` 7 e 129 chars; email inválido; birthday inválido | `400` para cada entrada inválida; nenhum user criado | §2 register validação | Valor-limite / particionamento inválido | Média |
| **AUTH-REGISTER-008** | Integration | Campos opcionais `null` e omitidos | Banco vazio | Registros com opcionais `null` e outro sem opcionais | Ambos `201`; resposta com campos `null` | §2 register opcionais | Tabela de decisão | Baixa/Média |
| **AUTH-REGISTER-009** | Integration | Content-Type não-JSON em mutação | Banco vazio | `POST /auth/register` com `Content-Type: application/x-www-form-urlencoded` e body form | `415`; sem criar user/sessão; sem cookies | §1 CSRF: JSON apenas | Entrada inválida | Média |
| **AUTH-REGISTER-010** | Integration | Cookie de sessão do registro permite refresh | User recém-registrado | `POST /auth/refresh` com cookie `refresh_token` do registro | `200`; novos cookies e refresh token antigo revogado | §2 register / §2 refresh | Fluxo de transição de estados | Alta |

### 6.9 Integração — `POST /auth/login` (`AUTH-LOGIN-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-LOGIN-001** | Integration | Login válido | User registrado com senha conhecida | `{ email, password }` corretos | `200` `{ user }` sem `passwordHashed`; `Set-Cookie` access + refresh com atributos corretos; refresh persistido apenas como hash; access cookie autoriza `GET /auth/me` | §2 login / §1 Cookies | Caminho feliz | Crítica |
| **AUTH-LOGIN-002** | Integration | Email com caixa/espaços | User `maria@example.com` | `{ email: "  MARIA@EXAMPLE.COM ", password }` | `200`; user retornado com email normalizado | §2 email lowercase/trim | Particionamento | Média |
| **AUTH-LOGIN-003** | Integration | Senha incorreta | User registrado | Email correto + senha errada | `401`; sem `Set-Cookie` de sessão; nenhum refresh token criado | §2 login 401 | Particionamento inválido | Alta |
| **AUTH-LOGIN-004** | Integration | Email inexistente | Banco vazio | Email não cadastrado + senha | `401`; mesmo status do caso de senha errada (não enumeração) | §2/§6 enumeração | Partição inválida + propriedade de indistinguibilidade | Alta |
| **AUTH-LOGIN-005** | Integration | Validação de body inválido | Banco vazio | Sem email; email inválido; senha vazia; senha 129 chars | `400`; sem cookies; sem refresh token | §2 login 400 | Valor-limite | Média |
| **AUTH-LOGIN-006** | Integration | Login não expõe `passwordHashed` em erro nem sucesso | User registrado | Login correto e incorreto | Nenhuma resposta contém `passwordHashed` | §1/§2 PublicUser | Verificação de contrato/segurança | Crítica |
| **AUTH-LOGIN-007** | Integration | Content-Type não-JSON em login | User registrado | `Content-Type: application/x-www-form-urlencoded` com credenciais válidas | `415`; sem autenticar; sem cookies/sessão | §1 JSON apenas | Entrada inválida | Média |

### 6.10 Integração — `POST /auth/refresh` (`AUTH-REFRESH-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-REFRESH-001** | Integration | Refresh válido rotaciona tokens | Sessão ativa (login/registro) | `POST /auth/refresh` com cookie `refresh_token` válido | `200` `{ user }` sem `passwordHashed`; novos cookies access/refresh (valores diferentes); refresh antigo `revokedAt` preenchido; novo refresh persistido como hash; novo access funciona em `/auth/me` | §2 refresh, §1 Tokens/Cookies | Transição de estados | Crítica |
| **AUTH-REFRESH-002** | Integration | Refresh sem cookie | — | `POST /auth/refresh` sem cookie `refresh_token` | `401`; `Set-Cookie` limpa `access_token` e `refresh_token` com mesmos paths/atributos; nenhum refresh criado | §2 refresh ausente / §4 clearCookie | Partição inválida | Alta |
| **AUTH-REFRESH-003** | Integration | Refresh token desconhecido/inválido | Sessão ativa de outro contexto (opcional) | Cookie `refresh_token` com valor aleatório não persistido | `401`; cookies limpos; sessões ativas existentes não são revogadas | §2 refresh não encontrado | Partição inválida | Alta |
| **AUTH-REFRESH-004** | Integration | Refresh expirado | Refresh persistido com `expiresAt` no passado | `POST /auth/refresh` com o cookie correspondente | `401`; cookies limpos; outra sessão ativa do mesmo user permanece válida (expiração não é reuso) | §2 refresh expirado / §6 reuso | Valor-limite temporal | Média/Alta |
| **AUTH-REFRESH-005** | Integration | Reuso de token revogado revoga todas as sessões | User com sessão A; refresh A → B (A revogado) | Reenviar cookie A (revogado) em `POST /auth/refresh` | `401`; cookies limpos; todos os refresh tokens ativos do user (incluindo B e outra sessão C) ficam com `revokedAt`; refresh com B → `401`; refresh com C → `401` | §1/§2/§6 rotação + detecção de reuso | Transição de estados + tabela de decisão | Crítica |
| **AUTH-REFRESH-006** | Integration | Refresh não cria token em texto puro no banco | Sessão ativa | Refresh válido; comparar valor do cookie novo com `refresh_tokens.tokenHash` | Hash é SHA-256 do valor do cookie; valor cru não aparece em nenhuma coluna | §1/§6 vazamento | Verificação de persistência | Crítica |
| **AUTH-REFRESH-007** | Integration | Refresh reflete `role` atual do banco no novo access token | User com role `USER`; alterar role no banco para `ADMIN` | `POST /auth/refresh` com refresh válido | `200`; `user.role === "ADMIN"`; payload do novo `access_token` contém `role: "ADMIN"` (e `sub` do user) | §1 role reflete no refresh / §2 refresh | Transição de estado/regra de negócio | Alta |
| **AUTH-REFRESH-008** | Integration | Concorrência: dois refresh simultâneos com o mesmo token | Sessão ativa | Duas chamadas paralelas `POST /auth/refresh` com o mesmo cookie válido | No máximo uma resposta `200`; pelo menos uma `401`; ao final nenhum refresh token ativo do user permanece (sessão derrubada pelo reuso); refresh com qualquer token emitido → `401` | §2 nota de concorrência / §6 reuso | Concorrência | Alta (ver AMB-05) |
| **AUTH-REFRESH-009** | Integration | Resposta 401 do refresh não vaza detalhes | Sessão inválida/expirada | `POST /auth/refresh` com cookie inválido | `401`; cookies limpos; resposta não contém o refresh token enviado nem `tokenHash` | §2 refresh 401 | Partição inválida | Média |

| **AUTH-REFRESH-010** | Integration | Content-Type não-JSON em refresh | Sessão ativa | `POST /auth/refresh` com `Content-Type: text/plain` e cookie válido | `415`; token não rotacionado/revogado; cookies não são alterados | §1 CSRF: JSON apenas | Entrada inválida | Média |

### 6.11 Integração — `POST /auth/logout` (`AUTH-LOGOUT-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-LOGOUT-001** | Integration | Logout com sessão válida | Sessão ativa | `POST /auth/logout` com cookie `refresh_token` | `204` sem body; limpa `access_token` (path `/`) e `refresh_token` (path `/auth`) com atributos base; refresh row com `revokedAt`; refresh subsequente com o token antigo → `401`; cliente com cookie jar (agent) após logout não consegue `/auth/me` (401) | §2 logout / §4 clearCookie | Caminho feliz + transição | Alta |
| **AUTH-LOGOUT-002** | Integration | Logout sem cookie é idempotente | Sem cookies de auth | `POST /auth/logout` | `204`; ainda limpa os dois cookies (headers de clear) | §2 logout idempotente | Estado inesperado | Média |
| **AUTH-LOGOUT-003** | Integration | Logout com refresh desconhecido | Cookie `refresh_token` inválido | `POST /auth/logout` | `204`; cookies limpos; nenhum erro 401/500 | §2 logout “nunca retorna 401” | Partição inválida | Média |
| **AUTH-LOGOUT-004** | Integration | Logout revoga somente a sessão atual | User com sessões A e B ativas | `POST /auth/logout` com cookie A | `204`; refresh A revogado; refresh B continua funcionando → `200` | §6 sessões múltiplas / logout | Tabela de decisão | Alta |
| **AUTH-LOGOUT-005** | Integration | Logout repetido com o mesmo cookie | Sessão ativa | Duas chamadas `POST /auth/logout` com mesmo cookie | Ambas `204`; cookies sempre limpos | §2 logout idempotente | Repetição/idempotência | Média |
| **AUTH-LOGOUT-006** | Integration | Content-Type não-JSON em logout | Sessão ativa | `POST /auth/logout` com `Content-Type: text/plain` e cookie válido | `415`; sessão não revogada; cookies não são alterados | §1 CSRF: JSON apenas | Entrada inválida | Média |

### 6.12 Integração — `GET /auth/me` (`AUTH-ME-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-ME-001** | Integration | Usuário autenticado obtém o próprio perfil | Sessão ativa (access cookie) | `GET /auth/me` | `200` `{ user }` com `PublicUser` do banco; `birthday` `YYYY-MM-DD`; sem `passwordHashed` | §2 /auth/me | Caminho feliz | Alta |
| **AUTH-ME-002** | Integration | Sem cookie de access | — | `GET /auth/me` sem `access_token` | `401` | §2 /auth/me 401 / §4 requireAuth | Partição inválida | Alta |
| **AUTH-ME-003** | Integration | Access token inválido/expirado/adulterado | User existente | `GET /auth/me` com token malformado, adulterado e expirado | `401` em todos | §4 requireAuth (assinatura, exp, iss, aud) | Valor-limite + partição inválida | Alta |
| **AUTH-ME-004** | Integration | Token válido de usuário removido do banco | Sessão ativa; remover user do banco (e refresh tokens em cascata) | `GET /auth/me` com access cookie ainda válido | `401` | §2 /auth/me 401 se user não existe | Estado inesperado | Média |
| **AUTH-ME-005** | Integration | Role retornada vem do banco, não do payload antigo do token | Sessão com token `role=USER`; atualizar role no banco para `ADMIN` | `GET /auth/me` com access token antigo | `200`; `user.role === "ADMIN"` | §2 /auth/me busca user por id | Transição de estado | Média |
| **AUTH-ME-006** | Integration | Método seguro não exige Origin | Sessão ativa | `GET /auth/me` com access cookie e sem `Origin`/`Referer` | Não bloqueado por Origin; `200` | §4 requireTrustedOrigin ignora GET | Tabela de decisão | Média |

### 6.13 Integração — Origin/CORS (`AUTH-ORIGIN-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-ORIGIN-001** | Integration | Origin inválida bloqueia mutação antes do controller | — | `POST /auth/login` com `Origin: https://evil.example` e body inválido | `403`; sem `Set-Cookie`; nenhum efeito no banco | §1/§4 requireTrustedOrigin | Particionamento inválido | Alta |
| **AUTH-ORIGIN-002** | Integration | Mutação sem Origin e sem Referer | — | `POST /auth/register` sem `Origin`/`Referer` | `403`; sem usuário criado | §1/§4 | Partição inválida | Alta |
| **AUTH-ORIGIN-003** | Integration | Referer confiável como fallback | `FRONTEND_URL=http://localhost:5173` | `POST /auth/login` sem Origin e `Referer: http://localhost:5173/login` | Não bloqueado por Origin (resposta do controller, ex.: `401` por credenciais inválidas ou `200` com válidas); sem 403 | §4 Referer fallback | Tabela de decisão | Média |
| **AUTH-ORIGIN-004** | Integration | Referer malformado | — | `POST /auth/login` com `Referer: "://malformado"` | `403` | §4 Referer fallback inválido | Entrada inválida | Média |
| **AUTH-ORIGIN-005** | Integration | Origem da própria API é aceita | — | `POST /auth/login` com `Host: api.test` e `Origin: http://api.test` | Não bloqueado por Origin (passa para controller/validação) | §4 origens permitidas incluem origem da API | Tabela de decisão | Média |
| **AUTH-ORIGIN-006** | Integration | Origin exigido também em refresh/logout | Sessão ativa | `POST /auth/refresh` e `POST /auth/logout` com `Origin` inválida | `403`; refresh não rotaciona; logout não revoga; cookies não são alterados por clear | §4 router.use(requireTrustedOrigin) | Tabela de decisão/wiring | Alta |
| **AUTH-ORIGIN-007** | Integration | CORS libera FRONTEND_URL com credenciais | — | Requisição com `Origin: http://localhost:5173` | Header `Access-Control-Allow-Origin: http://localhost:5173` e `Access-Control-Allow-Credentials: true` | §1/§4 cors credentials | Contrato de headers | Média |

### 6.14 Integração — Rate limit (`AUTH-RATE-*`)

> Casos de rate limit devem rodar em arquivo dedicado (estado em memória do limiter) para não afetar os outros testes.

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-RATE-001** | Integration | Limite de 20 req/15 min em login | App recém-carregado; mesmo IP | 20 requisições a `POST /auth/login` (podem ser inválidas) seguidas de uma 21ª | As 20 primeiras não recebem `429`; a 21ª recebe `429` | §1/§4 authLimiter | Valor-limite | Média |
| **AUTH-RATE-002** | Integration | Limite de 20 req/15 min em register | App recém-carregado; mesmo IP | 20 requisições a `POST /auth/register` seguidas de uma 21ª | As 20 primeiras não recebem `429`; a 21ª recebe `429` | §1/§4 authLimiter | Valor-limite | Média |
| **AUTH-RATE-003** | Integration | Limite de 60 req/15 min em refresh | App recém-carregado; mesmo IP | 60 requisições a `POST /auth/refresh` (sem cookie válido) seguidas de uma 61ª | As 60 primeiras recebem `401` (não `429`); a 61ª recebe `429` | §1/§4 refreshLimiter | Valor-limite | Média |
| **AUTH-RATE-004** | Integration | Contador compartilhado entre login e register | App recém-carregado; mesmo IP | 10 requisições a `POST /auth/login` + 10 a `POST /auth/register`, depois uma 21ª em qualquer uma das rotas | As 20 primeiras não recebem `429`; a 21ª recebe `429` | §1/§4 authLimiter (instância única) | Estado compartilhado/valor-limite | Média |

### 6.15 Integração — Fluxos combinados de sessão (`AUTH-FLOW-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **AUTH-FLOW-001** | Integration | Ciclo completo register → me → refresh → me → logout → me/refresh | Banco vazio; cookie jar (`agent`) | Register; consultar me; refresh; consultar me; logout; consultar me; tentar refresh | `201` → `200` → `200` → `200` → `204` → `401` → `401`; cookies atualizados/limpos em cada etapa | §2/§3 fluxos completos | Transição de estados ponta a ponta | Alta |
| **AUTH-FLOW-002** | Integration | Boot do frontend: me 401 → refresh válido restaura sessão | Sessão ativa com access expirado/removido, refresh válido | `GET /auth/me` (401), `POST /auth/refresh` (200), retry `GET /auth/me` (200) | Sessão restaurada; novo access cookie autoriza me | §3 boot do frontend | Fluxo de recuperação | Média |

---

## 7. Mapeamento de bugs → testes

Bug registrado em `docs/bugs/auth.md`:

| Bug ID | Testes que devem falhar antes da correção | Descrição do defeito |
| --- | --- | --- |
| **BUG-001** | `AUTH-REGISTER-009`, `AUTH-LOGIN-007`, `AUTH-REFRESH-010`, `AUTH-LOGOUT-006` | Mutações do fluxo de auth não retornam `415` para `Content-Type` não-JSON (register/login retornam `400`; refresh/logout executam a ação com `200`/`204`) |

---

## 8. Decisões sobre ambiguidades (resolvidas)

Decisões recebidas do responsável antes da implementação:

| ID | Ponto | Decisão | Impacto nos testes |
| --- | --- | --- | --- |
| **AMB-01** | Mensagem de email duplicado divergente na spec (`Email Já está em uso.` × `Email already in use`) | Validar **apenas o status code** (`409`), não o conteúdo da mensagem. A mensagem correta deve ser em português do Brasil (regra de `AGENTS.md`); observação registrada em `docs/bugs/auth.md` (OBS-01) | `AUTH-REGISTER-003/004` não assertam texto; todos os testes de erro não fixam mensagem |
| **AMB-02** | Limites de `gender`, `phone`, `cpf` e `birthday: null` | Limites adotados: `gender` 30, `phone` 20, `cpf` 14; `birthday: null` é aceito | `AUTH-SCHEMA-006/009`, `AUTH-REGISTER-007/008` |
| **AMB-03** | Mutação com `Content-Type` não-JSON | Responder **`415`**, inclusive em rotas sem body (`refresh`, `logout`); sem executar a ação | `AUTH-REGISTER-009`, `AUTH-LOGIN-007`, `AUTH-REFRESH-010`, `AUTH-LOGOUT-006` |
| **AMB-04** | Corpo do `401` do refresh | Validar apenas status `401` + limpeza dos cookies; não fixar mensagem | `AUTH-REFRESH-002/003/004/005/009` |
| **AMB-05** | Concorrência no refresh | Esperado: no máximo um `200`, pelo menos um `401`, e nenhum refresh token ativo ao final | `AUTH-REFRESH-008` |
| **AMB-06** | `authLimiter` compartilhado entre register/login? | **Compartilhado**: `authLimiter` é uma única instância em `src/middlewares/rate-limit.js`, reutilizada nas duas rotas em `src/modules/auth/auth.routes.js`; o `MemoryStore` e a chave default por IP são os mesmos. 20 requisições somadas entre `register` e `login` disparam `429` na 21ª. `refreshLimiter` é instância separada (60/15min). Confirmado por subagente com base no código e no `express-rate-limit@8.7.6` | `AUTH-RATE-001..004` |
| **AMB-07** | Origin no logout | `requireTrustedOrigin` está no router inteiro; logout sem Origin válida retorna `403` | `AUTH-ORIGIN-006`, `AUTH-LOGOUT-002/003` (enviam Origin válida quando não é o foco) |

---

## 9. Critérios de aceitação do plano

- [ ] Todos os testes de integração executam contra banco SQLite temporário, isolado e descartável.
- [ ] Nenhum teste depende de `.env`, Supabase, Postgres de desenvolvimento ou dados reais.
- [ ] Cada caso de teste é capaz de falhar (sem asserts triviais/tautológicos).
- [ ] Resultados esperados derivam da spec, não do código atual.
- [ ] Entradas inválidas, limites e estados inesperados têm cobertura equivalente às válidas.
- [ ] Bugs encontrados são registrados em `docs/bugs/auth.md` e mapeados para testes que devem falhar antes da correção.
- [ ] Testes unitários não importam `src/app.js` nem o client Prisma.
- [ ] Testes de integração seguem independentes (cleanup entre testes; rate limit em arquivo dedicado).

---

## 10. Status da implementação

- Ambiente configurado: **sim** (Vitest 5 + Supertest + Prisma/SQLite)
- Testes planejados: **80**
- Testes escritos: **80** (28 unitários + 52 integração)
- Testes passando: **76** (28 unitários + 48 integração)
- Testes falhando: **4** (`AUTH-REGISTER-009`, `AUTH-LOGIN-007`, `AUTH-REFRESH-010`, `AUTH-LOGOUT-006` — BUG-001)
- Defeitos identificados: **1** (BUG-001)
- Ambiguidades resolvidas: **AMB-01 a AMB-07**

Resumo da última execução:

```bash
npm run test:unit
# 6 arquivos, 28 testes passando

npm run test:integration
# 11 arquivos, 48 testes passando, 4 falhando (BUG-001)
```

Falhas atuais (todas decorrentes de BUG-001):
- `AUTH-REGISTER-009`: recebido `400`, esperado `415`
- `AUTH-LOGIN-007`: recebido `400`, esperado `415`
- `AUTH-REFRESH-010`: recebido `200`, esperado `415`
- `AUTH-LOGOUT-006`: recebido `204`, esperado `415`

## 11. Próximos passos

1. Implementar os casos de teste planejados (prioridade crítico/alto primeiro).
2. Executar `npm test`, investigar falhas e classificar defeito de implementação vs erro de teste vs ambiente.
3. Registrar bugs em `docs/bugs/auth.md` e mapear para testes que devem falhar antes da correção.
4. Ampliar cobertura na mesma região de defeitos encontrados.
5. Atualizar o status de implementação e apresentar relatório final.
