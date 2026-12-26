# Plano de Testes — Carrinho (`/cart`)

> Baseado na especificação: `docs/cart-plan.md`
> Contexto relacionado: `docs/admin-products-plan.md`, `docs/auth-plan.md`, `AGENTS.md`
> Bugs conhecidos: nenhum registrado ainda (`docs/bugs/cart.md` será criado quando um defeito for encontrado)

---

## 1. Objetivo

Validar o contrato e as regras de negócio do CRUD do carrinho do usuário autenticado:

- `GET /cart` — leitura do carrinho, totais, disponibilidade e serialização do produto
- `POST /cart/items` — criação preguiçosa do carrinho, inclusão e soma de quantidade
- `PATCH /cart/items/:productId` — alteração de quantidade absoluta
- `DELETE /cart/items/:productId` — remoção de item
- `DELETE /cart` — remoção do carrinho inteiro
- Regras transversais: autenticação, isolamento entre usuários, Origin (CSRF), JSON apenas em mutações com body, estoque, produto inativo/removido, precisão decimal e concorrência na criação do carrinho

O objetivo é **encontrar erros**, não comprovar que funciona. Todo resultado esperado é derivado de `docs/cart-plan.md`, não da implementação atual.

**Fora de escopo nesta etapa:** checkout/pedidos, reserva de estoque, cupom/desconto, carrinho de visitante, mescla de carrinho guest no login, snapshot de preço, material/gravação no carrinho, limpeza de carrinhos abandonados, endpoints administrativos de carrinho.

---

## 2. Filosofia aplicada

- Testar para encontrar erros, não para provar que funciona.
- Resultado esperado definido antes da execução e derivado da spec.
- Entradas inválidas, extremas e inesperadas têm o mesmo peso das válidas.
- Onde houver defeito, aumentar a cobertura na mesma região.
- Ambiente isolado: banco SQLite descartável de teste, sem dados reais e sem `.env` local.
- Respostas de erro: validar **apenas o status code** (as mensagens devem ser em pt-BR por regra do projeto, mas não serão fixadas nos testes; ver premissa P-01).

---

## 3. Escopo, análise de risco e priorização

### 3.1 Áreas e riscos

| Área | Risco | Prioridade | Casos principais |
| --- | --- | --- | --- |
| Autenticação em todas as rotas | Alto | Alta | `CART-AUTH-001/002` |
| Isolamento entre usuários (cart por `req.user.id`) | Crítico | Alta | `CART-AUTH-003/004`, `CART-ADD-011` |
| CSRF/Origin em mutações (GET isento) | Alto | Alta | `CART-ORIGIN-001/002/003` |
| JSON apenas em POST/PATCH; DELETE sem exigência | Médio | Média | `CART-ADD-009`, `CART-PATCH-009`, `CART-REMOVE-006`, `CART-CLEAR-003` |
| Criação preguiçosa e distinção sem carrinho × carrinho vazio | Médio | Média | `CART-GET-002/007`, `CART-ADD-004/006/007`, `CART-REMOVE-002`, `CART-CLEAR-001/002` |
| Soma de quantidade no POST e limite de estoque | Crítico | Alta | `CART-ADD-003/004/005` |
| Quantidade absoluta no PATCH e limite de estoque | Crítico | Alta | `CART-PATCH-001/002` |
| Produto inativo/inexistente/removido | Alto | Alta | `CART-GET-004/006`, `CART-ADD-006/007/012`, `CART-PATCH-003/005/006`, `CART-REMOVE-007/009` |
| Disponibilidade (`active && stock >= quantity`) e totais incluindo indisponíveis | Alto | Alta | `CART-GET-004`, `CART-SERIAL-004` |
| Preço atual do produto (sem snapshot) e precisão decimal | Alto (financeiro) | Alta | `CART-GET-005`, `CART-SERIAL-002/003`, `CART-ADD-001` |
| Ordenação dos itens (`createdAt asc`) e shape do produto no carrinho | Médio | Média | `CART-GET-003`, `CART-SERIAL-005`, `CART-ADD-002` |
| Validação de body/params | Médio | Média | `CART-SCHEMA-001..005`, `CART-ADD-008`, `CART-PATCH-007/008`, `CART-REMOVE-005` |
| Concorrência na criação do carrinho (`Cart.userId` único) | Alto | Média/Alta | `CART-CONC-001` |
| Cascata ao remover produto/carrinho | Médio | Média | `CART-GET-006`, `CART-CLEAR-001`, `CART-REMOVE-007` |

### 3.2 Riscos críticos destacados

