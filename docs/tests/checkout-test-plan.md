# Plano de Testes — Checkout, Pedidos, Admin Orders, Webhook e Job

> Baseado na especificação: `docs/checkout-plan.md`
> Plano de implementação: `docs/checkout-implementation-plan.md`
> Abordagem: TDD (testes escritos antes da implementação; permanecem vermelhos até o agente de código implementar).

---

## 1. Objetivo

Cobrir os contratos e regras de negócio de:

- `POST /checkout` — criação do pedido, validação, segurança, cálculo de preço/frete, estoque, limpeza do carrinho e integração com Mercado Pago
- `GET /orders` e `GET /orders/:id` — pedidos do próprio usuário, isolamento, filtros e paginação
- `GET /admin/orders`, `GET /admin/orders/:id` e `PATCH /admin/orders/:id/status` — autorização, listagem, detalhe e transições com ajuste de estoque
- `POST /webhooks/mercado-pago` — assinatura, consulta do pagamento, transições de status, idempotência e erros
- Job de expiração (`runOrderTimeoutJob`)
- Unidades puras: schemas de pedido, serializador `public-order`, frete mock

O foco é **encontrar erros**, com resultado esperado derivado de `docs/checkout-plan.md`, não da implementação.

---

## 2. Filosofia aplicada

- Testes escritos antes do código; devem falhar enquanto a implementação não existir.
- Resultado esperado derivado da especificação.
- Entradas inválidas, valores-limite, estados inesperados e segurança com o mesmo peso de caminhos felizes.
- Sem mock da lógica de negócio; apenas o serviço externo do Mercado Pago é fakeado.
- Banco SQLite isolado e descartável; ambiente de teste não usa `.env`/Supabase/MP reais.
- Mensagens de erro em pt-BR são contrato, mas os testes validam apenas o status code.

---

## 3. Escopo e análise de risco

| Risco | Impacto | Prioridade | Casos principais |
| --- | --- | --- | --- |
| Venda sem estoque / estoque negativo indevido | Crítico | Crítica | `CHECKOUT-STOCK-001/002`, `CHECKOUT-EMPTY-001/002`, `CHECKOUT-MP-001` |
| Compra de produto inativo | Alto | Alta | `CHECKOUT-PRODUCT-001` |
| Preço/quantidade/estoque controlados pelo cliente | Crítico (financeiro) | Crítica | `CHECKOUT-PRICE-001`, `CHECKOUT-CALC-001`, `ORDER-SCHEMA-*` |
| Carrinho não limpo ou limpo para outro usuário | Crítico | Crítica | `CHECKOUT-FLOW-001`, `CHECKOUT-CART-001` |
| Usuário comum acessando endpoint admin | Crítico (segurança) | Crítica | `CHECKOUT-ADMIN-001`, `ADMIN-ORDER-STATUS-007` |
| Pedido de outro usuário vazando | Crítico | Crítica | `ORDERS-GET-004`, `ORDERS-LIST-003` |
| Webhook sem validação/confiando no body | Crítico | Crítica | `WEBHOOK-SIG-001`, `WEBHOOK-IGNORE-001`, `WEBHOOK-TRUST-001` |
| Transições de status erradas/estoque duplicado em webhook/job/admin | Crítico | Crítica | `WEBHOOK-PAY-*`, `WEBHOOK-CANCEL-*`, `WEBHOOK-REFUND-*`, `ADMIN-ORDER-STATUS-*`, `ORDER-JOB-*` |
| Validação de body/query/params | Médio/Alto | Média | `ORDER-SCHEMA-*`, `CHECKOUT-VALIDATION-*`, `ORDERS-LIST-005`, `ADMIN-ORDER-LIST-006` |
| Item/quantidade/endereço divergentes | Alto | Alta | `CHECKOUT-ITEMS-001..004`, `CHECKOUT-EMPTY-*` |
| Falha do Mercado Pago deixando pedido/estoque inconsistentes | Alto | Alta | `CHECKOUT-MP-001`, `WEBHOOK-ERROR-001` |
| Origin/JSON/auth ausentes nas rotas corretas | Alto | Alta | `CHECKOUT-AUTH-*`, `CHECKOUT-ORIGIN-*`, `CHECKOUT-JSON-001`, `ADMIN-ORDER-STATUS-006/007` |
| Serialização de decimais/itens/user | Médio | Média | `ORDER-SERIAL-*`, `ORDERS-LIST-003`, `ADMIN-ORDER-LIST-001` |
| Job idempotente e restrito a PEDIDO antigo | Alto | Alta | `ORDER-JOB-001..004` |

