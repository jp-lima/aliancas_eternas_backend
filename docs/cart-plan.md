# Plano — CRUD do Carrinho

## Objetivo

Implementar o CRUD do carrinho do usuário autenticado em `/cart`. O backend atende somente usuários logados. O carrinho de visitante (guest) fica no frontend.

## Decisões confirmadas

- Base: `/cart`.
- Autenticação: `requireAuth` em todas as rotas; mutações com `requireTrustedOrigin`. Sem CSRF token.
- Um carrinho por usuário (`Cart.userId` é único). O carrinho é criado sob demanda no primeiro `POST /cart/items`.
- `GET /cart` sem carrinho não cria registro. Retorna `200 { "cart": {} }`.
- `POST /cart/items` soma a quantidade quando o produto já está no carrinho. Sempre responde `200 { "cart": ... }`.
- `PATCH /cart/items/:productId` define a quantidade absoluta do item. O item precisa existir.
- `DELETE /cart/items/:productId` remove o item. Item inexistente → `404`.
- `DELETE /cart` remove o carrinho inteiro. Carrinho inexistente → `404`.
- Mutações com body (`POST` e `PATCH`) aceitam somente `Content-Type: application/json`; outro tipo → `415 "Tipo de conteúdo não suportado"`. `DELETE` sem body não exige Content-Type.
- Produto inexistente ou inativo ao adicionar/atualizar → `404 "Produto não encontrado"`.
- Quantidade acima de `Product.stock` → `409 "Estoque insuficiente"`.
- Item que ficou sem estoque ou com produto inativo continua no `GET /cart` com `available: false`.
- `totalItems` = soma das quantidades.
- `totalPrice` = soma de todos os itens exibidos, inclusive itens com `available: false`.
- Itens ordenados por `CartItem.createdAt asc`.
- Sem snapshot de preço no carrinho. `unitPrice` e `subtotal` usam o preço atual do produto.
- Sem testes automatizados (regra do `AGENTS.md`).

## Mudança de schema

Adicionar `createdAt` em `CartItem`:

```prisma
model CartItem {
  id        String   @id @default(uuid())
  cartId    String   @map("cart_id")
  productId String   @map("product_id")
  quantity  Int
  createdAt DateTime @default(now()) @map("created_at")

  cart    Cart    @relation(fields: [cartId], references: [id], onDelete: Cascade)
  product Product @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@unique([cartId, productId])
  @@index([productId])
  @@map("cart_items")
}
```

Aplicar com:

```bash
npm run db:push
npm run db:generate
```

O restante do schema já atende:

- `Cart.userId @unique` = um carrinho por usuário.
- `CartItem @@unique([cartId, productId])` = um item por produto no carrinho.
- `CartItem.product` com `onDelete: Cascade` = produto hard-deletado sai do carrinho.
- `CartItem.cart` com `onDelete: Cascade` = remover o carrinho remove os itens.

## Endpoints

Todos em `/cart`, com `router.use(requireTrustedOrigin, requireAuth)`.

| Método | Rota | Body | Sucesso | Erros |
|---|---|---|---|---|
| GET | `/cart` | — | `200 { cart }` ou `{ "cart": {} }` sem carrinho | `401`, `403` (Origin em mutação), `400` |
| POST | `/cart/items` | `{ productId, quantity }` | `200 { cart }` | `400`, `401`, `403`, `404` produto, `409` estoque, `415` |
| PATCH | `/cart/items/:productId` | `{ quantity }` | `200 { cart }` | `400`, `401`, `403`, `404` item/produto, `409` estoque, `415` |
| DELETE | `/cart/items/:productId` | — | `204` | `400`, `401`, `403`, `404` item |
| DELETE | `/cart` | — | `204` | `401`, `403`, `404` carrinho |

### Validacão

