# Plano — CRUD Admin de Produtos

Base: `Projetos/Aliancas eternas/index.md`, `prisma/schema.prisma`, `src/app.js`, middlewares/libs do auth (`docs/auth-plan.md`) e infraestrutura de testes em `tests/`.

Objetivo: implementar o CRUD administrativo de produtos (campos + mídias) protegido por role `ADMIN`. O catálogo público (`GET /products`) fica para o próximo passo, mas o service/serializer já serão desenhados para reuso.

---

## 1. Decisões de arquitetura

### Rotas e autorização

- Base: `/admin/products`.
- Todas as rotas usam, no router:
  ```js
  router.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'));
  ```
  - `requireTrustedOrigin` ignora GET/HEAD/OPTIONS e valida Origin/Referer nas mutações (mesma defesa CSRF sem token do auth).
  - Sem access token válido → `401 { error: "Não autorizado" }`.
  - Usuário autenticado sem role `ADMIN` → `403 { error: "Acesso negado" }`.
  - `role` vem do JWT; promoção manual no banco exige novo login/refresh para o admin acessar.
- Como não existe endpoint de admin, para testar é preciso atualizar `role = 'ADMIN'` manualmente no banco (Prisma Studio/SQL).

### Mudança de schema

- Adicionar `sku String?` em `Product`: **opcional, nullable, sem `@unique`** (o admin pode repetir ou deixar vazio). É um id interno livre digitado pelo admin, sem transformação além de `trim`; string vazia vira `null`; limite de 100 caracteres.
- Já aplicado no banco com `npx prisma db push` + `npm run db:generate` (mesmo workflow sem baseline de migrations).
- O restante de `Product` e `ProductMedia` já cobre todos os campos. Postgres suporta `Occasion[]`.
- Nenhuma variável de ambiente nova obrigatória.
- O soft delete usa `Product.active = false`; **não existe hard delete de produto** (preserva histórico de `OrderItem`, que é `Restrict`).

### Regras de domínio

- `Product.material` aceita **apenas** `PRATA`, `MOEDA_ANTIGA_BANHO_OURO_18K`, `ACO_INOXIDAVEL` (Zod enum próprio, não o enum completo do Prisma). `PRATA_925` e `PRATA_950` são escolha do cliente no pedido (`OrderItem.materialChoice`), não do produto.
- `sku`: string opcional/nullable livre para o admin (id interno). Não é único; pode repetir entre produtos ou ficar `null`. Busca do admin considera `name`, `slug` e `sku`.
- `slug`: único, minúsculo, `a-z0-9` separado por `-`. Opcional na criação: se omitido, gerado a partir de `name` (`slugify`: normaliza acentos, lowercase, troca não alfanumérico por `-`, colapsa hífens). Colisão em slug manual → `409`; colisão em slug automático → sufixo `-2`, `-3`... (retry). Em update, mudar `name` **não** altera `slug` (permalink estável); só muda se `slug` for enviado.
- `occasion`: array de `Occasion` (`CASAMENTO`, `NAMORO`, `NOIVADO`, `FORMATURA`, `BODAS`), mínimo 1, sem duplicatas.
- `price`, `size`, `weight`: `Decimal` no banco; entrada JSON numérica (ou string numérica via coerce), convertida para string com 2 casas (`toFixed(2)`) antes do Prisma. Resposta expõe esses campos como **string fixa de 2 casas** (`"299.90"`, `"18.00"`, `"4.50"`) para evitar imprecisão de float no contrato.
- `stock`: inteiro `>= 0` (default `0`).
- `engravingAvailable`: boolean (default `false`).
- `active`: não aceito na criação (sempre `true`); aceito no update para desativar/reativar. `DELETE` faz soft delete (`active = false`) e é idempotente.

### Mídias (upload separado)