1. **Vazamento/escrita cruzada entre usuários**: `userId` deve vir sempre do token; body não pode escolher dono do carrinho.
2. **Estoque**: adição soma à quantidade existente; `PATCH` substitui a quantidade; `novaQuantidade > stock` deve retornar `409` sem efeito parcial. Igualdade ao estoque é permitida.
3. **Indisponibilidade sem remoção silenciosa**: item com produto inativo ou sem estoque continua no carrinho com `available: false` e entra no `totalPrice`; somente `POST`/`PATCH` daquele produto retornam `404`.
4. **Precisão monetária**: cálculos com `Decimal` e strings fixas de 2 casas; nada de float binário.

---

## 4. Estratégia: Unitário vs Integração

| Tipo | O que cobre | Exemplos |
| --- | --- | --- |
| **Unitário** | Schemas Zod, serializador `toPublicCart`, middleware `requireJson` — sem banco/HTTP | `CART-SCHEMA-*`, `CART-SERIAL-*`, `CART-MW-*` |
| **Integração** | Rota → middlewares → controller → service → Prisma/SQLite; cookies, headers, transações e cascatas | `CART-GET-*`, `CART-ADD-*`, `CART-PATCH-*`, `CART-REMOVE-*`, `CART-CLEAR-*`, `CART-AUTH-*`, `CART-ORIGIN-*`, `CART-FLOW-*`, `CART-CONC-*` |

Regras:

- Não mockar controller/service nas integrações: exercitar o fluxo real no SQLite de teste.
- Testes de integração usam sessão real de auth (fixture de usuário + login pela API ou access cookie válido) e Origin confiável quando o cenário não testa Origin.
- Cada teste é independente: cleanup global antes de cada teste.
- Casos de rate limit de auth não se aplicam ao cart; ainda assim, o setup de integração reseta os limiters para evitar contaminação de testes de auth.
- Testes de `available`/estoque que exigem estado pós-inclusão podem alterar o produto diretamente via Prisma (ex.: reduzir `stock` ou `active = false`).
- Para ordenação por `createdAt`, criar/ajustar `createdAt` explicitamente no fixture quando necessário para evitar empate no mesmo milissegundo.

---

## 5. Ambiente de testes e ajustes necessários

Stack existente: Vitest 5 + Supertest + Prisma 7 com `@prisma/adapter-better-sqlite3`, banco em `tests/integration/.tmp/test.db`, schema `prisma/schema.test.prisma`, `vitest.config.js` com projetos `unit` e `integration`.

Ajustes de **infraestrutura de teste** necessários (somente em arquivos de teste):

1. **`prisma/schema.test.prisma`**: incluir `Product`, `ProductMedia`, `Cart` e `CartItem` espelhando `prisma/schema.prisma` (inclui `CartItem.createdAt`).
   - SQLite não suporta `enum` nem listas escalares nativas; representar `material` como `String` e `occasion` de forma que a serialização continue retornando um array (ex.: `Json` ou adaptação no fixture/schema de teste — confirmar viabilidade no Prisma 7/SQLite na implementação; ver P-02).
   - `Decimal` deve preservar `toFixed(2)` no client; sem atributos nativos do Postgres (`@db.Decimal`, `@db.Date`).
   - Relações de `User` com `cart`/`refreshTokens` e de `Product` com `media`/`cartItems`; sem `Order`/`OrderItem` neste subset.
2. **`tests/integration/setup.js`**: ampliar cleanup para `cartItem`, `cart`, `productMedia`, `product` (ordem compatível com FKs/cascatas), além de `refreshToken` e `user`; manter reset dos limiters.
3. **Novo helper de integração do cart** (ex.: `tests/integration/helpers/cart.js`): factory de produto (`createProductFixture` com `price`, `stock`, `active`, `material`, `occasion`, `size`, `weight`, `media`), criação de sessão/access cookie reaproveitando `helpers/auth.js`, e helpers de request autenticado com `Origin`.
4. **`tests/unit/setup.js`** já aplica env isolado; não requer mudança.

Credenciais/dados reais nunca são usados. O banco é um arquivo local descartável em `tests/integration/.tmp/`.

---

## 6. Matriz de testes

### 6.1 Legenda

- **ID:** `CART-<OPERACAO>-<NNN>`
- **Tipo:** `Unit` ou `Integration`
- **Caso:** cenário
- **Pré-condições:** estado inicial
- **Entrada:** body, params, headers, cookies ou alteração de estado
- **Resultado esperado:** derivado de `docs/cart-plan.md` antes da execução
- **Regra validada:** seção da spec
- **Técnica:** particionamento de equivalência, valor-limite, tabela de decisão, transição de estados, concorrência
- **Risco / Obs:** prioridade e observações