---

## 4. Estratégia: Unitário vs Integração

| Tipo | Arquivos | O que cobre |
| --- | --- | --- |
| **Unitário** | `tests/unit/order.schemas.test.js`, `tests/unit/public-order.test.js`, `tests/unit/order.shipping.test.js` | Schemas Zod, serialização de pedidos, frete mock |
| **Integração** | `tests/integration/checkout.test.js`, `checkout.validation.test.js`, `orders.test.js`, `admin-orders.test.js`, `webhook.test.js`, `order-timeout.job.test.js` | HTTP real via Supertest + middlewares + Prisma/SQLite; Mercado Pago mockado; job via `runOrderTimeoutJob` |

Regras:

- Integração usa banco SQLite real (`tests/integration/.tmp/test.db`) e fixtures reais; sem mockar service/controller.
- O único fake de serviço externo é `src/modules/orders/mercado-pago.service.js`, via `tests/integration/helpers/mercado-pago-fake.js` (`vi.mock`).
- `calculateShipping` retorna `"20.00"` (mock de frete) e é validado tanto unitariamente quanto nos fluxos de checkout.
- Cada teste é independente: cleanup global apaga `OrderItem`, `Order`, `CartItem`, `Cart`, `ProductMedia`, `Product`, `RefreshToken`, `User`.

---

## 5. Ambiente de testes

- Stack: Vitest 5, Supertest, Prisma 7 + `@prisma/adapter-better-sqlite3`.
- `prisma/schema.test.prisma`: inclui `Order` e `OrderItem` (SQLite: `status String`, `shippingPrice`, ids MP, relação com `User`/`Product`).
- `tests/support/env.js`: valores dummy para `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET`, `BACKEND_PUBLIC_URL`, `ORDER_TIMEOUT_JOB_SCHEDULE`.
- `tests/integration/helpers/checkout.js`: `createOrderFixture`, `checkoutBody`, `checkoutRequest`, `adminOrdersRequest`, `adminOrderRequest`, `adminOrderStatusRequest`, `mercadoPagoWebhookRequest`.
- `tests/integration/helpers/mercado-pago-fake.js`: `createPreference`, `getPayment`, `validateWebhookSignature` mockáveis.
- Contratos de exports exigidos do código de produção estão em `docs/checkout-implementation-plan.md` §2.3.

---

## 6. Matriz de testes

### 6.1 Unitários — `order.schemas` (`ORDER-SCHEMA-*`)