- Upload em endpoint próprio (`multipart/form-data`), não misturado ao JSON de criação/edição.
- `multer` com `memoryStorage` e limites: **até 5 arquivos por request**, **5 MB por arquivo**, MIME permitidos `image/jpeg`, `image/png`, `image/webp`.
- Nome do arquivo no bucket é aleatório: `products/{productId}/{randomUUID()}.{ext}` (extensão derivada do MIME, nunca do nome original).
- `ProductMedia.imageUrl` guarda a URL pública gerada por `getPublicUrl(path)`. Para deletar do Storage, derivar o path da URL com helper novo `storagePathFromPublicUrl(url)` em `src/lib/storage.js` (remove o prefixo público do bucket).
- Premissa: o bucket configurado em `SUPABASE_STORAGE_BUCKET` é **público para leitura** (já existe `getPublicUrl` no projeto). Se for privado, precisará de signed URLs no futuro.
- `position`: novos uploads entram no fim (`max(position)+1`); endpoint de reordenação recebe a permutação completa de IDs.
- Soft delete mantém as mídias/arquivos no Storage (reativação preserva o produto).

### Paginação/listagem

- Admin vê produtos ativos e inativos por padrão.
- Query params: `page` (default `1`), `limit` (default `20`, max `100`), `search` (nome/slug/sku, case-insensitive), `material`, `occasion`, `active` (`true`/`false`).
- Ordenação fixa: `createdAt desc`. Sem ordenação customizada no MVP.
- Busca usa `contains` + `mode: 'insensitive'` (Postgres). Observação: `mode: 'insensitive'` não é suportado no SQLite dos testes de integração; ver seção de testes.

### Dependência nova

```
npm install multer
```

- `multer` v2 (compatível com Express 5) para `multipart/form-data` com `memoryStorage`.
- O buffer de `req.files[i].buffer` é enviado ao Supabase via `uploadFile(path, buffer, { contentType })` (helper existente aceita Buffer/ArrayBufferView no server).

---

## 2. Endpoints e contratos

### Mensagens de resposta (pt-BR)

Conforme regra do `AGENTS.md`, todas as mensagens de resposta dos endpoints devem estar em **português do Brasil**. Erros no padrão existente: `{ "error": "..." }` e, para Zod, `{ "error": "Erro de validação", "issues": [...] }`. Textos planejados: `"Não autorizado"` (401), `"Acesso negado"` (403), `"Produto não encontrado"` (404), `"Slug já está em uso"` (409), `"Arquivo muito grande"` (413), `"Tipo de arquivo não suportado"` (415), `"Origem inválida"` (403). Ao implementar, o error handler global de `src/app.js` e as mensagens do auth já estão em pt-BR; manter o padrão e usar `src/config/zod.js` para mensagens Zod localizadas.

### Shape `Product` (resposta)

```json
{
  "id": "uuid",
  "name": "Aliança Prata Lisa",
  "slug": "alianca-prata-lisa",
  "sku": "AL-PRATA-001",
  "description": "Aliança em prata 950 com acabamento polido.",
  "price": "299.90",
  "material": "PRATA",
  "occasion": ["CASAMENTO", "NOIVADO"],
  "size": "18.00",
  "stock": 10,
  "weight": "4.50",
  "engravingAvailable": true,
  "active": true,
  "media": [
    {
      "id": "uuid",
      "position": 0,
      "imageUrl": "https://<projeto>.supabase.co/storage/v1/object/public/storage/products/<productId>/<uuid>.jpg",
      "createdAt": "2026-12-23T12:00:00.000Z"
    }
  ],
  "createdAt": "2026-12-23T12:00:00.000Z",
  "updatedAt": "2026-12-23T12:00:00.000Z"
}
```

`media` sempre ordenada por `position asc` (empate por `createdAt asc`).

### `GET /admin/products`

Query:
- `page` int >= 1 (default 1)
- `limit` int 1–100 (default 20)
- `search` string 1–100 (opcional; busca em `name`, `slug` e `sku`)
- `material` enum dos 3 materiais de produto (opcional)
- `occasion` enum `Occasion` (opcional)
- `active` `"true" | "false"` → boolean (opcional; omitido = todos)