### 6.2 Unitários — Schemas (`CART-SCHEMA-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-SCHEMA-001** | Unit | `addCartItemSchema` aceita payload válido e remove chaves extras | — | `{ productId: uuid válido, quantity: 1, userId: "x", price: 0 }` | Parse OK; `productId`/`quantity` preservados; `userId`/`price` removidos | §Validacão / §Rotas (userId do token) | Partição válida + tabela de decisão | Média |
| **CART-SCHEMA-002** | Unit | `addCartItemSchema` rejeita `productId` inválido | — | `productId` ausente, `""`, `"abc"`, `123` | Falha em todos | §Validacão: productId UUID | Partição inválida | Média |
| **CART-SCHEMA-003** | Unit | `addCartItemSchema` valida `quantity` inteira `>= 1` | — | `1`, `999999`, `0`, `-1`, `1.5`, `"1"`, `null`, ausente | `1` e `999999` passam; demais falham | §Validacão: quantity inteiro `>= 1` | Valor-limite + partição inválida | Média |
| **CART-SCHEMA-004** | Unit | `updateCartItemSchema` valida `quantity` inteira `>= 1` | — | `1`, `0`, `-5`, `2.7`, `"2"`, ausente | Apenas `1` passa | §Validacão PATCH | Valor-limite + partição inválida | Média |
| **CART-SCHEMA-005** | Unit | `cartItemParamsSchema` valida `productId` UUID | — | UUID válido; `"abc"`; `""` | UUID passa; inválidos falham | §Validacão params | Partição inválida | Média |

### 6.3 Unitários — Serializador (`CART-SERIAL-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-SERIAL-001** | Unit | `toPublicCart` sem carrinho retorna objeto vazio | — | `null` e `undefined` | Retorna `{}` | §Sem carrinho | Partição nula | Média |
| **CART-SERIAL-002** | Unit | Carrinho vazio serializa zerados | Carrinho com `items: []`, `createdAt/updatedAt` | `toPublicCart(cartEmpty)` | `{ id, items: [], totalItems: 0, totalPrice: "0.00", createdAt, updatedAt }` | §Resposta / §Casos de borda | Valor-limite zero | Média |
| **CART-SERIAL-003** | Unit | Unitários, subtotais e totais com 2 casas e precisão | Itens com preços `19.99` × 3 e `0.10` × 1 + `0.20` × 1 | Cart com itens | `unitPrice`, `subtotal` e `totalPrice` em strings `"19.99"`, `"59.97"`, `"0.30"`; `totalItems` soma quantidades; sem artefato de float | §Resposta: strings 2 casas / Decimal | Tabela de decisão / precisão | Alta |
| **CART-SERIAL-004** | Unit | `available` segue `active && stock >= quantity` e não exclui item dos totais | Itens nos 4 quadrantes (active true/false × estoque suficiente/insuficiente) | Cart com 4 itens de preços conhecidos | `available` apenas no quadrante ativo+estoque suficiente; `totalItems` e `totalPrice` incluem todos, inclusive `available: false` | §Resposta / §Casos de borda | Tabela de decisão (4 combinações) | Crítica |
| **CART-SERIAL-005** | Unit | `product` do item usa shape de catálogo e preserva mídias/preços formatados | Produto com `sku`, `active`, `price` decimal, `media` | Cart com item do produto | `product` sem `sku` e sem `active`; `price`/`size`/`weight` com 2 casas; `media` com `{ id, position, imageUrl, createdAt }` na ordem recebida | §Resposta: toCatalogProduct | Contrato de saída | Alta |

### 6.4 Unitários — Middleware (`CART-MW-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-MW-001** | Unit | `requireJson` aceita JSON (com charset) e bloqueia outros tipos | — | `application/json`; `application/json; charset=utf-8`; `text/plain`; `application/x-www-form-urlencoded`; sem header | JSON/charset → `next`; demais → `415` sem `next` | §Decisões / §Middlewares | Tabela de decisão | Média |