| ID | Tipo | Caso | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- |
| **ORDER-SCHEMA-001** | Unit | Checkout mínimo válido; extras removidos | body válido + `totalPrice`, `shippingPrice`, item `price`/`quantity` | Parse OK; `engraving` default `false`; extras removidos | §3 checkout schema | Partição válida / financeiro |
| **ORDER-SCHEMA-002** | Unit | `address` 1–200 | `'A'`, 200, `''`, 201 | Limites válidos passam; vazios/excedentes falham | §3 address 1–200 | Valor-limite |
| **ORDER-SCHEMA-003** | Unit | `city` 1–100 e `state` 2 letras | `'S'`, 100, `''`, 101; `'SP'`, `'S'`, `'SPX'`, `'12'`, `''` | Limites corretos | §3 city/state | Valor-limite + partição inválida |
| **ORDER-SCHEMA-004** | Unit | `zipCode` `^\d{5}-?\d{3}$` | `01001-000`, `01001000`, `0100`, `01001-00`, `abcde-fgh` | Dois formatos válidos passam; demais falham | §3 zipCode | Particionamento |
| **ORDER-SCHEMA-005** | Unit | `items` mínimo 1 e `productId` UUID | `[]`, ausente, `nao-uuid` | Falha em todos | §3 items/productId | Partição inválida |
| **ORDER-SCHEMA-006** | Unit | `engraving` exige os dois textos ≤14 | true + dois textos 14; faltando um/ambos; 15 chars | Só caso completo ≤14 passa | §3 engraving | Valor-limite + tabela de decisão |
| **ORDER-SCHEMA-007** | Unit | `materialChoice` opcional `PRATA_925`/`PRATA_950` | ausente, dois válidos, `PRATA`, `OURO`, etc. | Opcional e apenas enum aceito | §3 materialChoice | Particionamento |
| **ORDER-SCHEMA-008** | Unit | `listOrdersQuerySchema` defaults/coerção/limites | `{}`, `page=2&limit=100&status=PAGO`, page 0/limit 0/101/status inválido/abc | Defaults `1/20`; válidos coagidos; inválidos falham | §3 GET /orders query | Valor-limite |
| **ORDER-SCHEMA-009** | Unit | `adminListOrdersQuerySchema` filtros | status, userId, createdFrom/createdTo `YYYY-MM-DD`, limit; inválidos | Válidos passam; inválidos falham | §3 GET /admin/orders query | Partição inválida |
| **ORDER-SCHEMA-010** | Unit | `orderIdParamSchema` UUID | UUID, `abc`, `''`, `null` | Só UUID passa | §3 params | Partição inválida |
| **ORDER-SCHEMA-011** | Unit | `updateOrderStatusSchema` todos os status | 7 status + inválido + ausente | Todos válidos passam (inclui `REEMBOLSADO`); inválidos falham | §2/§3 status | Particionamento |

### 6.2 Unitários — `public-order` (`ORDER-SERIAL-*`)

| ID | Tipo | Caso | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- |
| **ORDER-SERIAL-001** | Unit | `toPublicOrder` shape público e snapshots | Pedido com item/user/decimais | Campos do pedido + item snapshot; decimais 2 casas; sem `user`/`userId` | §3 shape Order | Contrato de saída |
| **ORDER-SERIAL-002** | Unit | `toAdminOrder` inclui `user` | Pedido com user | `user: { id, name, email }` + mesmos campos/decimais | §3 shape admin | Contrato de saída |
| **ORDER-SERIAL-003** | Unit | Decimais zero, `paidAt` e frete | total 0, frete 0, `paidAt` Date | `"0.00"`, `"0.00"`, `paidAt` preservado (Date ou ISO) | §3 decimais/paidAt | Valor nulo/limite |
| **ORDER-SERIAL-004** | Unit | Múltiplos itens preservados | Dois itens com decimais distintos | Ordem e campos preservados; `unitPrice` 2 casas | §3 items | Contrato |

### 6.3 Unitários — frete (`ORDER-SHIPPING-*`)

| ID | Tipo | Caso | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- |
| **ORDER-SHIPPING-001** | Unit | `calculateShipping` mock | Endereço válido | Retorna `"20.00"` | §3 Frete mock | Contrato |

### 6.4 Integração — Checkout estoque/produto/fluxo (`CHECKOUT-STOCK/PRODUCT/FLOW`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **CHECKOUT-STOCK-001** | Int | Produto com estoque 0 | Item no carrinho; `stock=0` | `POST /checkout` | `409`; 0 pedidos/itens; carrinho preservado; estoque 0 | §3 estoque insuficiente | Valor-limite zero / crítico |
| **CHECKOUT-STOCK-002** | Int | Estoque 2, quantidade 3 | Item qty 3; `stock=2` | `POST /checkout` | `409`; 0 pedidos/itens; carrinho intacto; estoque 2 | §3 checkout/estoque | Limite / crítico |
| **CHECKOUT-PRODUCT-001** | Int | Produto inativo | Item no carrinho; `active=false` | `POST /checkout` | `409`; 0 pedidos; carrinho intacto; estoque inalterado | §3 produto indisponível | Transição de estado |
| **CHECKOUT-FLOW-001** | Int | Smoke compra → webhook approved → carrinho apagado | Produto 100.00, estoque 5, carrinho qty 2; `createPreference`/`getPayment` mockados | `POST /checkout`; depois `POST /webhooks/mercado-pago` approved | `201 { order, initPoint }`; pedido `PEDIDO`; total `220.00`/frete `20.00`; snapshot; estoque `3`; carrinho apagado; webhook `200`, pedido `PAGO`, `paidAt`, `paymentMethod: pix`, `mercadoPagoPaymentId`, estoque `3`, carrinho vazio | §3 checkout + webhook approved | Fluxo ponta a ponta |