Resposta `200`:
```json
{
  "data": [ /* Product[] */ ],
  "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```
Erros: `400` query inválida, `401`, `403`.

### `GET /admin/products/:id`

- `id` precisa ser UUID válido (`z.uuid()`).
- Retorna ativo ou inativo.
- `200 { "product": Product }`
- `400` UUID inválido / `401` / `403` / `404 { "error": "Produto não encontrado" }`

### `POST /admin/products`

Body JSON:
```json
{
  "name": "Aliança Prata Lisa",
  "description": "Aliança em prata 950 com acabamento polido.",
  "price": 299.9,
  "material": "PRATA",
  "occasion": ["CASAMENTO", "NOIVADO"],
  "size": 18,
  "stock": 10,
  "weight": 4.5,
  "engravingAvailable": true,
  "slug": "alianca-prata-lisa",
  "sku": "AL-PRATA-001"
}
```

Validação Zod:
| Campo | Regra |
|---|---|
| `name` | string trim, 2–150, obrigatório |
| `slug` | opcional; trim + lowercase; regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`; 2–180 |
| `sku` | opcional/nullable; string trim, 1–100; `""` ou `null` → `null`; **não único** (sem `@unique`), sem regex |
| `description` | string trim, 1–5000, obrigatório |
| `price` | número/coerce finito, `> 0`, `<= 99999999.99`, obrigatório |
| `material` | `PRATA \| MOEDA_ANTIGA_BANHO_OURO_18K \| ACO_INOXIDAVEL`, obrigatório |
| `occasion` | array de `Occasion`, min 1, max 5, sem duplicatas, obrigatório |
| `size` | número/coerce finito, `> 0`, `<= 999.99`, obrigatório |
| `stock` | int >= 0, default `0` |
| `weight` | número/coerce finito, `> 0`, `<= 99999999.99`, obrigatório |
| `engravingAvailable` | boolean, default `false` |

- Campos desconhecidos (ex.: `active`, `role`, `media`) são removidos pelo Zod.
- `201 { "product": Product }` (com `media: []`).
- `400` validação; `409 { "error": "Slug já está em uso" }` (slug manual duplicado); `401`; `403`.
- `sku` duplicado **não** gera erro (repetição permitida).

### `PATCH /admin/products/:id`

Body: parcial com os mesmos campos do create (incluindo `sku`, que pode ser `null` para limpar) + `active: boolean`. Precisa ter **pelo menos um campo** (`.refine`), senão `400`.
- Não aceita `media` (gerenciado pelos endpoints de mídia).
- Mesmas regras de slug/occasion/etc. quando presentes.
- Se `slug` enviado e já existir em outro produto → `409`.
- `200 { "product": Product }`
- `400` / `401` / `403` / `404` / `409`

### `DELETE /admin/products/:id`

- Soft delete: `active = false`. Idempotente (já inativo → `204`).
- `204` sem body; `400` UUID inválido; `401`; `403`; `404` produto inexistente.
- Reativar: `PATCH /admin/products/:id` com `{ "active": true }`.

### `POST /admin/products/:id/media`

- Content-Type `multipart/form-data`, campo de arquivo **`files`** (até 5).
- Tipos: `image/jpeg` (`.jpg`), `image/png` (`.png`), `image/webp` (`.webp`); máx 5 MB cada.
- Produto precisa existir (inclusive inativo).
- Upload sequencial (ou paralelo controlado) para `products/{productId}/{uuid}.{ext}`; cria linhas em `ProductMedia` com posições continuando o maior `position` atual; se falhar no meio, remove os arquivos já enviados e não cria linhas (compensação best-effort).
- `201 { "media": [ /* todas as mídias do produto, ordenadas */ ] }`
- `400` nenhum arquivo / validação; `401`; `403`; `404` produto inexistente; `413` arquivo > 5 MB; `415` MIME não suportado; `429`? (não obrigatório).

### `PATCH /admin/products/:id/media/order`

Body:
```json
{ "mediaIds": ["uuid-b", "uuid-a", "uuid-c"] }
```
- Precisa ser uma permutação exata das mídias do produto (mesmos IDs, sem duplicar/faltar); senão `400`.
- Atualiza `position` de 0..n-1 em transação.
- `200 { "media": [ /* ordenadas pela nova posição */ ] }`
- `400` / `401` / `403` / `404`.

### `DELETE /admin/products/:id/media/:mediaId`

- Verifica que a mídia pertence ao produto (`404` se não existir/não for dele).
- Remove o objeto do Storage (derivando path da `imageUrl`; ignora objeto já ausente) e depois a linha de `ProductMedia`.
- `204`; `400` UUID inválido; `401`; `403`; `404`.

---

## 3. Fluxos

### Criar produto
```
POST /admin/products (Origin válida + admin)
  → validateBody(createProductSchema)
  → service.createProduct: monta slug (manual ou slugify + retry em colisão)
  → converte price/size/weight para string com 2 casas
  → prisma.product.create (include media)
  → catch P2002 no slug → slug manual? 409 : retry com sufixo
  → 201 { product }