### 6.5 Integração — `GET /cart` (`CART-GET-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-GET-001** | Integration | `GET /cart` sem autenticação/invalidada | Sem cookie ou token inválido/expirado | `GET /cart` | `401`; nenhum carrinho criado | §Rotas: requireAuth | Partição inválida | Alta |
| **CART-GET-002** | Integration | Usuário sem carrinho não cria registro | Usuário autenticado sem `Cart` | `GET /cart` | `200 { cart: {} }`; `Cart.count === 0` | §Decisões / §Fluxo GET | Estado inicial vazio | Alta |
| **CART-GET-003** | Integration | Carrinho com itens: shape completo, ordem `createdAt asc`, totais e shape de produto | Usuário com 2 itens; `createdAt` A < B; mídias do produto em posições fora de ordem | `GET /cart` | `200 { cart }`; `id`, `createdAt`, `updatedAt`; `items` [A, B]; cada item com `id`, `productId`, `quantity`, `unitPrice`, `subtotal`, `available`, `createdAt`, `product`; `product` sem `sku`/`active`; mídias ordenadas por `position`; decimais string 2 casas; `totalItems`/`totalPrice` corretos | §Resposta / §Fluxo GET | Transição de estados + contrato | Alta |
| **CART-GET-004** | Integration | Disponibilidade mista e totais com itens indisponíveis | Carrinho com 4 itens: ativo estoque suficiente; ativo estoque insuficiente; inativo; ativo estoque exato | `GET /cart` | `available` true só para estoque suficiente/exato; inativo/insuficiente `available:false`; todos permanecem; `totalItems` e `totalPrice` somam todos | §Resposta `available`/`totalPrice`; §Casos de borda | Tabela de decisão | Crítica |
| **CART-GET-005** | Integration | Sem snapshot: mudança de preço reflete no carrinho | Item adicionado com preço antigo; atualizar `Product.price` via Prisma | `GET /cart` | `unitPrice`, `subtotal` e `totalPrice` usam o preço atual; sem snapshot | §Decisões: sem snapshot de preço | Transição de estados | Alta |
| **CART-GET-006** | Integration | Produto hard-deletado remove o item por cascata | Item no carrinho; deletar `Product` via Prisma | `DELETE` de produto + `GET /cart` | Item desaparece; totais recalculam; se era o último item, retorna carrinho existente vazio (`items: []`, `totalItems: 0`, `totalPrice: "0.00"`) | §Schema `onDelete: Cascade` / §Casos de borda | Transição de estados | Média |
| **CART-GET-007** | Integration | Carrinho existente vazio após remover todos os itens | Carrinho com 1 item; `DELETE /cart/items/:productId` | `GET /cart` | `200 { cart: { id, items: [], totalItems: 0, totalPrice: "0.00", ... } }`, não `{ cart: {} }` | §Casos de borda: carrinho vazio | Transição de estados | Média |