### 6.5 Integração — Checkout validação/segurança/cálculo (`CHECKOUT-AUTH/ORIGIN/JSON/EMPTY/ITEMS/VALIDATION/PRICE/MP/CALC/CART`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **CHECKOUT-AUTH-001** | Int | Sem autenticação | — | `POST /checkout` | `401`; 0 pedidos | §3 requireAuth | Partição inválida |
| **CHECKOUT-AUTH-002** | Int | Token inválido/expirado | — | `POST /checkout` | `401`; 0 pedidos | §3 requireAuth | Temporal/partição |
| **CHECKOUT-ORIGIN-001** | Int | Origin inválida | Usuário autenticado | `POST /checkout` com Origin evil | `403`; 0 pedidos | §3 requireTrustedOrigin | Segurança / BUG-CART-001 conhecido |
| **CHECKOUT-ORIGIN-002** | Int | Sem Origin/Referer | Usuário autenticado | `POST /checkout` sem Origin | `403`; 0 pedidos | §3 requireTrustedOrigin | Segurança |
| **CHECKOUT-JSON-001** | Int | Content-Type não-JSON | Usuário autenticado | `POST /checkout` text/plain | `415`; 0 pedidos | §3 requireJson | Partição inválida |
| **CHECKOUT-EMPTY-001** | Int | Usuário sem carrinho | Sem Cart | `POST /checkout` | `400`; 0 pedidos; 0 itens | §3 Carrinho vazio | Estado inicial |
| **CHECKOUT-EMPTY-002** | Int | Carrinho existente vazio | Cart sem itens | `POST /checkout` | `400`; 0 pedidos; Cart permanece | §3 Carrinho vazio | Valor-limite |
| **CHECKOUT-ITEMS-001** | Int | Body sem item do carrinho | Cart com 2 produtos | Body só com 1 | `400`; 0 pedidos; 2 itens no carrinho | §3 correspondência | Faltando |
| **CHECKOUT-ITEMS-002** | Int | Body com item extra | Cart com A | Body A + B extra | `400`; 0 pedidos | §3 correspondência | Sobrando |
| **CHECKOUT-ITEMS-003** | Int | Body com productId duplicado | Cart com A | Body A,A | `400`; 0 pedidos | §3 correspondência | Repetido |
| **CHECKOUT-ITEMS-004** | Int | Mesmos productIds em ordem diferente | Cart com A,B | Body [B,A] | `201`; 2 itens; carrinho limpo | §3 mesmos productIds | Ordem irrelevante |
| **CHECKOUT-VALIDATION-001** | Int | Endereço/cidade/UF/CEP inválidos | Cart válido | Variações inválidas de endereço | `400` em todas; 0 pedidos | §3 validação | Valor-limite/partição |
| **CHECKOUT-VALIDATION-002** | Int | Engraving inválido/>14 | Cart válido | true sem textos, 15 chars | `400` em todos; 0 pedidos | §3 engraving | Valor-limite |
| **CHECKOUT-VALIDATION-003** | Int | `materialChoice` inválido | Cart válido | `OURO` | `400`; 0 pedidos | §3 materialChoice | Partição inválida |
| **CHECKOUT-PRICE-001** | Int | Preço/quantidade/total do body ignorados | Produto 50.00, carrinho qty 2 | Body com price/quantity/total falsos | `201`; total `120.00`, frete `20.00`, unit `50.00`, qty `2`; estoque `3` | §6 preço do servidor | Injeção financeira / crítico |
| **CHECKOUT-MP-001** | Int | Falha ao criar preferência | Carrinho válido; `createPreference` rejeita | `POST /checkout` | `502`; 0 pedidos/itens; carrinho e estoque preservados | §3/§6 MP | Erro externo |
| **CHECKOUT-CALC-001** | Int | Múltiplos itens e frete | Produto 19.99 qty2 e 0.10 qty3, estoques 5/4 | `POST /checkout` | `201`; total `60.28`; frete `20.00`; unit `19.99`/`0.10`; estoques 3/1; carrinho limpo | §3 servidor/frete | Precisão decimal |
| **CHECKOUT-CART-001** | Int | Limpa só o carrinho do comprador | Usuários A/B com carrinhos | Checkout A | A sem Cart; B mantém itens | §6 carrinho/isolamento | Isolamento / crítico |