```

### Atualizar produto
```
PATCH /admin/products/:id
  → validateParams(id uuid) + validateBody(updateProductSchema)
  → busca produto (404 se não existe)
  → prisma.product.update(data parcial; decimais formatados)
  → catch P2002 slug → 409
  → 200 { product }
```

### Soft delete
```
DELETE /admin/products/:id
  → validateParams(id uuid)
  → update active=false (se não existir → 404; idempotente se já false)
  → 204
```

### Listar
```
GET /admin/products?page=&limit=&search=&material=&occasion=&active=
  → validateQuery(listProductsQuerySchema) (parse em req.validatedQuery)
  → where dinâmico: active/material/occasion e search com OR em name/slug/sku (contains + insensitive)
  → include media (orderBy position)
  → prisma.$transaction([findMany, count])
  → 200 { data, meta }
```

### Upload de mídia
```
POST /admin/products/:id/media (multipart)
  → admin + origin
  → validateParams(id uuid) → busca produto (404)
  → uploadImages (multer memoryStorage: files<=5, fileSize<=5MB, fileFilter MIME)
  → para cada arquivo: uploadFile(path, buffer, { contentType })
  → prisma.$transaction: cria ProductMedia com positions sequenciais
  → falha: deleteFiles dos já enviados + propaga erro
  → 201 { media: todas ordenadas }
```

### Reordenar mídia
```
PATCH /admin/products/:id/media/order
  → validateBody({ mediaIds: uuid[] })
  → busca mídias do produto; compara conjunto/quantidade (400 se divergir)
  → prisma.$transaction: update position de cada id
  → 200 { media }
```

### Remover mídia
```
DELETE /admin/products/:id/media/:mediaId
  → busca mídia com productId === id (404 se não)
  → deleteFiles([storagePathFromPublicUrl(media.imageUrl)]) (ignora ausente)
  → prisma.productMedia.delete
  → 204
