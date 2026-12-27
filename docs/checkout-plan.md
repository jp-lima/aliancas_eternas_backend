# Plano — Checkout, Pedidos e Mercado Pago

Base: `Projetos/Aliancas eternas/index.md`, `prisma/schema.prisma`, `docs/cart-plan.md`, `docs/admin-products-plan.md`, código atual e documentação do SDK do Mercado Pago.

Objetivo: implementar checkout a partir do carrinho, acompanhamento de pedidos pelo cliente, consulta/atualização de status pelo admin, cálculo de frete (mockado por enquanto), cobrança no Mercado Pago (Checkout Pro), webhook de pagamento e job de expiração de pedidos.

---

## 1. Decisões confirmadas

- Cliente autenticado **não pode atualizar nem deletar pedido**, em nenhum status.
- Admin pode consultar vendas e **mudar qualquer status para qualquer status**.
- O backend é responsável por calcular o total: `produto * quantidade + frete`.
- `Order.totalPrice` inclui o frete; `Order.shippingPrice` guarda o frete separado.
- Estoque:
  - É **decrementado** ao criar o pedido (`PEDIDO`).
  - É **devolvido** quando o pedido sai do estado de estoque reservado para um estado de estoque devolvido (`N_PAGO`, `CANCELADO`, `REEMBOLSADO`).
  - É **reservado de novo** em transição de estado devolvido para estado reservado.
- `rejected` do Mercado Pago **não altera o status**: o pedido continua `PEDIDO`, o estoque permanece reservado e o cliente pode tentar pagar de novo; se não pagar em 1 hora, o job muda para `N_PAGO`.
- `cancelled` do Mercado Pago → `CANCELADO`.
- `refunded` e `charged_back` → **um único status novo: `REEMBOLSADO`**.
- Carrinho é limpo após a criação do pedido.
- `engraving: true` exige `engravingMale` e `engravingFemale`, cada um com até **14 caracteres**.
- `materialChoice` não é validado contra o produto (não valida se o produto é `PRATA` nem se o valor é permitido pela regra de negócio); o valor precisa apenas caber no enum do banco.
- Mercado Pago: **Checkout Pro** (Preference API + `init_point`).
- Pagamento via SDK oficial `mercadopago`; webhook valida assinatura com `WebhookSignatureValidator`.
- Job com `node-cron`.
- Back URLs do Checkout Pro:
  - sucesso: `${FRONTEND_URL}/checkout/sucesso`
  - falha: `${FRONTEND_URL}/checkout/falha`
  - pendente: `${FRONTEND_URL}/checkout/pendente`
- `paymentMethod` inicia como `"MERCADO_PAGO"` e é atualizado para o método informado pelo pagamento quando aprovado (ex.: `pix`, `visa`).
- Sem testes automatizados; verificação manual.

---

## 2. Mudanças de schema

### Enum de status

Adicionar `REEMBOLSADO` em `OrderStatus`:

```prisma
enum OrderStatus {
  PEDIDO
  N_PAGO
  PAGO
  ENVIADO
  ENTREGUE
  CANCELADO
  REEMBOLSADO
}
```

### `Order`

Adicionar:

```prisma
shippingPrice            Decimal   @map("shipping_price") @db.Decimal(10, 2) @default(0)
mercadoPagoPreferenceId  String?   @map("mercado_pago_preference_id")
mercadoPagoPaymentId     String?   @map("mercado_pago_payment_id")

@@index([status, createdAt])
```

- `OrderItem` já atende: `productName`, `unitPrice`, `quantity`, `materialChoice`, `engraving`, `engravingMale`, `engravingFemale`.
- Aplicar com `npm run db:push` + `npm run db:generate`.
- Atenção: o `.env` local precisa estar com `SUPABASE_CONNECTION_STRING` no formato `postgresql://...` (o Prisma não aceita `postgresql+asyncpg://`).

### Classes de estoque