### 6.6 Integração — Checkout autorização admin (`CHECKOUT-ADMIN-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **CHECKOUT-ADMIN-001** | Int | Usuário comum não vê vendas | role USER | `GET /admin/orders` e `GET /admin/orders/:id` | `403` em ambos | §3 rota admin | Role / segurança |
| **CHECKOUT-ADMIN-002** | Int | Anônimo no endpoint admin | sem cookie | `GET /admin/orders` | `401` | §3 requireAuth | Partição inválida |
| **CHECKOUT-ADMIN-003** | Int | Admin lista vendas vazias | role ADMIN; sem pedidos | `GET /admin/orders` | `200 { data: [], meta: {page:1,limit:20,total:0,totalPages:0} }` | §3/§4 meta | Caminho feliz auth |

### 6.7 Integração — Pedidos do cliente (`ORDERS-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ORDERS-LIST-001** | Int | Sem auth | — | `GET /orders` | `401` | §3 auth | Partição inválida |
| **ORDERS-LIST-002** | Int | Lote vazio | Usuário sem pedidos | `GET /orders` | `200 data:[]`, meta `1/20/0/0` | §3 listagem | Estado vazio |
| **ORDERS-LIST-003** | Int | Só pedidos próprios, ordem e shape | A com 2, B com 1 | `GET /orders` (A) | Ordenação `createdAt desc`; sem pedido de B; shape público, itens, sem user | §3 listagem/§6 | Isolamento / crítico |
| **ORDERS-LIST-004** | Int | Paginação | 3 pedidos | `?page=1&limit=2`, page 2 | Páginas e meta `total=3,totalPages=2` | §3 paginação | Valor-limite |
| **ORDERS-LIST-005** | Int | Filtro status e query inválida | Pedidos PEDIDO/PAGO | `?status=PAGO`; `status inválido`; `limit=101` | Filtra PAGO; inválidas `400` | §3 query | Partição |
| **ORDERS-GET-001** | Int | Pedido próprio | Pedido do usuário | `GET /orders/:id` | `200 { order }` shape público, sem user, itens | §3 detalhe | Caminho feliz |
| **ORDERS-GET-002** | Int | UUID inválido | — | `GET /orders/nao-uuid` | `400` | §3 params | Partição inválida |
| **ORDERS-GET-003** | Int | Próprio acessível; inexistente 404 | Pedido próprio existente | `GET` próprio; UUID aleatório | `200`; depois `404` | §3 404 | Anti-vacuousidade |
| **ORDERS-GET-004** | Int | Próprio acessível; de outro 404 | Pedidos A/B | A acessa de A; B acessa de A | `200`; depois `404` sem vazar id | §3/§6 isolamento | Isolamento / crítico |
| **ORDERS-GET-005** | Int | Sem auth no detalhe | — | `GET /orders/:id` sem cookie | `401` | §3 auth | Partição |
| **ORDERS-SEC-001** | Int | Cliente não atualiza/exclui | Pedido próprio | `GET` próprio 200; `PATCH` e `DELETE /orders/:id` | `404` em ambos; pedido inalterado | §1/§6 sem rota cliente | Segurança |