### 6.6 Integração — `POST /cart/items` (`CART-ADD-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-ADD-001** | Integration | Adicionar primeiro item cria carrinho e item | Usuário autenticado sem carrinho; produto ativo estoque 10 preço `299.90` | Body `{ productId, quantity: 2 }` | `200 { cart }`; 1 `Cart` e 1 `CartItem` no banco; item `quantity: 2`, `unitPrice: "299.90"`, `subtotal: "599.80"`, `available: true`; `totalItems: 2`, `totalPrice: "599.80"`; `product` no shape de catálogo | §Fluxo POST / §Resposta | Caminho feliz | Crítica |
| **CART-ADD-002** | Integration | Adicionar segundo produto anexa e ordena por criação | Carrinho com item A | Adicionar produto B | `200`; itens `[A, B]` por `createdAt asc`; totais somam A+B; cada item com preço atual | §Fluxo POST / §Decisões ordenação | Transição de estados | Média |
| **CART-ADD-003** | Integration | Repetir produto soma quantidade e respeita estoque no limite | Produto estoque 5; adicionar 3 e depois 2 | POST A(3), POST A(2) | Ambos `200`; apenas 1 `CartItem` com `quantity: 5`; `available: true`; subtotal/total atualizados | §Decisões: soma de quantidade; §Fluxo | Valor-limite de estoque | Crítica |
| **CART-ADD-004** | Integration | Quantidade acima do estoque na criação → 409 sem item | Usuário sem carrinho; produto estoque 2 | POST quantity 3 | `409`; `CartItem.count === 0` (criação ou não de `Cart` vazio não asserida — P-03) | §Fluxo POST: `novaQuantidade > stock` | Valor-limite (stock+1) | Crítica |
| **CART-ADD-005** | Integration | Soma excede estoque de item existente → 409 sem alterar quantidade | Item A com quantity 4, produto estoque 5 | POST A quantity 2 (novo total 6 > 5) | `409`; item continua quantity 4; totais inalterados | §Fluxo POST: soma + estoque | Transição + valor-limite | Crítica |
| **CART-ADD-006** | Integration | Produto inexistente → 404 sem item | Usuário sem carrinho | POST com UUID aleatório válido | `404`; `CartItem.count === 0` (criação de `Cart` vazio não asserida — P-03) | §Decisões produto inexistente / §Fluxo | Partição inválida | Alta |
| **CART-ADD-007** | Integration | Produto inativo → 404 sem item | Produto `active: false` | POST produto inativo | `404`; `CartItem.count === 0` (criação de `Cart` vazio não asserida — P-03) | §Decisões produto inativo | Partição inválida | Alta |
| **CART-ADD-008** | Integration | Validação de body inválido → 400 sem efeitos | Usuário autenticado; produto ativo | Body vazio; sem `productId`; sem `quantity`; `productId` não UUID; `quantity` 0, -1, 1.5, `"2"` | `400` em todos; `CartItem.count === 0` | §Validacão / §Erros 400 | Particionamento inválido + valor-limite | Média |
| **CART-ADD-009** | Integration | Content-Type não-JSON → 415 sem criar carrinho | Usuário autenticado | POST com `application/x-www-form-urlencoded` e `text/plain` | `415` em ambos; nenhum carrinho/item criado | §Decisões JSON apenas / §Erros 415 | Partição inválida | Média |
| **CART-ADD-010** | Integration | Campos extras no body não influenciam dono, preço ou estoque | Usuário autenticado; outro usuário existente; produto estoque 2 preço `10.00` | Body `{ productId, quantity: 1, userId: outroId, price: 0, stock: 999, unitPrice: 0 }` | `200`; carrinho pertence ao usuário do token; preço/estoque vêm do produto (`"10.00"`); outro usuário sem carrinho; `quantity` só do campo permitido | §Rotas: userId do token; §Decisões preço do produto | Injeção de campos/segurança | Crítica |
| **CART-ADD-011** | Integration | Produto do item fica inativo e nova adição retorna 404 mantendo item | Item A adicionado; depois `Product.active = false` via Prisma | POST A quantity 1 | `404`; item original permanece com quantidade e dados inalterados | §Casos de borda: produto inativo | Transição de estados | Alta |
| **CART-ADD-012** | Integration | Produto com estoque 0 não aceita adição | Produto `stock: 0` ativo | POST quantity 1 | `409`; `CartItem.count === 0` (criação de `Cart` vazio não asserida — P-03) | §Fluxo POST: estoque | Valor-limite zero | Alta |

### 6.7 Integração — `PATCH /cart/items/:productId` (`CART-PATCH-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-PATCH-001** | Integration | Alterar quantidade absoluta recalcula totais e preserva `createdAt` do item | Carrinho com item A qty 2, `createdAt` fixo; estoque 10 | PATCH A `{ quantity: 5 }` | `200 { cart }`; item A qty 5; `createdAt` original; `subtotal`/`totalPrice`/`totalItems` recalculados | §Decisões PATCH quantidade absoluta / §Fluxo | Caminho feliz + transição | Alta |
| **CART-PATCH-002** | Integration | Quantidade no limite do estoque é aceita; acima retorna 409 | Item A qty 1; estoque 5 | PATCH `{ quantity: 5 }`; depois PATCH `{ quantity: 6 }` | 5 → `200` e `available: true`; 6 → `409` e quantity permanece 5 | §Fluxo PATCH: `quantity > stock` | Valor-limite | Crítica |
| **CART-PATCH-003** | Integration | Produto existe mas não está no carrinho → 404 sem criar item | Carrinho com item A; produto B ativo | PATCH `/items/{B}` `{ quantity: 2 }` | `404`; item B não criado; carrinho inalterado | §Fluxo PATCH / §Validacão | Partição inválida | Alta |
| **CART-PATCH-004** | Integration | Usuário sem carrinho → 404 sem criar carrinho | Sem carrinho | PATCH produto qualquer `{ quantity: 2 }` | `404`; `Cart.count === 0` | §Fluxo PATCH / §Casos de borda | Estado inicial | Média |
| **CART-PATCH-005** | Integration | Produto inativo após inclusão → 404 sem alterar item | Item A no carrinho; produto A inativo | PATCH A `{ quantity: 2 }` | `404`; quantity original preservada; item continua no GET (`available:false`) | §Casos de borda produto inativo | Transição de estados | Alta |
| **CART-PATCH-006** | Integration | Produto hard-deletado (item em cascata) → 404 de item, sem 500 | Item A no carrinho; `Product` A deletado via Prisma | PATCH A `{ quantity: 2 }` | `404`; nenhum item/carrinho corrompido | §Schema cascata / §Fluxo PATCH | Estado inesperado | Média |
| **CART-PATCH-007** | Integration | Quantidade inválida → 400 sem alterar item | Item A qty 2 | PATCH A com quantity 0, -1, 1.5, `"2"`, ausente | `400` em todos; item A continua qty 2 | §Validacão PATCH | Partição inválida + valor-limite | Média |
| **CART-PATCH-008** | Integration | `productId` inválido no path → 400 | Usuário autenticado | PATCH `/cart/items/nao-uuid` body válido | `400`; sem efeitos | §Validacão params | Partição inválida | Média |
| **CART-PATCH-009** | Integration | Content-Type não-JSON → 415 sem alterar | Item A qty 2 | PATCH A com `text/plain`/form e body | `415`; item A continua qty 2 | §Decisões JSON apenas | Partição inválida | Média |

