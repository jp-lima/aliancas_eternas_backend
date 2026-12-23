# Tasks — CRUD Admin de Produtos

Status: **implementado e testado manualmente** (testes automatizados removidos — `AGENTS.md` → Rules: não criar testes).

Baseado em `docs/admin-products-plan.md`. Marcar `[x]` conforme concluir.

## 0. Decisões assumidas

- Base `/admin/products` com `requireTrustedOrigin`, `requireAuth`, `requireRole('ADMIN')`.
- Mídia centralizada em `POST`/`PATCH`; **sem** endpoints separados de mídia.
- `POST`/`PATCH` aceitam **apenas `multipart/form-data`** (JSON/outros → `415`).
- `files` (sequência de arquivos) + `positions` (JSON array de inteiros, ex.: `[0,2]`) em pares por índice; posições `0–2`, máx. 3 por produto/request, lacunas permitidas.
- `PATCH`: posição ocupada substitui; vazia adiciona; não citada intacta; `removePositions` remove (vazia = no-op).
- Mensagens de resposta em pt-BR; validação Zod via `src/config/zod.js`.

## 1. Dependências

- [x] Instalar `multer`
- [x] Conferir `package.json` e `package-lock.json`

## 2. Prisma

- [x] Adicionar `@@unique([productId, position])` em `ProductMedia` (schema já tem `Product.sku String?`)
- [x] Validar schema (`npx prisma validate`)
- [x] Aplicar schema no banco (`npm run db:push`; verificar antes se há `product_media` com posição duplicada)
- [x] Regenerar client (`npm run db:generate`)

## 3. Storage (`src/lib/storage.js`)

- [x] Adicionar `storagePathFromPublicUrl(url)`: remove prefixo público do bucket, `decodeURIComponent` e valida que pertence ao bucket configurado

## 4. Middlewares

- [x] `src/middlewares/validate.js`:
  - [x] `validateQuery(schema)` — parseia `req.query` em `req.validatedQuery` (não sobrescrever `req.query`)
  - [x] `validateParams(schema)` — parseia `req.params` em `req.validatedParams`
- [x] `src/middlewares/upload.js`:
  - [x] `requireMultipart` — rejeita POST/PATCH sem `multipart/form-data` com `415 { error: "Tipo de conteúdo não suportado" }`
  - [x] `uploadImages` — wrapper `multer`:
    - [x] `memoryStorage`, `.array('files', 3)`
    - [x] `limits: { fileSize: 5MB, files: 3, fields: 50, fieldSize: 1MB }`
    - [x] `fileFilter`: apenas `image/jpeg`, `image/png`, `image/webp`; inválido → `HttpError(415, "Tipo de arquivo não suportado")`
    - [x] traduzir `MulterError`: `LIMIT_FILE_SIZE` → `413 "Arquivo muito grande"`; `LIMIT_FILE_COUNT`/`LIMIT_UNEXPECTED_FILE` → `400 "Máximo de 3 arquivos por requisição"`; outros `LIMIT_*` → `400` em pt-BR

## 5. Utils

- [x] `src/utils/slug.js`: `slugify(name)` (normaliza acentos, lowercase, não alfanumérico → `-`, colapsa/trim)
- [x] `src/utils/public-product.js`:
  - [x] `productInclude` com `media` ordenada por `position asc` (desempate `createdAt asc`)
  - [x] `toPublicProduct(product)` com `sku`, decimais `price`/`size`/`weight` em string `toFixed(2)`, mídias `{ id, position, imageUrl, createdAt }`

## 6. Módulo Products (`src/modules/products/`)

### `product.schemas.js`
- [x] Enums: `productMaterialSchema` (só `PRATA`, `MOEDA_ANTIGA_BANHO_OURO_18K`, `ACO_INOXIDAVEL`) e `occasionSchema`
- [x] `slugSchema` (trim/lowercase/regex, 2–180)
- [x] Preprocess multipart:
  - [x] `formNumber` (string numérica finita; `""` inválido)
  - [x] `formInt` (inteiro estrito >= 0; rejeitar `"1.5"`, `"1e2"`)
  - [x] `formBoolean` estrito (`"true"`/`"false"` ou boolean; não usar `coerce.boolean`)
  - [x] `formArray(itemSchema)` (string única → array de 1; array mantido)
  - [x] `nullableSku` (`""`/`null` → `null`; trim 1–100; ausente em PATCH mantém)
  - [x] `positionsSchema`: campo texto JSON array de int 0–2, único por request, opcional
  - [x] `removePositionsSchema`: campo texto JSON array de int 0–2, único por request, opcional (só PATCH)