### 6.8 Integração — Admin orders (`ADMIN-ORDER-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ADMIN-ORDER-LIST-001** | Int | Lista todos, ordena desc, inclui user | A/B com pedidos | `GET /admin/orders` | Ordem desc; total/limites; `user {id,name,email}` | §3 admin list | Caminho feliz |
| **ADMIN-ORDER-LIST-002** | Int | Filtro status | PEDIDO/PAGO | `?status=PAGO` | Só PAGO | §3 query | Partição |
| **ADMIN-ORDER-LIST-003** | Int | Filtro userId | A/B | `?userId=A` | Só pedidos de A | §3 query | Partição |
| **ADMIN-ORDER-LIST-004** | Int | Filtro createdFrom/createdTo | Pedidos 10/20/30 dez | `createdFrom=2026-12-15&createdTo=2026-12-25` | Só pedido de 20 | §3 query ISO date | Range |
| **ADMIN-ORDER-LIST-005** | Int | Paginação | 3 pedidos | `page=1&limit=2` | 2 mais recentes; meta 1/2/3/2 | §3 paginação | Limite |
| **ADMIN-ORDER-LIST-006** | Int | Query inválida | Admin | status/userId/limit/createdFrom inválidos | `400` em cada | §3 validação | Partição inválida |
| **ADMIN-ORDER-GET-001** | Int | Detalhe de qualquer pedido com user | Pedido de cliente | `GET /admin/orders/:id` | `200 order` + `user` + itens | §3 admin detail | Caminho feliz |
| **ADMIN-ORDER-GET-002** | Int | UUID inválido | Admin | `GET /admin/orders/nao-uuid` | `400` | §3 params | Partição |
| **ADMIN-ORDER-GET-003** | Int | Existente acessível; inexistente 404 | Admin; pedido existente | GET existente; UUID aleatório | `200`; depois `404` | §3 404 | Anti-vacuousidade |
| **ADMIN-ORDER-STATUS-001** | Int | Mesma classe PEDIDO→PAGO | Pedido PEDIDO; estoque 10 | `PATCH status PAGO` | `200 PAGO`; estoque 10 | §2/§3 status | Classe estoque |
| **ADMIN-ORDER-STATUS-002** | Int | Reservado→devolvido PEDIDO→CANCELADO | 2 itens qty 2/1; estoques 5/4 | `PATCH CANCELADO` | `200`; status; estoques 7/5 | §2 classes estoque | Soma itens |
| **ADMIN-ORDER-STATUS-003** | Int | Devolvido→reservado N_PAGO→PEDIDO | Item qty3; estoque 1 | `PATCH PEDIDO` | `200`; estoque `-2` | §2/§6 admin pode negativo | Valor-limite |
| **ADMIN-ORDER-STATUS-004** | Int | Mesmo status no-op | ENVIADO; estoque 5 | `PATCH ENVIADO` | `200`; status igual; estoque 5 | §3 no-op | Idempotência parcial |
| **ADMIN-ORDER-STATUS-005** | Int | Status/UUID/inexistente | Admin | inválido/não UUID/UUID aleatório | `400`/`400`/`404` | §3 validação | Partição |
| **ADMIN-ORDER-STATUS-006** | Int | Non-JSON no PATCH | Admin; pedido PEDIDO | text/plain | `415`; status/estoque intactos | §3 requireJson | Segurança |
| **ADMIN-ORDER-STATUS-007** | Int | USER e anônimo no PATCH | Pedido existente | `PATCH` como USER e sem cookie | `403` e `401`; pedido intacto | §3 role/auth | Crítico segurança |

