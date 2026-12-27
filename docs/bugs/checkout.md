# Bugs e observações — Checkout, Pedidos e Mercado Pago

> Registro de defeitos encontrados durante a implementação/testes do ciclo de checkout
> (`docs/checkout-plan.md`, `docs/tests/checkout-test-plan.md`).

## Observações (não são bugs de produção)

### OBS-CHECKOUT-01 — `CHECKOUT-JSON-001` corrigido no teste

- **Situação anterior:** o teste importava `ACCESS_COOKIE` de `tests/integration/helpers/cart.js`, que não o reexportava; o cookie chegava como `undefined=<token>` e a requisição ficava sem autenticação válida.
- **Situação atual:** teste/helper corrigidos fora do ciclo de produção. A rota `POST /checkout` voltou à ordem original: `requireTrustedOrigin`, `requireAuth`, `requireJson`, `validateBody(checkoutSchema)`, controller.

## Bugs registrados

### BUG-CHECKOUT-001 — Fixture de `ORDER-JOB-003` criava usuários com o mesmo email

- **Classificação:** defeito de fixture de teste (não era defeito da implementação de produção).
- **Situação anterior:** o teste chamava `seedOrder()` três vezes no mesmo caso e cada chamada criava usuário com o email default `maria@example.com`, falhando em `prisma.user.create` por `User.email @unique` antes de chamar o job.
- **Situação atual:** fixture corrigida no teste; `ORDER-JOB-003` passa.
- **Status:** resolvido.
