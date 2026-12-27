# Plano de Implementação — Checkout, Pedidos e Mercado Pago

> Especificação funcional: `docs/checkout-plan.md`
> Plano de testes deste ciclo: `docs/tests/checkout-test-plan.md`
> Abordagem: **TDD** — os testes deste ciclo já estão escritos e falham até a implementação existir.
> Não alterar os testes para fazê-los passar; implementar o contrato descrito abaixo.

---

## 1. Escopo

Implementar integralmente `docs/checkout-plan.md`:

- `POST /checkout` — cria pedido a partir do carrinho, reserva estoque, limpa carrinho, cria preferência Checkout Pro e retorna `201 { order, initPoint }`.
- `GET /orders` e `GET /orders/:id` — pedidos do usuário autenticado.
- `GET /admin/orders`, `GET /admin/orders/:id` — listagem/detalhe administrativo.
- `PATCH /admin/orders/:id/status` — mudança de status pelo admin com ajuste de estoque por classe.
- `POST /webhooks/mercado-pago` — webhook público validado por assinatura.
- Job de expiração de pedidos (`src/jobs/order-timeout.job.js`).
- Serialização de pedidos (`src/utils/public-order.js`), schemas, services, controllers, rotas, envs e schema Prisma.

---

## 2. Contratos exigidos pelos testes TDD

Os testes deste ciclo (`tests/integration/checkout.test.js`) dependem destes pontos:

### 2.1 Módulo Mercado Pago (obrigatório mockável)

Criar exatamente `src/modules/orders/mercado-pago.service.js` com **exports nomeados**:

| Export | Contrato |
| --- | --- |
| `createPreference({ order, items, shippingPrice, payer })` | `async`; retorna `{ preferenceId, initPoint }` |
| `getPayment(paymentId)` | `async`; retorna o objeto de pagamento do MP (inclui `id`, `status`, `external_reference`, `payment_method_id`, `date_approved`) |
| `validateWebhookSignature({ xSignature, xRequestId, dataId })` | retorna `boolean` (ou Promise de boolean) indicando assinatura válida |

- Os testes fazem `vi.mock('../../src/modules/orders/mercado-pago.service.js', ...)`.
- O controller/service de pedidos deve importar esse arquivo por esse caminho e chamar essas funções (não importar o SDK diretamente nos controllers/services).
- O client do SDK deve ser inicializado de forma lazy (dentro das funções) para não conectar nem falhar ao importar a aplicação nos testes.
- `createPreference` deve ser chamado no checkout com `order.id` já gerado, `items` com snapshot/nome/preço/quantidade e o frete como item separado; `initPoint` retornado deve ser o mesmo devolvido na resposta HTTP.
- `getPayment` deve ser chamado no webhook com o id do pagamento; o webhook **não** deve confiar no status do body.
- `validateWebhookSignature` deve ser chamado com `xSignature`, `xRequestId` e `dataId` (query `data.id` ou body `data.id`).

### 2.2 Variáveis de ambiente

Adicionar em `src/config/env.js` (e `.env.example`):

- `MERCADO_PAGO_ACCESS_TOKEN` — string obrigatória (`min(1)`)
- `MERCADO_PAGO_WEBHOOK_SECRET` — string obrigatória (`min(1)`)
- `BACKEND_PUBLIC_URL` — `z.url()` obrigatória
- `ORDER_TIMEOUT_JOB_SCHEDULE` — string default `*/10 * * * *`

Os testes já definem valores dummy em `tests/support/env.js`.

### 2.3 Contratos de módulos exigidos pelos testes

Além do módulo Mercado Pago, os testes importam diretamente estes exports:

| Arquivo | Exports exigidos |
| --- | --- |
| `src/modules/orders/order.schemas.js` | `checkoutSchema`, `listOrdersQuerySchema`, `adminListOrdersQuerySchema`, `orderIdParamSchema`, `updateOrderStatusSchema` |
| `src/utils/public-order.js` | `toPublicOrder(order)`, `toAdminOrder(order)` |
| `src/modules/orders/order.service.js` | `calculateShipping(address)` (retorna `"20.00"`), `createCheckout(userId, input)`, `listUserOrders(userId, filters)`, `getUserOrder(userId, orderId)`, `listAdminOrders(filters)`, `getAdminOrder(orderId)`, `changeOrderStatus(orderId, toStatus, options?)` |
| `src/jobs/order-timeout.job.js` | `runOrderTimeoutJob(now?)` (executa uma varredura e retorna o resultado), `startOrderTimeoutJob()`, `stopOrderTimeoutJob()` |

