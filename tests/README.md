# Testes

Stack: Vitest 5 + Supertest + Prisma 7 com SQLite isolado (`better-sqlite3`).

## Separacao

- `tests/unit/` — testes unitarios: funcoes puras, schemas Zod, helpers sem I/O
  (sem banco, sem HTTP, sem rede). Rodam com `npm run test:unit`.
- `tests/integration/` — testes de integracao: fluxo HTTP completo via Supertest
  contra `src/app.js`, passando por controller, service e Prisma ate o banco
  SQLite de teste. Rodam com `npm run test:integration`.

## Infraestrutura de integracao

- `prisma/schema.test.prisma` — schema SQLite (subset dos models usados nos testes).
- `prisma/config.test.ts` — config do Prisma CLI apontando para o banco de teste.
- `tests/integration/global-setup.js` — gera o client de teste e aplica o schema
  em `tests/integration/.tmp/test.db` antes da suite.
- `tests/integration/setup.js` — executa o setup de ambiente, limpa o banco
  antes de cada teste e desconecta o client ao final.
- `tests/unit/setup.js` — apenas aplica o mesmo ambiente isolado de testes.
- `tests/support/env.js` — variaveis de ambiente de teste; aponta
  `DOTENV_CONFIG_PATH` para o dispositivo nulo para que o `.env` local nunca
  seja carregado durante os testes.
- `tests/integration/helpers/prisma.js` — client Prisma SQLite usado nos testes.
- `vitest.config.js` — o alias de `src/lib/prisma.js` para o client de teste e
  aplicado via plugin, sem alterar o codigo de implementacao.
- Testes de integracao rodam em arquivo unico/sequencial (`fileParallelism: false`)
  porque compartilham o banco SQLite de teste.

Fixtures devem ser criadas no proprio teste ou em `beforeEach`: o cleanup global
do setup de integracao apaga `refresh_tokens` e `users` antes de cada teste.

Nunca use dados reais: as variaveis de Supabase no setup sao valores dummy e o
banco de teste e sempre um arquivo local descartavel.

## Comandos

- `npm test` — roda unitarios e integracao.
- `npm run test:unit` — apenas unitarios.
- `npm run test:integration` — apenas integracao (gera/aplica o banco de teste).
- `npm run test:watch` — modo watch.