### 6.8 Integração — `DELETE /cart/items/:productId` (`CART-REMOVE-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-REMOVE-001** | Integration | Remover item válido | Carrinho com itens A e B; produto A existe | `DELETE /cart/items/{A}` | `204` sem body; item A removido; B permanece; totais recalculados; Carrinho continua | §Fluxo DELETE item | Caminho feliz | Alta |
| **CART-REMOVE-002** | Integration | Remover o único item mantém carrinho vazio existente | Carrinho com apenas item A | `DELETE /cart/items/{A}` e depois `GET /cart` | `204`; `GET` retorna carrinho existente com `items: []`, `totalItems: 0`, `totalPrice: "0.00"` | §Casos de borda carrinho vazio | Transição de estados | Média |
| **CART-REMOVE-003** | Integration | Item não está no carrinho (mas carrinho existe) → 404 | Carrinho com item A; produto B ativo | `DELETE /cart/items/{B}` | `404`; item A e totais intactos | §Decisões / §Fluxo DELETE item | Partição inválida | Média |
| **CART-REMOVE-004** | Integration | Sem carrinho → 404 sem criar registro | Sem carrinho | `DELETE /cart/items/{uuid}` | `404`; `Cart.count === 0` | §Casos de borda | Estado inicial | Média |
| **CART-REMOVE-005** | Integration | `productId` inválido no path → 400 | Usuário autenticado | `DELETE /cart/items/nao-uuid` | `400`; sem efeitos | §Validacão params | Partição inválida | Média |
| **CART-REMOVE-006** | Integration | DELETE item não exige Content-Type JSON | Carrinho com item A | `DELETE /cart/items/{A}` com `Content-Type: text/plain` (e sem body) | `204`; item removido (não `415`) | §Decisões: DELETE sem body não exige Content-Type | Tabela de decisão | Média |
| **CART-REMOVE-007** | Integration | Produto hard-deletado já removeu o item por cascata → DELETE 404 | Item A no carrinho; `Product` A deletado | `DELETE /cart/items/{A}` | `404`; sem 500 | §Schema cascata | Estado inesperado | Média |
| **CART-REMOVE-008** | Integration | Repetir remoção do mesmo item → segundo 404 | Carrinho com item A | DELETE A duas vezes | Primeiro `204`; segundo `404` | §Fluxo DELETE item | Repetição/idempotência | Média |
| **CART-REMOVE-009** | Integration | Remover item de produto inativo é permitido | Item A no carrinho; produto A inativo | `DELETE /cart/items/{A}` | `204`; item removido; carrinho permanece | §Casos de borda: item inativo permanece até ser removido | Tabela de decisão | Alta |

### 6.9 Integração — `DELETE /cart` (`CART-CLEAR-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-CLEAR-001** | Integration | Limpar carrinho existente com itens | Carrinho com itens A e B | `DELETE /cart` | `204`; `Cart` e `CartItem` removidos (itens em cascata); `GET /cart` → `200 { cart: {} }` | §Fluxo DELETE / §Decisões | Caminho feliz | Alta |
| **CART-CLEAR-002** | Integration | Limpar sem carrinho → 404 sem criar registro | Sem carrinho | `DELETE /cart` | `404`; `Cart.count === 0` | §Decisões: carrinho inexistente 404 | Partição inválida | Média |
| **CART-CLEAR-003** | Integration | DELETE /cart não exige Content-Type JSON | Carrinho com item A | `DELETE /cart` com `Content-Type: text/plain` e sem body | `204`; carrinho removido (não `415`) | §Decisões JSON apenas / DELETE sem body | Tabela de decisão | Média |
| **CART-CLEAR-004** | Integration | Limpar carrinho vazio existente | Carrinho existente sem itens | `DELETE /cart` | `204`; carrinho removido; `GET /cart` → `{ cart: {} }` | §Fluxo DELETE | Valor-limite vazio | Média |