- `order.service.js` deve exportar `calculateShipping` (mock fixo `"20.00"`).
- Os schemas de query devem coagir strings de query (`page`, `limit`, `status`, `userId`, `createdFrom`, `createdTo`) e aplicar defaults `page=1`, `limit=20`; `createdFrom`/`createdTo` aceitam ISO date `YYYY-MM-DD`.
- `orderIdParamSchema` valida `{ id: uuid }` (parâmetro de rota `:id`).
- `runOrderTimeoutJob` deve ser chamável sem iniciar cron, para os testes; `startOrderTimeoutJob` fica para o `server.js`.
- O export `updateOrderStatusSchema` aceita todos os valores de `OrderStatus`, incluindo `REEMBOLSADO`.

### 2.4 Schema Prisma

Aplicar em `prisma/schema.prisma` conforme §2 de `docs/checkout-plan.md`:

- `OrderStatus.REEMBOLSADO`
- `Order.shippingPrice Decimal @map("shipping_price") @db.Decimal(10, 2) @default(0)`
- `Order.mercadoPagoPreferenceId String? @map("mercado_pago_preference_id")`
- `Order.mercadoPagoPaymentId String? @map("mercado_pago_payment_id")`
- índice `@@index([status, createdAt])` em `Order`

O `prisma/schema.test.prisma` (SQLite) já está atualizado com `Order` e `OrderItem`, campos novos e `shippingPrice`/MP ids, usando `status String`. Rodar `npm run db:push` e `npm run db:generate` no ambiente real fica a cargo da implementação.

### 2.5 Rotas e ordem de middlewares

Montar em `src/app.js` antes do handler 404:

```js
app.use('/checkout', checkoutRouter);
app.use('/orders', orderRouter);
app.use('/admin/orders', adminOrderRouter);
app.use('/webhooks', webhookRouter);
```

- **`POST /checkout`**: `requireTrustedOrigin`, `requireAuth`, `requireJson`, `validateBody(checkoutSchema)`, controller. Resposta `201 { order, initPoint }`. JSON do pedido inclui `id`, `status`, `totalPrice`, `shippingPrice`, `paymentMethod`, `paidAt`, `address`, `city`, `state`, `zipCode`, `complement`, `items`, `createdAt`, `updatedAt`.
- **`/admin/orders`**: `router.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'))`. Usuário `USER` → `403`; sem token → `401`; admin → `200`.
  - `GET /admin/orders` → `200 { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }` quando não há pedidos.
  - `GET /admin/orders/:id` → `200 { order }` ou `404`.
  - `PATCH /admin/orders/:id/status` → `requireJson`, `validateParams`, `validateBody`; aceita qualquer `OrderStatus`.
- **`/orders`**: `requireAuth` em tudo; `GET /orders`, `GET /orders/:id`; cliente nunca atualiza/deleta pedido.
- **`POST /webhooks/mercado-pago`**: rota pública, **sem** `requireAuth`, **sem** `requireTrustedOrigin`, **sem** `requireJson`; validação de assinatura própria; responder `401` se assinatura inválida, `200` após processar (ou para evento ignorado/pedido não encontrado).

### 2.6 Regras de negócio que os testes cobrem