```

---

## 4. Middlewares

### Existentes (reutilizados)
- `requireTrustedOrigin` — valida Origin/Referer em mutações (router-level).
- `requireAuth` — valida access token e seta `req.user`.
- `requireRole('ADMIN')` — exige role admin.
- `validateBody(schema)` — já existe, continua para JSON.
- Error handler global em `src/app.js`.

### Novos / editados
| Middleware | Arquivo | Aplicação | Comportamento / falha |
|---|---|---|---|
| `validateQuery(schema)` | `src/middlewares/validate.js` (editar) | GET list | parseia `req.query` e guarda em `req.validatedQuery` (Express 5: `req.query` é getter somente leitura, não sobrescrever). `ZodError` → `400` |
| `validateParams(schema)` | `src/middlewares/validate.js` (editar) | rotas com `:id` / `:mediaId` | parseia `req.params` e guarda em `req.validatedParams`. `ZodError` → `400` |
| `uploadImages` | `src/middlewares/upload.js` (novo) | `POST /admin/products/:id/media` | wrapper do `multer` (`memoryStorage`, `limits: { fileSize: 5MB, files: 5 }`, `fileFilter` MIME). Traduz `MulterError`: `LIMIT_FILE_SIZE` → `HttpError(413, ...)`; demais `LIMIT_*` → `HttpError(400, ...)`; MIME inválido → `HttpError(415, ...)`. Sucesso: `req.files` |
| Handler de erro de upload | dentro de `uploadImages` (wrapper) | — | evita importar multer no `app.js`; erros viram `HttpError` e seguem o handler global |

Observações:
- `validateBody` e os novos helpers convivem; `validateParams`/`validateQuery` não alteram os objetos originais para evitar o problema de getter do Express 5.
- Ordem nas rotas: `validateParams` antes de chamar controller/service; em upload, `uploadImages` antes do controller e depois de validar `:id`/existência do produto (para não gastar upload de produto inexistente).

---

## 5. Arquivos e estrutura

### Novos
```
src/modules/products/
  product.routes.js          # router /admin/products (todas as rotas admin + mídia)
  product.controller.js      # handlers HTTP (produto + mídia)
  product.service.js         # CRUD produto, slug/retry, listagem, serialização
  product-media.service.js   # upload storage + DB, reorder, delete
  product.schemas.js         # Zod: create/update/query/params/reorder + enums de produto/ocasião

src/middlewares/
  upload.js                  # uploadImages (multer memoryStorage + tratamento de erros)

src/utils/
  slug.js                    # slugify(name)
  public-product.js          # productInclude + toPublicProduct (decimais string, media ordenada)