### 6.9 Integração — Webhook Mercado Pago (`WEBHOOK-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **WEBHOOK-SIG-001** | Int | Assinatura inválida | Pedido PEDIDO | `validate=false` | `401`; validate chamado; getPayment não; pedido/estoque intactos | §3 assinatura | Crítico |
| **WEBHOOK-IGNORE-001** | Int | Tipo não payment | Pedido PEDIDO | `type=merchant_order` | `200`; getPayment não chamado; sem efeito | §3 só payment | Partição |
| **WEBHOOK-TRUST-001** | Int | Body não confiável | Pedido PEDIDO; API retorna pending | body `status=approved`, API pending | `200`; status continua PEDIDO; paymentId salvo | §3 não confia no body | Segurança |
| **WEBHOOK-PENDING-001** | Int | Status pendentes | Pedido PEDIDO | pending/in_process/authorized/in_mediation | `200` em todos; status PEDIDO; paidAt nulo; estoque 10 | §3 tabela MP | Tabela de decisão |
| **WEBHOOK-REJECTED-001** | Int | Rejected | Pedido PEDIDO | payment rejected | `200`; status PEDIDO; paidAt nulo; estoque | §3 rejected | Estado |
| **WEBHOOK-PAY-001** | Int | Approved de PEDIDO | Pedido PEDIDO qty2; estoque 10 | payment approved pix/date | `200`; PAGO; paidAt ISO; paymentMethod pix; paymentId; estoque 10 | §3 approved | Transição principal |
| **WEBHOOK-PAY-002** | Int | Approved de N_PAGO | Pedido N_PAGO qty3; estoque 10 | approved | `200`; PAGO; estoque 7 (re-reserva) | §2/§3 classes | Ajuste estoque |
| **WEBHOOK-PAY-003** | Int | Approved idempotente em PAGO | Pedido PAGO com paidAt anterior | approved | `200`; PAGO; paidAt preservado; estoque 10 | §3 idempotente | Idempotência |
| **WEBHOOK-CANCEL-001** | Int | Cancelled de PEDIDO | Pedido PEDIDO qty2; estoque 10 | cancelled | `200`; CANCELADO; estoque 12 | §2/§3 cancelled | Devolução |
| **WEBHOOK-CANCEL-002** | Int | Cancelled idempotente | Pedido CANCELADO qty2; estoque 10 | cancelled | `200`; CANCELADO; estoque 10 | §3 idempotente | Não duplicar |
| **WEBHOOK-REFUND-001** | Int | Refunded de PAGO | Pedido PAGO qty2; estoque 10 | refunded | `200`; REEMBOLSADO; estoque 12 | §3 refunded | Devolução |
| **WEBHOOK-REFUND-002** | Int | Charged_back de ENTREGUE | Pedido ENTREGUE qty2; estoque 10 | charged_back | `200`; REEMBOLSADO; estoque 12 | §3 charged_back | Devolução |
| **WEBHOOK-REFUND-003** | Int | Refunded idempotente | Pedido REEMBOLSADO qty2; estoque 10 | refunded | `200`; REEMBOLSADO; estoque 10 | §3 idempotente | Não duplicar |
| **WEBHOOK-NOTFOUND-001** | Int | Pedido inexistente | Pedido local PEDIDO | payment external_reference desconhecido | `200`; pedido local inalterado | §3 not found 200 | Robustez |
| **WEBHOOK-NOREF-001** | Int | Sem external_reference | Pedido local PEDIDO | payment sem external_reference | `200`; sem efeito | §3 not found 200 | Robustez |
| **WEBHOOK-ERROR-001** | Int | Erro transitório MP | Pedido PEDIDO | getPayment rejeita | `500`; pedido/estoque intactos | §3 erro 500 | Retry MP |

### 6.10 Integração — Job de expiração (`ORDER-JOB-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra | Técnica / Risco |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **ORDER-JOB-001** | Int | PEDIDO >1h expira | Pedido PEDIDO 2h atrás qty2; estoque 10 | `runOrderTimeoutJob()` | Status `N_PAGO`; estoque 12 | §4 job | Corte temporal |
| **ORDER-JOB-002** | Int | PEDIDO recente intacto | Pedido PEDIDO 30min; estoque 10 | `runOrderTimeoutJob()` | Continua PEDIDO; estoque 10 | §4 cutoff 1h | Valor-limite |
| **ORDER-JOB-003** | Int | Status não PEDIDO antigos | PAGO/CANCELADO/REEMBOLSADO 2h | `runOrderTimeoutJob()` | Status e estoques inalterados | §4 só PEDIDO | Tabela de decisão |
| **ORDER-JOB-004** | Int | Execução repetida idempotente | Pedido PEDIDO 2h | `runOrderTimeoutJob()` 2x | N_PAGO; estoque 12 (não 14) | §4 idempotente | Repetição |

---