- [x] `createProductSchema`: regras da tabela do plano; sem `removePositions`; defaults aplicados só no create
- [x] `updateProductSchema`: parcial sem defaults em omitidos + `active` + `positions` + `removePositions`; refine exigindo ao menos um campo reconhecido ou `removePositions` (arquivos checados em `parseMediaRequest`)
- [x] `listProductsQuerySchema` (`page`, `limit` 1–100, `search`, `material`, `occasion`, `active` `"true"`/`"false"`) e `productIdParamSchema`
- [x] `parseMediaRequest(req)`:
  - [x] `files` e `positions` com mesmo tamanho; `positions` não vazio sem `files` → `400` (`positions=[]` sem `files` é aceito)
  - [x] `removePositions` (PATCH) e `positions` sem interseção → `400`
  - [x] retornar `{ files, positions, removePositions }` com mensagens em pt-BR

### `product-media.service.js`
- [x] `uploadProductFiles(productId, files)`:
  - [x] path `products/{productId}/{randomUUID()}.{ext}` (extensão pelo MIME)
  - [x] `uploadFile(path, buffer, { contentType })` + `getPublicUrl(path)`
  - [x] falha parcial → `deleteFiles` dos já enviados e propaga erro
- [x] `deleteStoredMedia(imageUrls)` — `deleteFiles` via `storagePathFromPublicUrl`, best-effort (ignora ausente)
- [x] Helpers para montar linhas `{ position, imageUrl }` a partir dos pares validados

### `product.service.js`
- [x] `listProducts(filters)` — where dinâmico (`active`, `material`, `occasion` has, `search` OR em `name`/`slug`/`sku` com `mode: 'insensitive'`), paginação e `total`/`totalPages`
- [x] `getProductById(id)` — 404 `"Produto não encontrado"`
- [x] `createProduct(input, files)`:
  - [x] `productId = randomUUID()`
  - [x] slug manual ou `slugify(name)`; colisão manual → `409 "Slug já está em uso"`; automática → retry `-2`, `-3`...
  - [x] upload dos arquivos e criação em `prisma.$transaction` (Product + ProductMedia)
  - [x] falha no banco → apaga arquivos enviados
- [x] `updateProduct(id, input, files)`:
  - [x] busca produto (404); slug de outro produto → `409`
  - [x] upload dos novos arquivos
  - [x] transação: update parcial do produto; para cada par `(position, file)` substitui linha existente na posição (guarda URL antiga) ou cria se vazia; para cada `removePositions` apaga linha se existir (no-op se vazia)
  - [x] conflito de slot (`P2002`/`P2025`) → rollback + apaga novos arquivos + `409 "Conflito ao atualizar mídia, tente novamente"`
  - [x] após commit: apaga arquivos antigos (best-effort; loga falha)
- [x] `deleteProduct(id)` — hard delete (`prisma.product.delete`); `ProductMedia` em cascata; 404 se não existir

### Controller e rotas
- [x] `product.controller.js`: handlers `list`, `getOne`, `create`, `update`, `remove`; respostas `{ product }`, `{ data, meta }`, `204`; usa `req.files`
- [x] `product.routes.js`:
  - [x] `router.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'))`
  - [x] `GET /` → `validateQuery`, `list`
  - [x] `GET /:id` → `validateParams`, `getOne`
  - [x] `POST /` → `requireMultipart`, `uploadImages`, `validateBody(createProductSchema)`, `create`
  - [x] `PATCH /:id` → `validateParams`, `requireMultipart`, `uploadImages`, `validateBody(updateProductSchema)`, `update`
  - [x] `DELETE /:id` → `validateParams`, `remove`
  - [x] Nenhuma rota `/media` separada
- [x] `src/app.js`: montar `app.use('/admin/products', adminProductRouter)` antes do 404