### 6.10 Integração — Autenticação, autorização e isolamento (`CART-AUTH-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-AUTH-001** | Integration | Todas as rotas exigem autenticação | Sem cookies; Origin confiável | `GET /cart`, `POST /cart/items`, `PATCH /cart/items/{uuid}`, `DELETE /cart/items/{uuid}`, `DELETE /cart` | `401` em todas; nenhum carrinho/item criado | §Rotas: requireAuth | Partição inválida | Alta |
| **CART-AUTH-002** | Integration | Access token inválido/expirado → 401 | Token malformado e JWT expirado | `GET /cart` e `POST /cart/items` | `401`; sem efeitos | §Rotas: requireAuth | Partição inválida + valor-limite temporal | Alta |
| **CART-AUTH-003** | Integration | Isolamento de leitura entre usuários | Usuário A com carrinho e itens; usuário B autenticado sem carrinho | B faz `GET /cart` | `200 { cart: {} }`; B não vê id, itens nem totais de A | §Rotas: userId do token | Tabela de decisão/isolamento | Crítica |
| **CART-AUTH-004** | Integration | Isolamento de escrita entre usuários | A com item do produto P; B autenticado sem carrinho | B faz `PATCH`/`DELETE /cart/items/{P}` e `DELETE /cart`; depois B adiciona P | PATCH/DELETE A → `404`; DELETE /cart B → `404`; cart A intacto; B adiciona P → cria carrinho próprio distinto sem alterar A | §Rotas: userId do token; §Decisões | Tabela de decisão/isolamento | Crítica |

### 6.11 Integração — Origin/CSRF (`CART-ORIGIN-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-ORIGIN-001** | Integration | GET /cart não exige Origin/Referer | Usuário autenticado com carrinho | `GET /cart` sem `Origin`/`Referer` | `200 { cart }`; não é bloqueado por Origin | §Rotas: requireTrustedOrigin ignora GET | Tabela de decisão | Média |
| **CART-ORIGIN-002** | Integration | Mutações com Origin inválida ou ausente → 403 sem efeitos | Usuário autenticado; carrinho com item A; produto B | `POST /cart/items`, `PATCH /cart/items/{A}`, `DELETE /cart/items/{A}`, `DELETE /cart` com `Origin: https://evil.example` e sem Origin/Referer | `403` em todas; carrinho, item e totais inalterados | §Rotas: requireTrustedOrigin em mutações | Tabela de decisão/partição inválida | Alta |
| **CART-ORIGIN-003** | Integration | Referer confiável como fallback em mutação | Usuário autenticado sem carrinho; produto ativo | `POST /cart/items` sem Origin e com `Referer: ${FRONTEND_URL}/...` | Passa pela validação de Origin e executa a ação (`200 { cart }`) | §Rotas: requireTrustedOrigin (fallback Referer) | Tabela de decisão | Média |

### 6.12 Integração — Fluxo completo e concorrência (`CART-FLOW-*`, `CART-CONC-*`)

| ID | Tipo | Caso | Pré-condições | Entrada | Resultado esperado | Regra validada | Técnica | Risco / Obs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **CART-FLOW-001** | Integration | Ciclo completo add → add → get → patch → remove → get → clear → get | Usuário autenticado; produtos A e B ativos | POST A(2), POST B(1), GET, PATCH A(5), DELETE B, GET, DELETE /cart, GET | `200` → `200` → `200` (itens A,B; totais corretos) → `200` (A=5) → `204` → `200` (só A, totais atualizados) → `204` → `200 { cart: {} }` | §Fluxos completos | Transição de estados ponta a ponta | Alta |
| **CART-CONC-001** | Integration | Criação concorrente do carrinho para o mesmo usuário | Usuário sem carrinho; produtos A e B ativos | Dois `POST /cart/items` em paralelo: A(1) e B(1) | Ambos `200` (nenhum `500` por `P2002`); `Cart.count === 1`; itens A e B presentes no mesmo carrinho | §Casos de borda: Cart.userId único / capturar P2002 e reler | Concorrência | Alta |

---

## 7. Mapeamento de bugs → testes