## 7. Mapeamento de bugs → testes

Nenhum bug novo registrado neste ciclo ainda (implementação ausente; todos os testes estão em vermelho TDD).

Bugs conhecidos de ciclos anteriores que podem afetar a suíte:
- `docs/bugs/auth.md` — BUG-001 (415 JSON em auth) e BUG-002 (`requireTrustedOrigin` bypass)
- `docs/bugs/cart.md` — BUG-CART-001 (`requireTrustedOrigin` bypass)
- `CHECKOUT-ORIGIN-001/002` também dependem da correção do bypass de `requireTrustedOrigin`.

---

## 8. Premissas

- `calculateShipping` retorna `"20.00"`.
- Query de listagens com defaults `page=1`, `limit=20`; `createdFrom`/`createdTo` aceitam ISO date `YYYY-MM-DD`.
- `PATCH /admin/orders/:id/status` aceita qualquer `OrderStatus`; ajuste de estoque por classe reservado/devolvido; admin pode forçar estoque negativo.
- Webhook é público, valida assinatura antes de processar e busca o pagamento real (`getPayment`), ignorando status do body.
- Mensagens de erro em pt-BR são contrato, mas os testes validam somente status code.
- `mercado-pago.service.js` é o único ponto externo fakeado; `runOrderTimeoutJob` é exportado para execução direta nos testes.

---

## 9. Critérios de aceitação do plano

- [x] Todos os testes de integração usam SQLite temporário isolado e mocks só para MP.
- [x] Nenhum teste depende de `.env`, Supabase, Mercado Pago real ou dados reais.
- [x] Cenários críticos (estoque, preço, autorização, isolamento, webhook, idempotência, job) cobertos.
- [x] Cada teste tem resultado esperado derivado de `docs/checkout-plan.md`.
- [x] Infraestrutura de teste estendida sem alterar código de produção.
- [ ] 88 testes de checkout verdes após a implementação do agente de código.
- [ ] Regressões de auth/cart conhecidas resolvidas ou mantidas registradas.

---

## 10. Status da implementação

- Testes planejados: **88** (16 unitários + 72 de integração)
- Testes escritos: **88**
  - Unitários: `order.schemas` 11 + `public-order` 4 + `order.shipping` 1
  - Integração: checkout base 7 + checkout validação 18 + orders 11 + admin orders 16 + webhook 16 + job 4
- Testes passando: **0**
- Testes em vermelho (TDD): **88**
  - Unitários: 3 arquivos falham na importação (16 testes não coletados) porque `order.schemas.js`, `order.service.js` e `public-order.js` ainda não existem
  - Integração: 72 testes executam e falham (rotas `/checkout`, `/orders`, `/admin/orders` e `/webhooks/mercado-pago` inexistentes → `404`; job inexistente; asserts de status/efeitos falham). Nenhum teste de checkout passa por acidente.
- Defeitos identificados neste ciclo: **0** (sem implementação)

Baseline da suíte completa (`npm test`):

```text
213 testes coletados | 130 passando | 83 falhando | 3 suítes unitárias de checkout falham no import
- 72 falhas de checkout (TDD esperado)
- 11 falhas já conhecidas: 4 de BUG-001 (auth 415) + 7 de BUG-CART-001/BUG-002 (bypass de requireTrustedOrigin)
```

## 11. Próximos passos

1. Agente de código implementa `docs/checkout-implementation-plan.md` / `docs/checkout-plan.md`.
2. Rodar os testes de checkout:
   - `npx vitest run --project unit tests/unit/order.schemas.test.js tests/unit/public-order.test.js tests/unit/order.shipping.test.js`
   - `npx vitest run --project integration tests/integration/checkout.test.js tests/integration/checkout.validation.test.js tests/integration/orders.test.js tests/integration/admin-orders.test.js tests/integration/webhook.test.js tests/integration/order-timeout.job.test.js`
3. Investigar cada falha: defeito de implementação, erro de teste ou ambiente; não alterar testes para forçar verde.
4. Registrar bugs em `docs/bugs/checkout.md` e expandir a cobertura na mesma região.
5. Atualizar status e apresentar relatório final.