## 7. Mensagens (pt-BR)

- [x] Conferir mensagens planejadas: `401 "Não autorizado"`, `403 "Acesso negado"`, `409 "Slug já está em uso"`, `404 "Produto não encontrado"`, `415 "Tipo de conteúdo não suportado"`, `413 "Arquivo muito grande"`, `415 "Tipo de arquivo não suportado"`, `400 "Máximo de 3 arquivos por requisição"`, erros de `positions`/`removePositions`, `409 "Conflito ao atualizar mídia, tente novamente"`
- [x] Nenhuma mensagem de erro em inglês vazando de `multer`/Zod/serviços

## 8. Testes manuais

- [x] Sem cookie → `401`; usuário `USER` → `403`; Origin inválida → `403`
- [x] `POST /admin/products` multipart mínimo → `201`, slug automático, `sku: null`, `media: []`
- [x] `POST` com JSON → `415`
- [x] `POST` com `sku` preenchido → `201`; dois produtos mesmo `sku` → ambos `201`
- [x] `POST` com slug manual duplicado → `409`
- [x] `POST` com `material=PRATA_925` → `400`; `occasion` ausente/repetida → `400`; `occasion` com 1 valor repetido → aceito
- [x] `POST` com `price=abc`/negativo → `400`
- [x] `POST` com 2 arquivos e `positions=[0,2]` → `201`, mídias ordenadas, lacuna na 1 ok
- [x] `POST` com `files` sem `positions`, `positions` sem `files`, tamanhos diferentes → `400`
- [x] `POST` com `positions` duplicada, `-1` ou `3` → `400`
- [x] `POST` com 4 arquivos → `400`; arquivo > 5 MB → `413`; MIME inválido → `415`
- [x] `PATCH` parcial só `stock` (multipart) → `200` demais campos intactos
- [x] `PATCH` sem campos reconhecidos nem mídia → `400`; `PATCH` JSON → `415`
- [x] `PATCH` com `positions=[0]` + novo arquivo em posição ocupada → `200`, linha nova na mesma posição, arquivo antigo removido do Storage, demais posições intactas
- [x] `PATCH` com `positions=[1]` + arquivo em posição vazia → `200`, cria mídia
- [x] `PATCH` com `removePositions=[2]` → `200` remove mídia/arquivo; repetir → `200` no-op
- [x] `PATCH` com `positions=[1]` + arquivo e `removePositions=[1]` → `400`
- [x] `PATCH` com `removePositions` duplicada → `400`
- [x] `PATCH` combinando campo + remoção + novo arquivo em outra posição → `200`
- [x] `PATCH` com `slug` de outro produto → `409`; `sku=` → `null`
- [x] `GET /admin/products/:id` inexistente → `404`; UUID inválido → `400`
- [x] `GET /admin/products` com paginação, `search` (nome/slug/sku), `material`, `occasion`, `active`
- [x] `DELETE` → `204` remove produto (e mídias em cascata); `GET` depois → `404`; segundo `DELETE` → `404`
- [x] Produto nunca passa de 3 mídias (posições 0,1,2)

## 9. Testes automatizados

- Removidos por regra do projeto (`AGENTS.md` → Rules: não criar testes). Cobertura via testes manuais da seção 8.

## 10. Documentação

- [x] Atualizar `AGENTS.md` (estrutura, rotas admin, multer, multipart-only, `@@unique` de media)
- [x] Revisar `docs/admin-products-plan.md` e `docs/tasks.md`

## 11. Fora de escopo (não fazer agora)

- [ ] Catálogo público (`GET /products`, `GET /products/:slug`)
- [ ] CRUD de cart/orders, webhook, job de pedidos
- [ ] Hard delete de produto ou mídia
- [ ] Mover mídia existente de posição sem reenviar arquivo
- [ ] Mais de 3 mídias por produto; corpo JSON nos endpoints admin de escrita
- [ ] Transformação/otimização de imagens, thumbnails, CDN, signed URLs
- [ ] Gerenciamento de usuários admin/seed
- [ ] Busca full-text, filtros de preço/tamanho, ordenação customizada, facets
- [ ] Logs de auditoria de alterações admin