- `productId`: UUID.
- `quantity`: inteiro `>= 1`.
- `POST` cria o carrinho se não existir.
- `POST` com produto já no carrinho: `novaQuantidade = quantidadeAtual + quantity`.
- `PATCH`: exige item existente no carrinho. Define `quantity` absoluto. Não cria item.
- `DELETE /cart/items/:productId`: se carrinho ou item não existir → `404 "Item não encontrado no carrinho"`.
- `DELETE /cart`: se carrinho não existir → `404 "Carrinho não encontrado"`. Remove o carrinho (itens em cascata).

## Resposta

### Carrinho existente

```json
{
  "cart": {
    "id": "uuid",
    "items": [
      {
        "id": "cartItemId",
        "productId": "uuid",
        "quantity": 2,
        "unitPrice": "299.90",
        "subtotal": "599.80",
        "available": true,
        "createdAt": "2026-12-26T12:00:00.000Z",
        "product": { }
      }
    ],
    "totalItems": 2,
    "totalPrice": "599.80",
    "createdAt": "2026-12-26T12:00:00.000Z",
    "updatedAt": "2026-12-26T12:00:00.000Z"
  }
}
```

- `item.product` usa o mesmo shape do catálogo (`toCatalogProduct`): sem `sku` e sem `active`; mídias ordenadas por `position`.
- `available = product.active && product.stock >= item.quantity`.
- `unitPrice`, `subtotal` e `totalPrice` são strings com 2 casas decimais.
- `totalPrice` inclui todos os itens, inclusive `available: false`.
- Cálculo com Decimal (sem float).

### Sem carrinho

```json
{
  "cart": {}
}
```

### Erros

Mensagens em português do Brasil:

- `400 "Erro de validação"` + `issues`
- `401 "Não autorizado"`
- `403 "Origem inválida"`
- `404 "Produto não encontrado"`
- `404 "Item não encontrado no carrinho"`
- `404 "Carrinho não encontrado"`
- `409 "Estoque insuficiente"`
- `415 "Tipo de conteúdo não suportado"`

## Fluxos

### GET /cart

```text
GET /cart (requireAuth; requireTrustedOrigin ignora GET)
  → busca Cart por userId com itens (orderBy createdAt asc) e product + media
  → sem Cart → 200 { cart: {} }
  → serializa itens, calcula available, subtotais, totalItems, totalPrice
  → 200 { cart }
```

### POST /cart/items

```text
POST /cart/items
  → requireJson (415 se Content-Type != application/json)
  → validateBody(addCartItemSchema)
  → transação:
      getOrCreateCart(userId)
      busca produto; se não existir ou active=false → 404 "Produto não encontrado"
      busca CartItem existente por (cartId, productId)
      novaQuantidade = existente.quantity + quantity (ou quantity)
      se novaQuantidade > produto.stock → 409 "Estoque insuficiente"
      cria/atualiza CartItem com novaQuantidade
      atualiza Cart.updatedAt
  → retorna carrinho completo serializado
  → 200 { cart }
```

### PATCH /cart/items/:productId

```text
PATCH /cart/items/:productId
  → validateParams(productId UUID)
  → requireJson
  → validateBody(updateCartItemSchema)
  → transação:
      busca Cart do usuário e CartItem do produto (com product)
      sem Cart ou sem item → 404 "Item não encontrado no carrinho"
      produto inativo → 404 "Produto não encontrado"
      quantity > product.stock → 409 "Estoque insuficiente"
      atualiza CartItem.quantity; atualiza Cart.updatedAt
  → retorna carrinho completo serializado
  → 200 { cart }
```

### DELETE /cart/items/:productId

```text
DELETE /cart/items/:productId
  → validateParams(productId UUID)
  → busca Cart do usuário e CartItem
  → não encontrado → 404 "Item não encontrado no carrinho"
  → deleta CartItem; atualiza Cart.updatedAt
  → 204
```

### DELETE /cart

```text
DELETE /cart
  → busca Cart por userId
  → não encontrado → 404 "Carrinho não encontrado"
  → deleta Cart (CartItem em cascata)
  → 204
```

## Middlewares e estrutura

### Novos