| Classe | Status | Estoque |
|---|---|---|
| Reservado | `PEDIDO`, `PAGO`, `ENVIADO`, `ENTREGUE` | já debitado |
| Devolvido | `N_PAGO`, `CANCELADO`, `REEMBOLSADO` | já devolvido |

Regra de alteração de status:
- `reservado → devolvido`: incrementar `Product.stock` pela quantidade de cada `OrderItem`.
- `devolvido → reservado`: decrementar `Product.stock` pela quantidade de cada `OrderItem`.
- mesma classe: não alterar estoque.
- feita em transação com atualização condicional pelo status atual para evitar dupla contagem em webhook/job concorrentes.

---

## 3. Endpoints e contratos

### Mensagens de resposta

Todas em pt-BR.

Erros planejados:
- `400 "Erro de validação"` + `issues`
- `400 "Carrinho vazio"`
- `400 "Itens do checkout não correspondem ao carrinho"`
- `400 "Transição de status inválida"` (se usado para validação de body; admin aceita qualquer status)
- `401 "Não autorizado"`
- `403 "Acesso negado"` / `403 "Origem inválida"`
- `404 "Pedido não encontrado"`
- `409 "Estoque insuficiente"`
- `409 "Produto indisponível"`
- `415 "Tipo de conteúdo não suportado"`
- `502 "Não foi possível gerar o pagamento"` (falha Mercado Pago; global oculta mensagem de status >= 500)

### Shape `Order` (resposta)

```json
{
  "id": "uuid",
  "status": "PEDIDO",
  "totalPrice": "319.90",
  "shippingPrice": "20.00",
  "paymentMethod": "MERCADO_PAGO",
  "paidAt": null,
  "address": "Rua X",
  "city": "São Paulo",
  "state": "SP",
  "zipCode": "01001000",
  "complement": "Apto 1",
  "items": [
    {
      "id": "uuid",
      "productId": "uuid",
      "productName": "Anel massa",
      "unitPrice": "22.00",
      "quantity": 2,
      "materialChoice": "PRATA_925",
      "engraving": true,
      "engravingMale": "João",
      "engravingFemale": "Maria"
    }
  ],
  "createdAt": "...",
  "updatedAt": "..."
}
```

Decimais sempre como string com 2 casas. Admin inclui também `user: { id, name, email }` (e pode incluir `mercadoPagoPreferenceId`/`mercadoPagoPaymentId` se útil).

---

### `POST /checkout`

Autenticado (`requireAuth` + `requireTrustedOrigin` + JSON).

Body:

```json
{
  "address": "Rua X",
  "city": "São Paulo",
  "state": "SP",
  "zipCode": "01001000",
  "complement": "Apto 1",
  "items": [
    {
      "productId": "uuid",
      "materialChoice": "PRATA_925",
      "engraving": true,
      "engravingMale": "João",
      "engravingFemale": "Maria"
    }
  ]
}
```

Validação:
- `address`: 1–200
- `city`: 1–100
- `state`: 2 letras (UF)
- `zipCode`: `^\d{5}-?\d{3}$`
- `complement`: opcional, até 200
- `items`: array mínimo 1; `productId` UUID; `materialChoice` opcional (`PRATA_925`/`PRATA_950`), sem validar contra `Product.material`; `engraving` boolean default `false`; `engravingMale`/`engravingFemale` até 14 chars cada e obrigatórios quando `engraving = true`.
- `items` deve ter exatamente os mesmos `productId`s dos itens do carrinho (sem faltar, sobrar ou repetir).
- Carrinho vazio → `400`.
- Produto inativo → `409 "Produto indisponível"`.
- Estoque insuficiente → `409 "Estoque insuficiente"`.

Frete:
- Função `calculateShipping(address)` no `order.service.js`, exportada, recebendo o endereço e retornando o preço (por enquanto mock fixo, ex.: `"20.00"`).
- Fácil de trocar por cálculo real depois.