- **Frete mock:** `calculateShipping(address)` retorna `"20.00"` (exportada de `order.service.js`). `Order.totalPrice = Σ(Product.price × quantidade) + shippingPrice`; `shippingPrice` é `"20.00"`; tudo em Decimal/2 casas no banco, strings de 2 casas na resposta.
- **Checkout com estoque insuficiente:** produtos com `stock = 0` ou item do carrinho com `quantity > stock` (`stock = 2`, quantidade `3`) → `409`; nenhum `Order`/`OrderItem` criado; carrinho e itens preservados; estoque inalterado.
- **Checkout com produto inativo:** item do carrinho cujo produto ficou `active = false` → `409`; nenhum pedido criado; carrinho/itens e estoque preservados.
- **Checkout válido:** cria `Order` com `status: "PEDIDO"`; itens são snapshot (`productName`, `unitPrice`, `quantity`, `materialChoice`, `engraving`, `engravingMale`, `engravingFemale`); decrementa `Product.stock`; apaga `Cart` do usuário (itens em cascata) na mesma transação; salva `mercadoPagoPreferenceId`; retorna `initPoint`.
- **Webhook `approved`:** pagamento `approved` com `external_reference = order.id` → `Order.status = "PAGO"`, `paidAt = date_approved`, `paymentMethod = payment_method_id`, salva `mercadoPagoPaymentId`; estoque **não** é alterado (classe reservada → reservada); carrinho já foi apagado no checkout. Resposta `200`.
- Idempotência e demais transições (`pending`, `cancelled`, `rejected`, `refunded`/`charged_back`), job de expiração e listagens devem seguir `docs/checkout-plan.md` (não cobertos por estes testes iniciais, mas fazem parte da implementação).

### 2.7 Testes existentes de infraestrutura

- `tests/support/env.js` já contém valores dummy de MP/back URL.
- `tests/integration/setup.js` já limpa `OrderItem`, `Order`, `CartItem`, `Cart`, `ProductMedia`, `Product`, `RefreshToken`, `User` antes de cada teste.
- `tests/integration/helpers/checkout.js` contém helpers de request/fixtures.
- `tests/integration/helpers/mercado-pago-fake.js` é o fake injetado via `vi.mock`.

---

## 3. Ordem sugerida de implementação

1. `prisma/schema.prisma`: enum `REEMBOLSADO`, campos de `Order`, índice; `npm run db:push` + `npm run db:generate`.
2. `package.json`: instalar `mercadopago` e `node-cron`.
3. `src/config/env.js` + `.env.example`: novas envs.
4. `src/utils/public-order.js`: `toPublicOrder`, `toAdminOrder` (decimais 2 casas; itens; user no admin).
5. `src/modules/orders/order.schemas.js`: checkout, query de listagem, params, status.
6. `src/modules/orders/mercado-pago.service.js`: implementar o contrato da seção 2.1 (client lazy, preferência, pagamento, validação de assinatura).
7. `src/modules/orders/order.service.js`: `calculateShipping` (`"20.00"`), `createCheckout`, listagens, `changeOrderStatus` com transação condicional e ajuste de estoque por classe.
8. Controllers e rotas: `order.controller.js`, `admin-order.controller.js`, `order.routes.js`, `admin-order.routes.js`.
9. `webhook.controller.js` + `webhook.routes.js` (público, assinatura, `Payment.get`, transições).
10. `src/jobs/order-timeout.job.js` + start/stop em `src/server.js`.
11. Montar routers em `src/app.js`.
12. Rodar os testes de checkout (`unit` + `integration`) e fazê-los passar sem alterá-los; corrigir regressões causadas pela alteração de schema/imports.
13. Atualizar `AGENTS.md` com a seção de Orders/Checkout/Mercado Pago, envs e estrutura.

---

## 4. Critérios de aceite para o agente de código

- Os 16 testes unitários devem passar:
  - `npx vitest run --project unit tests/unit/order.schemas.test.js tests/unit/public-order.test.js tests/unit/order.shipping.test.js`
- Os 72 testes de integração devem passar:
  - `npx vitest run --project integration tests/integration/checkout.test.js tests/integration/checkout.validation.test.js tests/integration/orders.test.js tests/integration/admin-orders.test.js tests/integration/webhook.test.js tests/integration/order-timeout.job.test.js`
- `npm test` não deve adicionar novas falhas além dos bugs já conhecidos (`docs/bugs/auth.md`, `docs/bugs/cart.md`); idealmente corrigir também o bypass de `requireTrustedOrigin` que afeta `CHECKOUT-ORIGIN-001/002`.
- Mensagens de erro em pt-BR; status codes conforme `docs/checkout-plan.md`.
- Nenhuma chamada real ao Mercado Pago durante testes (o módulo é mockado; em runtime, client lazy).
- Não alterar os testes, helpers ou fakes para forçar verde.
- Não confiar em preço, estoque ou status enviados pelo cliente.
- Não implementar rota de alteração/exclusão de pedido para o cliente (`ORDERS-SEC-001`).