```text
src/middlewares/json.js        # requireJson: exige application/json → 415
src/modules/cart/
  cart.routes.js               # /cart
  cart.controller.js
  cart.service.js
  cart.schemas.js
src/utils/public-cart.js       # serializa Cart (itens, subtotais, totais, available)
```

### Editados

```text
prisma/schema.prisma           # CartItem.createdAt
src/app.js                     # monta /cart
src/config/... (nenhum)        # sem env nova
AGENTS.md                      # schema, rotas /cart, estrutura
docs/tasks.md                  # checklist do cart (se criado)
```

### Rotas

```js
router.use(requireTrustedOrigin, requireAuth);

router.get('/', controller.getCart);
router.post('/items', requireJson, validateBody(addCartItemSchema), controller.addItem);
router.patch(
  '/items/:productId',
  validateParams(productIdParamSchema),
  requireJson,
  validateBody(updateCartItemSchema),
  controller.updateItem,
);
router.delete(
  '/items/:productId',
  validateParams(productIdParamSchema),
  controller.removeItem,
);
router.delete('/', controller.clearCart);
```

- `productIdParamSchema`: `{ productId: z.uuid() }` (novo em `cart.schemas.js` ou reutilizado).
- `requireJson`: `req.is('application/json')`; caso contrário `415 "Tipo de conteúdo não suportado"`.
- `validateTrustedOrigin` já ignora GET e valida Origin/Referer em mutações.
- Sem autenticação de admin. Qualquer usuário logado acessa somente o próprio carrinho.
- `userId` sempre vem de `req.user.id`; nunca do body.

## Casos de borda

- Produto inativo depois de estar no carrinho: item permanece no GET com `available: false`; `PATCH`/`POST` daquele produto retornam `404`.
- Produto sem estoque ou estoque menor que a quantidade: `available: false` no GET; `totalPrice` continua somando o item.
- Produto hard-deletado: `CartItem` some por cascade; não aparece no GET.
- Quantidade zero ou negativa: `400`; para remover use `DELETE`.
- Carrinho inexistente: `GET` retorna `{ cart: {} }`; `PATCH`/`DELETE` de item retornam `404`; `DELETE /cart` retorna `404`.
- Requisições concorrentes de criação de carrinho: `Cart.userId` único; capturar `P2002` e reler o carrinho.
- Carrinho vazio existente (itens removidos um a um): retorna `{ cart: { id, items: [], totalItems: 0, totalPrice: "0.00", ... } }`.

## Verificação manual (sem criar testes automatizados)

- Sem cookie: `GET /cart`, `POST /cart/items` → `401`.
- Origin inválida em mutação → `403`.
- `GET /cart` sem carrinho → `200 { "cart": {} }`.
- `POST /cart/items` cria carrinho, retorna `200 { cart }`; repetir o mesmo produto soma a quantidade.
- `totalItems` e `totalPrice` conferem com a soma das quantidades e preços.
- Produto inativo/inexistente → `404`; quantidade > estoque → `409`.
- `PATCH` altera quantidade absoluta; item inexistente → `404`; acima do estoque → `409`.
- Produto inativado depois: item no GET com `available: false`; total inclui o item.
- `DELETE /cart/items/:productId` → `204`; repetir → `404`.
- `DELETE /cart` → `204`; repetir → `404`; `GET` volta a `{ cart: {} }`.
- `POST`/`PATCH` com `Content-Type` diferente de `application/json` → `415`.
- Produto hard-deletado → item desaparece do carrinho.

## Fora de escopo

- Carrinho de visitante/guest no backend (fica no frontend).
- Checkout, criação de pedido, reserva de estoque, cupom/desconto.
- Snapshot de preço no carrinho (snapshot fica em `OrderItem` no checkout).
- `materialChoice` e gravação no carrinho (pertencem ao `OrderItem`).
- Mesclar carrinho guest no login.
- `updatedAt` em `CartItem` (só `createdAt`).
- Limpeza de carrinhos abandonados.
- Endpoints administrativos de carrinho.