Fluxo:
1. Ler carrinho + itens + produtos + usuário.
2. Validar endereço e customizações; validar correspondência com o carrinho.
3. Calcular `shippingPrice` e `totalPrice = Σ(unitPrice * quantity) + shippingPrice` no servidor. Nunca confiar em preço vindo do cliente.
4. Gerar `orderId = randomUUID()`.
5. Criar preferência no Mercado Pago (Checkout Pro) com `external_reference = orderId`, itens (produtos + item de frete), payer (`email`, `name`), `notification_url`, `back_urls`, `auto_return: "approved"`, `currency_id: "BRL"`; salvar `preference.id` e `init_point`.
6. Transação no banco:
   - revalidar e reservar estoque com atualização condicional (`stock >= quantity`); se falhar → `409` e rollback.
   - criar `Order` (`id = orderId`, `status = PEDIDO`, `paymentMethod = "MERCADO_PAGO"`, `shippingPrice`, `totalPrice`, endereço, `mercadoPagoPreferenceId`) + `OrderItem`s com snapshot (`productName`, `unitPrice`, `quantity`, customizações).
   - limpar carrinho do usuário (`Cart` deletado, `CartItem` em cascata).
7. Responder `201`:

```json
{
  "order": { },
  "initPoint": "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=..."
}
```

Erros: `400`, `401`, `403`, `409`, `415`, `502`.

Observação: se a preferência for criada e a transação do banco falhar, a preferência fica órfã (sem pedido e sem link entregue ao cliente); nada é cobrado. Aceitável para o MVP.

### `GET /orders`

- Autenticado; lista somente pedidos do próprio usuário (`userId = req.user.id`).
- Query: `page` (default 1), `limit` (1–100, default 20), `status` opcional (enum `OrderStatus`).
- Ordenação `createdAt desc`; itens inclusos.
- Resposta `200`:

```json
{
  "data": [ /* Order[] */ ],
  "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

### `GET /orders/:id`

- Autenticado; só retorna pedido do próprio usuário.
- UUID inválido → `400`; não encontrado ou de outro usuário → `404 "Pedido não encontrado"`.
- Resposta `200 { "order": Order }`.

### `GET /admin/orders`

- Admin (`requireTrustedOrigin`, `requireAuth`, `requireRole('ADMIN')`).
- Query: `page`, `limit`, `status` (opcional), `userId` (UUID opcional), `createdFrom`/`createdTo` (ISO date opcional).
- Ordenação `createdAt desc`; resposta `{ data: Order[], meta }` com `user: { id, name, email }` em cada pedido.
- `400` query inválida.

### `GET /admin/orders/:id`

- Admin; detalhe do pedido (inclui `user` e itens) ou `404 "Pedido não encontrado"`.

### `PATCH /admin/orders/:id/status`

- Admin + JSON obrigatório (`requireJson`).
- Body: `{ "status": "ENVIADO" }` — aceita **qualquer** valor de `OrderStatus`.
- Admin pode mudar de qualquer status para qualquer status:
  - mesmo status: no-op, `200 { "order": Order }`;
  - transição de classe de estoque: aplica débito/crédito de estoque conforme tabela da seção 2 (sem bloquear a mudança por falta de estoque; estoque pode ficar negativo se for forçado pelo admin).
- `400` status inválido; `404` pedido inexistente.
- A alteração e o ajuste de estoque são feitos na mesma transação.

### `POST /webhooks/mercado-pago`

- Público: sem `requireAuth`, sem `requireTrustedOrigin`, sem `requireJson`.
- Recebe POST JSON do Mercado Pago (query `data.id`, `type`, headers `x-signature`, `x-request-id`; body contém `data.id`, `type`, `action`).
- Assinatura:
  - usar `WebhookSignatureValidator.validate({ xSignature, xRequestId, dataId, secret })` do SDK com `MERCADO_PAGO_WEBHOOK_SECRET`.
  - inválida/ausente → `401`.
  - `dataId = req.query['data.id'] ?? req.body?.data?.id`.
- Só processa `type === 'payment'`; outros tipos → `200` sem efeito.
- Busca o pagamento real na API (`Payment.get({ id })`); nunca confia apenas no body.
- `external_reference` do pagamento → `order.id`.
- Salva `mercadoPagoPaymentId` no pedido.
- Transições:

| Status MP | Status do pedido | Ações |
|---|---|---|
| `approved` | `PAGO` (de `PEDIDO`/`N_PAGO`; idempotente se já `PAGO`) | `paidAt` = data de aprovação (se ainda nulo); `paymentMethod` = `payment_method_id` (se existir) |
| `pending`, `in_process`, `authorized`, `in_mediation` | sem mudança | — |
| `cancelled` | `CANCELADO` (de `PEDIDO`/`N_PAGO`; idempotente se já `CANCELADO`) | devolve estoque se estava reservado |
| `rejected` | sem mudança (`PEDIDO`) | permite nova tentativa; job encerra em 1h |
| `refunded` ou `charged_back` | `REEMBOLSADO` (de `PAGO`/`ENVIADO`/`ENTREGUE`; idempotente se já `REEMBOLSADO`) | devolve estoque |

- Pedido não encontrado / pagamento sem `external_reference`: logar e responder `200` (evita retries inúteis).
- Erro transitório ao consultar MP: responder `500` para o MP tentar novamente.
- Sempre responder `200` após processar com sucesso.

---

## 4. Job de expiração

Arquivo `src/jobs/order-timeout.job.js`:

- `node-cron` com expressão vinda de `ORDER_TIMEOUT_JOB_SCHEDULE` (default `*/10 * * * *`).
- A cada execução:
  - `cutoff = now - 1 hora`.
  - buscar pedidos `status = PEDIDO` e `createdAt < cutoff` com itens.
  - para cada pedido, chamar `changeOrderStatus(orderId, 'N_PAGO', { allowedFrom: ['PEDIDO'] })` (transação condicional; devolve estoque por item).
  - logar erros e continuar; evitar execuções sobrepostas com flag `running`.
- `startOrderTimeoutJob()` chamado em `src/server.js`; parar a task no shutdown.
- Pode rodar imediatamente no startup e depois no cron (idempotente).

---

## 5. Serviços e estrutura

### Novos arquivos

```
src/modules/orders/
  order.routes.js              # /orders (GETs do usuário)
  admin-order.routes.js        # /admin/orders (GETs + PATCH status)
  order.controller.js
  admin-order.controller.js
  order.service.js             # checkout, listagens, changeOrderStatus, calculateShipping
  order.schemas.js             # checkout, query, params, status
  mercado-pago.service.js      # client, criar preferência, buscar pagamento, validar assinatura
  webhook.routes.js ou src/modules/webhooks/webhook.routes.js
  webhook.controller.js
src/utils/public-order.js      # serialize Order / OrderItem (decimais 2 casas)
src/jobs/order-timeout.job.js