| Bug ID | Testes que devem falhar antes da correção | Descrição do defeito |
| --- | --- | --- |
| **BUG-CART-001** | `CART-ORIGIN-002` (e regressão em `AUTH-MW-005/006`, `AUTH-ORIGIN-001/002/004/006`) | `requireTrustedOrigin` desativado (`403` comentado e `next()` sempre chamado): mutações com Origin inválida/ausente retornam `200`/`204` e alteram dados |

Detalhes em `docs/bugs/cart.md`.

---

## 8. Premissas e decisões confirmadas

| ID | Dúvida/premissa | Decisão | Impacto nos testes |
| --- | --- | --- | --- |
| **P-01** | Validar apenas status code ou também mensagens em pt-BR? | **Sim, apenas status code**; mensagens pt-BR são contrato, sem asserção textual | Todos os casos de erro |
| **P-02** | Estender `prisma/schema.test.prisma` com models do cart adaptados ao SQLite | **Sim**; schema de teste ampliado com `Product`, `ProductMedia`, `Cart`, `CartItem` (`material` String, `occasion` Json, `Decimal` sem atributo nativo). Não altera schema de produção | Toda a integração |
| **P-03** | `POST /cart/items` com falha não deve criar carrinho vazio? | **Tanto faz** — não asserir existência/ausência de `Cart` vazio em falha de POST; validar apenas que `CartItem`/quantidade/estoque não foram alterados | `CART-ADD-004/006/007/008/012` ajustados para não exigir `Cart.count === 0` |
| **P-04** | `DELETE /cart/items/:productId` de produto inativo é permitido? | **Sim** | `CART-REMOVE-009` |
| **P-05** | Produto hard-deletado: DELETE/PATCH do item retornam 404 de item | **Sim** | `CART-REMOVE-007`, `CART-PATCH-006` |
| **P-06** | Dois POST concorrentes para usuário sem carrinho: ambos 200, um Cart | **Sim** | `CART-CONC-001` |
| **P-07** | Ampliar cleanup global e criar helper/fixture de cart em testes | **Sim** | `tests/integration/setup.js`, `tests/integration/helpers/cart.js` |

---

## 9. Critérios de aceitação do plano

- [x] Todos os testes de integração executam contra SQLite temporário isolado.
- [x] Nenhum teste depende de `.env`, Supabase, Postgres de desenvolvimento ou dados reais.
- [x] Cada caso pode falhar de verdade (sem asserts triviais).
- [x] Resultados esperados derivam de `docs/cart-plan.md`, não da implementação.
- [x] Riscos críticos (isolamento, estoque, precisão, disponibilidade) estão cobertos.
- [x] Schema/setup de teste estendidos sem alterar código de produção.
- [x] Bugs encontrados registrados em `docs/bugs/cart.md` e mapeados para testes.
- [ ] Testes de auth existentes continuam passando — 6 falham por regressão em `requireTrustedOrigin` (BUG-CART-001) e 4 por BUG-001 já conhecido.

---

## 10. Status da implementação

- Ambiente de testes existente: **sim** (Vitest 5 + Supertest + Prisma/SQLite)
- Ajustes de infraestrutura para cart: **concluídos** (`schema.test.prisma`, cleanup de integração, helper/fixture de cart)
- Testes planejados: **61**
- Testes escritos: **61** (11 unitários + 50 integração)
- Testes passando: **60**
- Testes falhando: **1** (`CART-ORIGIN-002` — BUG-CART-001)
- Defeitos identificados: **1** (BUG-CART-001)

Resumo da última execução:

```bash
# somente cart
# 11 unitários passando; 50 integração: 49 passando, 1 falhando
# CART-ORIGIN-002: 200 × 403 (BUG-CART-001)

npm test
# 28 arquivos | 141 testes | 130 passando | 11 falhando
# - 1 falha de cart: CART-ORIGIN-002 (BUG-CART-001)
# - 6 falhas de auth por regressão do mesmo origin bypass:
#   AUTH-MW-005, AUTH-MW-006, AUTH-ORIGIN-001, AUTH-ORIGIN-002, AUTH-ORIGIN-004, AUTH-ORIGIN-006
# - 4 falhas já conhecidas de auth: BUG-001 (415)
```

## 11. Próximos passos

1. Corrigir **BUG-CART-001**: restaurar o `403` em `requireTrustedOrigin` para Origin inválida/ausente/Referer malformado (e remover o bypass de dev incondicional), se houver autorização para alterar implementação.
2. Reexecutar `npm test` e confirmar os 61 testes de cart passando e a regressão de auth resolvida.
3. Avaliar em separado a correção do BUG-001 (415 JSON) do auth.
4. Manter o plano e `docs/bugs/cart.md` atualizados a cada correção.