```

### Editados
```
src/middlewares/validate.js  # + validateQuery, validateParams
src/lib/storage.js           # + storagePathFromPublicUrl(url)
src/app.js                   # + app.use('/admin/products', adminProductRouter)
package.json / package-lock.json  # + multer
AGENTS.md                    # documentar módulo/rotas após implementar
prisma/schema.test.prisma    # (se forem adicionar testes de integração) incluir Product/ProductMedia/enums
```

### Detalhe dos arquivos
- **`product.schemas.js`**:
  - `productMaterialSchema = z.enum(['PRATA', 'MOEDA_ANTIGA_BANHO_OURO_18K', 'ACO_INOXIDAVEL'])`
  - `occasionSchema = z.enum(['CASAMENTO', 'NAMORO', 'NOIVADO', 'FORMATURA', 'BODAS'])`
  - `slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(2).max(180)`
  - `createProductSchema`, `updateProductSchema` (parcial + `active`, refine >= 1 campo), `listProductsQuerySchema`, `productIdParamSchema`, `mediaIdParamSchema`, `reorderMediaSchema`
  - Cuidado com defaults no schema de update: usar shape base sem defaults e aplicar default só no create (evitar default sobrescrever campo omitido no PATCH).
- **`public-product.js`**:
  - `productInclude = { media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } }`
  - `toPublicProduct(product)`: converte `price`, `size`, `weight` via `.toFixed(2)`; mapeia `media` para `{ id, position, imageUrl, createdAt }`; não esconde inativos (admin vê tudo).
- **`product.service.js`**: `listProducts(filters)`, `getProductById(id)`, `createProduct(input)`, `updateProduct(id, input)`, `softDeleteProduct(id)`; `sku` repassado direto (trim/empty→null); catch `P2002` no campo `slug` → `HttpError(409, 'Slug já está em uso')` (ou retry se slug automático).
- **`product-media.service.js`**: `addMedia(productId, files)`, `reorderMedia(productId, mediaIds)`, `deleteMedia(productId, mediaId)`; usa `uploadFile`, `getPublicUrl`, `deleteFiles`, `storagePathFromPublicUrl`.
- **`product.routes.js`**:
  ```js
  router.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'));

  router.get('/', validateQuery(listProductsQuerySchema), list);
  router.get('/:id', validateParams(productIdParamSchema), getOne);
  router.post('/', validateBody(createProductSchema), create);
  router.patch('/:id', validateParams(productIdParamSchema), validateBody(updateProductSchema), update);
  router.delete('/:id', validateParams(productIdParamSchema), remove);

  router.post('/:id/media', validateParams(productIdParamSchema), uploadImages, addMedia);
  router.patch('/:id/media/order', validateParams(productIdParamSchema), validateBody(reorderMediaSchema), reorderMedia);
  router.delete('/:id/media/:mediaId', validateParams(mediaIdParamSchema), removeMedia);
  ```

---

## 6. Segurança / casos de borda

- **Autorização**: todas as rotas admin passam por `requireRole('ADMIN')`; role vem do JWT (max 15 min de defasagem).
- **CSRF**: `requireTrustedOrigin` no router (mutações JSON e multipart); sem CSRF token.
- **Upload**: nunca confiar em `originalname`/extensão; extensão derivada do MIME permitido; nome aleatório; limite de tamanho e quantidade; memória (sem arquivo temporário em disco).
- **Path traversal**: path montado só com `productId` (UUID validado) + UUID aleatório + extensão fixa.
- **Compensação**: falha no upload parcial ou na criação das linhas → apaga objetos já enviados.
- **Slug**: colisão manual → `409`; automático → retry com sufixo; `P2002` tratado.
- **Soft delete**: nunca deletar produto fisicamente; mídias e URLs preservadas.
- **Decimal**: formatar no service/serializer; nunca confiar em arredondamento do cliente.
- **Mídia de outro produto**: `deleteMedia` valida `productId`; `reorder` valida permutação exata.
- **Arquivo órfão no Storage**: `deleteMedia` ignora objeto já inexistente.
- **Limpeza**: `storagePathFromPublicUrl` deve fazer `decodeURIComponent` do path e validar que a URL pertence ao bucket configurado antes de remover.
- **MIME spoofing**: validação de MIME do multer é básica; opcionalmente verificar magic bytes (jpeg/png/webp) no buffer antes de subir — recomendado como hardening.

---

## 7. Testes

### Manuais (obrigatórios antes de concluir)
- Sem cookie → `401` em qualquer rota admin.
- Usuário `USER` logado → `403`.
- Admin logado (promover manualmente no banco e relogar):
  - `POST /admin/products` mínimo válido → `201`, slug automático, `media: []`, `sku: null`
  - `POST` com `sku` preenchido → `201` com o `sku`; dois produtos com o mesmo `sku` → ambos `201` (não é único)
  - `POST` com slug manual duplicado → `409`
  - `POST` com `material: "PRATA_925"` → `400`
  - `POST` com `occasion: []` ou repetida → `400`
  - `POST` com `price: "abc"` / negativo → `400`
  - `GET /admin/products/:id` inexistente → `404`; UUID inválido → `400`
  - `GET /admin/products` com paginação, `search` (nome, slug e `sku`), `material`, `occasion`, `active`
  - `PATCH` parcial (ex.: só `stock`), troca de slug para existente → `409`, body vazio → `400`, `{ active: true }` reativa, `{ sku: null }` limpa o sku, `{ sku: "" }` também limpa
  - `DELETE` → `204` e produto continua listado com `active: false`; segundo `DELETE` → `204`
  - `POST .../media` com 1–5 imagens válidas → `201`, `imageUrl` pública acessível, `position` sequencial
  - upload com tipo inválido → `415`, arquivo > 5 MB → `413`, > 5 arquivos → `400`
  - `PATCH .../media/order` com permutação válida → `200` posições 0..n-1; IDs faltando/extra → `400`
  - `DELETE .../media/:mediaId` → `204`, objeto removido do Storage e linha do banco; mídia de outro produto → `404`
  - Origin inválida em mutação → `403`

### Automatizados (opcional nesta etapa, alinhado ao `tests/README.md`)
- Unitários (`tests/unit/`): `slugify`, schemas Zod (material restrito, occasion única, update vazio, `sku` trim/empty→null, query coerce) e `toPublicProduct` (decimais, `sku`, ordenação de mídia).
- Integração (`tests/integration/`): requer estender `prisma/schema.test.prisma` com `Product`/`ProductMedia` (SQLite: sem enum nativo → strings; `Decimal` vira `Float`/`String`; `occasion` sem array → JSON string ou tabela) e mockar/isolair Supabase Storage (`vi.mock` em `src/lib/storage.js`). Observação: `mode: 'insensitive'` não existe no SQLite; ajustar busca para teste ou abstrair.
- O setup atual só limpa `refresh_tokens` e `users`; adicionar cleanup de `product_media` e `products` no `beforeEach` de integração.

---

## 8. Ordem de implementação

1. Schema: `sku String?` em `Product` (já aplicado via `npx prisma db push` + `npm run db:generate`)
2. `npm install multer`
3. `src/utils/slug.js` + `src/utils/public-product.js` (incluir `sku` no serializer)
4. `src/middlewares/validate.js` (`validateQuery`, `validateParams`) + `src/middlewares/upload.js`
5. `src/lib/storage.js` (`storagePathFromPublicUrl`)
6. `src/modules/products/product.schemas.js` (`sku` opcional/nullable no create/update)
7. `src/modules/products/product.service.js` (CRUD produto, busca com `sku`, slug/`P2002`)
8. `src/modules/products/product.controller.js` + `product.routes.js`
9. `src/app.js` (montar `/admin/products`; alinhar mensagens de erro em pt-BR com o error handler global e o `AGENTS.md`)
10. Testes manuais (com admin real no banco) e, se desejado, unitários/integração
11. Atualizar `AGENTS.md` (estrutura, rotas admin, multer) e este plano se algo mudar

---

## 9. Pontos para confirmar

1. Base `/admin/products` (com `requireRole('ADMIN')`) ok?
2. Mídias em endpoints separados (`POST .../media`, `PATCH .../media/order`, `DELETE .../media/:mediaId`) em vez de multipart no create/update?
3. `slug` opcional no create (auto a partir do nome) e imutável em rename, salvo envio explícito?
4. `occasion` mínimo 1?
5. Decimais (`price`, `size`, `weight`) retornados como string `"299.90"`?
6. Limites de upload: 5 arquivos/request, 5 MB/arquivo, `jpeg/png/webp`?
7. Bucket público para leitura das imagens (usa `getPublicUrl`)?
8. Paginação default 20 / max 100, ordenação `createdAt desc`, sem sort customizado?
9. `DELETE` é soft delete (`active=false`) e idempotente, com reativação via `PATCH`?
10. `sku`: limite de 100 chars, `""`/`null` → `null`, busca do admin inclui `sku` — ok?
11. Incluir testes automatizados nesta etapa ou só manuais?

---

## 10. Fora de escopo (por enquanto)

- Catálogo público (`GET /products`, `GET /products/:slug`) — próximo passo; `product.service`/`toPublicProduct` preparados para reuso.
- CRUD de cart/orders, webhook, job de pedidos.
- Hard delete de produto ou mídia.
- Transformação/otimização de imagens, thumbnails, CDN, signed URLs para bucket privado.
- Gerenciamento de usuários admin/seed.
- Busca full-text, filtros de preço/tamanho, ordenação customizada, facets.
- Logs de auditoria de alterações admin.