docs/checkout-plan.md          # este plano
```

### Editados

```
prisma/schema.prisma           # OrderStatus REEMBOLSADO, Order.shippingPrice, MP ids, índice [status, createdAt]
src/config/env.js              # MERCADO_PAGO_ACCESS_TOKEN, MERCADO_PAGO_WEBHOOK_SECRET, BACKEND_PUBLIC_URL, ORDER_TIMEOUT_JOB_SCHEDULE
.env.example                   # novas variáveis
src/app.js                     # monta /checkout, /orders, /admin/orders, /webhooks
src/server.js                  # inicia/para o job
package.json / package-lock.json # mercadopago, node-cron
AGENTS.md                      # seção Orders/Checkout/Mercado Pago, estrutura, envs
```

### Dependências

```
npm install mercadopago node-cron
```

### Envs novas

| Var | Regra | Uso |
|---|---|---|
| `MERCADO_PAGO_ACCESS_TOKEN` | `z.string().min(1)` obrigatória | SDK Mercado Pago |
| `MERCADO_PAGO_WEBHOOK_SECRET` | `z.string().min(1)` obrigatória | validação `x-signature` |
| `BACKEND_PUBLIC_URL` | `z.url()` obrigatória | montar `notification_url` |
| `ORDER_TIMEOUT_JOB_SCHEDULE` | string default `*/10 * * * *` | cron do job de expiração |

### Serviços — detalhes

- **`mercado-pago.service.js`**
  - Client `new MercadoPago({ accessToken })`.
  - `createPreference({ order, items, shippingPrice, payer })`
    - `items`: `{ id: productId, title: productName, quantity, unit_price: Number(unitPrice), currency_id: 'BRL' }`
    - frete como item separado `{ id: 'shipping', title: 'Frete', quantity: 1, unit_price: Number(shippingPrice), currency_id: 'BRL' }`
    - `payer: { email, name }`
    - `external_reference: order.id`
    - `notification_url: `${BACKEND_PUBLIC_URL}/webhooks/mercado-pago``
    - `back_urls` das rotas do frontend
    - `auto_return: 'approved'`
    - retorna `{ preferenceId, initPoint }`
  - `getPayment(paymentId)` → SDK `Payment.get`.
  - `validateWebhookSignature({ xSignature, xRequestId, dataId })`.
- **`order.service.js`**
  - `calculateShipping(address)` → mock `"20.00"` (exportada separadamente).
  - `createCheckout(userId, input)` → fluxo da seção 3.
  - `listUserOrders(userId, filters)`, `getUserOrder(userId, orderId)`.
  - `listAdminOrders(filters)`, `getAdminOrder(orderId)`.
  - `changeOrderStatus(orderId, toStatus, { allowedFrom, paymentData } = {})` → transação condicional com ajuste de estoque por classe.
- **`public-order.js`**
  - `toPublicOrder(order)` com decimais `toFixed(2)` e itens.
  - `toAdminOrder(order)` inclui `user: { id, name, email }` e pode incluir ids do MP.

### Rotas

```js
// app.js
app.use('/checkout', checkoutRouter);        // POST /checkout (auth, user)
app.use('/orders', orderRouter);             // GET /orders, GET /orders/:id (auth, user)
app.use('/admin/orders', adminOrderRouter);  // GETs + PATCH status (admin)
app.use('/webhooks', webhookRouter);         // POST /webhooks/mercado-pago (público)
```

- `checkoutRouter` e `orderRouter` usam `requireAuth`; mutação de checkout usa `requireTrustedOrigin` + `requireJson`.
- `adminOrderRouter` usa `requireTrustedOrigin`, `requireAuth`, `requireRole('ADMIN')`; PATCH usa `validateParams`, `requireJson`, `validateBody`.
- `webhookRouter` não usa auth/origin/JSON-only; assinatura própria.
- O endpoint `/checkout` não cria `GET`; o acompanhamento é por `GET /orders`.

---

## 6. Segurança / casos de borda

- **Preço**: sempre calculado no servidor com preços atuais do `Product`; `OrderItem.unitPrice` é snapshot no momento do checkout.
- **Estoque**: checkout valida e debita atomicamente; webhook/job/admin ajustam por classe de status em transação condicional; revisões idempotentes não duplicam estoque.
- **Pedido**: cliente não tem rota de alteração/exclusão; admin altera status via rota autenticada e com `Origin` validado.
- **Webhook**: validação HMAC do MP via SDK; não confia no body para status; busca pagamento na API; respostas idempotentes; `401` em assinatura inválida.
- **Mercado Pago**: `external_reference` = `order.id`; salvar `mercadoPagoPreferenceId` e `mercadoPagoPaymentId`; chamadas externas fora da transação; falha na criação da preferência mantém carrinho e não cria pedido.
- **Frete**: função separada/mockada; troca futura por API real sem alterar contrato do checkout.
- **Carrinho**: limpo na mesma transação que cria o pedido; se a transação falhar, carrinho permanece.
- **Cron**: flag para evitar execução concorrente; transação por pedido; `clear` no shutdown.
- **Admin**: qualquer transição é aceita; estoque segue classe do status; se admin forçar estado reservado sem estoque, `stock` pode ficar negativo (comportamento explícito).
- **Env**: valores do MP obrigatórios; `BACKEND_PUBLIC_URL` precisa ser acessível pelo Mercado Pago para o webhook.

---

## 7. Verificação manual (sem testes automatizados)

- `POST /checkout` sem cookie → `401`; sem Origin válida → `403`; Content-Type não-JSON → `415`.
- Carrinho vazio → `400`; itens divergentes do carrinho → `400`; gravação sem os dois textos ou com > 14 chars → `400`; produto inativo → `409`; estoque insuficiente → `409`.
- Checkout válido → `201` com `order.status = PEDIDO`, `totalPrice` igual a `produtos + frete`, `shippingPrice` preenchido, `order.items` com snapshot/customizações, carrinho limpo, estoque decrementado, `mercadoPagoPreferenceId` salvo e `initPoint` retornado.
- `GET /orders` e `GET /orders/:id`: listar/retornar só pedidos do próprio usuário; pedido de outro → `404`; paginação/filtro `status`.
- Admin: `GET /admin/orders`/`:id` com filtros; `PATCH /admin/orders/:id/status` para qualquer status; conferir débito/crédito de estoque nas mudanças de classe; `400` status inválido; `404` pedido inexistente.
- Job: criar pedido e voltar `created_at` em mais de 1h no banco; rodar job; conferir `PEDIDO → N_PAGO` e estoque devolvido; rodar de novo sem efeito.
- Webhook:
  - assinatura inválida → `401`;
  - tipo diferente de `payment` → `200` sem efeito;
  - `approved` de `PEDIDO`/`N_PAGO` → `PAGO`, `paidAt`, `paymentMethod` atualizado, estoque coerente (débito se veio de `N_PAGO`);
  - `rejected` → pedido continua `PEDIDO`;
  - `cancelled` → `CANCELADO` + estoque devolvido;
  - `refunded`/`charged_back` → `REEMBOLSADO` + estoque devolvido;
  - notificações repetidas não duplicam efeito.

---

## 8. Ordem de implementação

1. Schema: `OrderStatus.REEMBOLSADO`, `Order.shippingPrice`, `Order.mercadoPagoPreferenceId`, `Order.mercadoPagoPaymentId`, índice `[status, createdAt]`; `db:push` + `db:generate`.
2. Dependências: `npm install mercadopago node-cron`.
3. Envs em `src/config/env.js` e `.env.example`.
4. `src/utils/public-order.js` (serialização de pedidos e itens).
5. `src/modules/orders/order.schemas.js`.
6. `src/modules/orders/mercado-pago.service.js` (client, preferência, pagamento, assinatura).
7. `src/modules/orders/order.service.js` (checkout, `calculateShipping`, listagens, `changeOrderStatus`/estoque).
8. `src/modules/orders/order.controller.js`, `admin-order.controller.js`, rotas `/checkout`, `/orders`, `/admin/orders`.
9. `src/modules/webhooks/webhook.controller.js` + `webhook.routes.js`.
10. `src/jobs/order-timeout.job.js` + integração em `src/server.js` (start/stop).
11. `src/app.js` montar rotas.
12. Verificação manual da seção 7.
13. Atualizar `AGENTS.md` (seção Orders/Checkout/Mercado Pago, envs, estrutura) e este plano se algo mudar.

---

## 9. Fora de escopo (por enquanto)

- Checkout transparente (Pix/cartão direto na API do Mercado Pago).
- Atualização/deleção de pedido pelo cliente.
- Pagamento parcial, múltiplos pagamentos, estorno automático pela API do MP (admin só muda status local).
- Integração real de cálculo de frete (mock por enquanto).
- Reserva de estoque em pedido sem pagamento por tempo diferente de 1h.
- E-mail/notificações ao cliente.
- Cupons/descontos.
- Webhook de outros tópicos do Mercado Pago (`merchant_order`, etc.) — apenas `payment`.
- Idempotência de checkout duplicado por clique repetido (pode ser hardening futuro).
- Endpoints de relatórios/financeiro.
- Testes automatizados.
