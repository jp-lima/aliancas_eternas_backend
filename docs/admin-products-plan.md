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

### Fluxo de mídia centralizado no POST/PATCH (multipart-only)

- **Não existem endpoints separados de mídia.** Upload, substituição, adição e remoção de mídia acontecem junto do produto:
  - `POST /admin/products` — cria produto (campos + `files`/`positions` opcionais).
  - `PATCH /admin/products/:id` — altera campos parciais + `files`/`positions`/`removePositions` opcionais.
- `POST` e `PATCH` de `/admin/products` aceitam **apenas `multipart/form-data`**. Qualquer outro `Content-Type` (inclusive `application/json`) → `415 { error: "Tipo de conteúdo não suportado" }`. GETs e DELETE não exigem multipart (DELETE não usa body).
- Motivo: formulário administrativo envia campos e imagens numa única requisição, e o PATCH multipart permite mandar só os campos alterados.
- Consequência para CSRF: multipart é um "simple request" no browser; a proteção sem CSRF token continua sendo `SameSite=Lax` + `requireTrustedOrigin` (aplicado no router, antes do parsing do multipart) + `requireRole('ADMIN')`. O antigo layer "JSON apenas" não se aplica a essas rotas; o middleware `requireMultipart` garante o whitelist de Content-Type.

### Regras de domínio

- `Product.material` aceita **apenas** `PRATA`, `MOEDA_ANTIGA_BANHO_OURO_18K`, `ACO_INOXIDAVEL` (Zod enum próprio, não o enum completo do Prisma). `PRATA_925` e `PRATA_950` são escolha do cliente no pedido (`OrderItem.materialChoice`), não do produto.
- `sku`: string opcional/nullable livre para o admin (id interno). Não é único; pode repetir entre produtos ou ficar `null`. Busca do admin considera `name`, `slug` e `sku`.
- `slug`: único, minúsculo, `a-z0-9` separado por `-`. Opcional na criação: se omitido, gerado a partir de `name` (`slugify`: normaliza acentos, lowercase, troca não alfanumérico por `-`, colapsa hífens). Colisão em slug manual → `409`; colisão em slug automático → sufixo `-2`, `-3`... (retry). Em update, mudar `name` **não** altera `slug` (permalink estável); só muda se `slug` for enviado.
- `occasion`: array de `Occasion` (`CASAMENTO`, `NAMORO`, `NOIVADO`, `FORMATURA`, `BODAS`), mínimo 1, sem duplicatas.
- `price`, `size`, `weight`: `Decimal` no banco; entrada numérica (string no multipart), convertida para string com 2 casas (`toFixed(2)`) antes do Prisma. Resposta expõe esses campos como **string fixa de 2 casas** (`"299.90"`, `"18.00"`, `"4.50"`).
- `stock`: inteiro `>= 0` (default `0`).
- `engravingAvailable`: boolean (default `false`).
- `active`: não aceito na criação (sempre `true`); aceito no update para marcar ativo/inativo (filtro da listagem). `DELETE` é **hard delete**: remove o registro de `Product` (e `ProductMedia` em cascata no banco); não é idempotente — segundo `DELETE` → `404`.

### Mídias: slots 0–2, no máximo 3 por produto

- `ProductMedia.position` é o slot da mídia no produto: **posições válidas `0`, `1` e `2`** (base 0). Máximo de **3 mídias por produto** e **3 arquivos por request**.
- Lacunas são permitidas: um produto pode ter mídias só nas posições 0 e 2.
- Um arquivo por posição: `ProductMedia` recebe `@@unique([productId, position])`. Com posições 0–2, a unicidade também garante o limite de 3 mídias por produto.
- Upload:
  - Campo de arquivo: **`files`** (repetido, máx. 3 — sequência de arquivos em ordem).
  - Campo de texto: **`positions`** (campo único com JSON array de inteiros 0–2, ex.: `positions=[0,2]`), com `positions[i]` correspondendo a `files[i]` pela ordem de envio.
  - Tipos: `image/jpeg` (`.jpg`), `image/png` (`.png`), `image/webp` (`.webp`); máx. **5 MB por arquivo**.
  - Nome no bucket: `products/{productId}/{randomUUID()}.{ext}` (extensão derivada do MIME, nunca do nome original).
- Semântica das posições:
  - **POST**: cada par `(positions[i], files[i])` cria uma mídia naquela posição. Posições não enviadas ficam vazias. Não há substituição (produto novo).
  - **PATCH**:
    - par `(positions[i], files[i])` em posição **já ocupada** → substitui: apaga a linha antiga + o arquivo antigo no Storage e coloca o novo arquivo na mesma posição;
    - par em posição **vazia** → cria a mídia naquela posição;
    - posição citada em **`removePositions`** (campo único com JSON array de inteiros 0–2, ex.: `[1]`) → apaga a mídia e o arquivo daquela posição; se a posição estiver vazia, é **no-op** (idempotente);
    - posição **ausente** de `positions` e `removePositions` → nada acontece.
- `ProductMedia.imageUrl` guarda a URL pública gerada por `getPublicUrl(path)`. Para deletar do Storage, derivar o path da URL com helper novo `storagePathFromPublicUrl(url)` em `src/lib/storage.js` (remove o prefixo público do bucket, faz `decodeURIComponent` e valida o bucket).
- Premissa: o bucket configurado em `SUPABASE_STORAGE_BUCKET` é **público para leitura** (já existe `getPublicUrl` no projeto). Se for privado, precisará de signed URLs no futuro.
- `DELETE /admin/products/:id` é hard delete: remove o produto e as linhas de `ProductMedia` em cascata no banco. Os arquivos das mídias no Storage não são removidos por essa rota (limpeza de Storage no delete fica como melhoria futura; hoje podem ficar órfãos).
- Mover uma mídia existente para outro slot sem reenviar o arquivo não é suportado (ver Fora de escopo).

### Mudança de schema

- `Product.sku String?` — **já aplicado** no banco com `npx prisma db push` + `npm run db:generate`.
- `ProductMedia`: adicionar `@@unique([productId, position])` (pendente de aplicar: `npx prisma db push` + `npm run db:generate`). Se existirem linhas duplicadas em `product_media` na base de dev, limpar antes do push.
- `Product` e `ProductMedia` já cobrem os demais campos; Postgres suporta `Occasion[]`.
- Nenhuma variável de ambiente nova obrigatória.
- `DELETE /admin/products/:id` usa **hard delete** (`prisma.product.delete`), removendo o produto e as linhas de `ProductMedia` em cascata. Produtos referenciados por `OrderItem` não podem ser deletados (`onDelete: Restrict`).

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

Conforme regra do `AGENTS.md`, todas as mensagens de resposta dos endpoints devem estar em **português do Brasil**. Erros no padrão existente: `{ "error": "..." }` e, para Zod, `{ "error": "Erro de validação", "issues": [...] }`. O error handler global de `src/app.js` e as mensagens do auth já estão em pt-BR; manter o padrão e usar `src/config/zod.js` para mensagens Zod localizadas.

Mensagens planejadas para o admin:
- `401 "Não autorizado"`, `403 "Acesso negado"`, `403 "Origem inválida"`
- `404 "Produto não encontrado"`
- `409 "Slug já está em uso"`
- `409 "Conflito ao atualizar mídia, tente novamente"` (conflito concorrente no slot)
- `415 "Tipo de conteúdo não suportado"` (Content-Type ≠ multipart em POST/PATCH)
- `413 "Arquivo muito grande"`
- `415 "Tipo de arquivo não suportado"`
- `400 "Máximo de 3 arquivos por requisição"`
- `400 "Quantidade de positions diferente da quantidade de files"`
- `400 "Posição de mídia inválida"` / `400 "Posição de mídia duplicada"`
- `400 "Posição não pode ser removida e substituída na mesma requisição"`
- `400 "Nenhum campo para atualizar"`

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

`media` sempre ordenada por `position asc` (no máximo 3 itens, posições 0–2).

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

Content-Type: **`multipart/form-data`** (outro → `415`).

Campos de texto (todos chegam como string; ver normalização na tabela):
```
name=Aliança Prata Lisa
description=Aliança em prata 950 com acabamento polido.
price=299.90
material=PRATA
occasion=CASAMENTO
occasion=NOIVADO
size=18.00
stock=10
weight=4.50
engravingAvailable=true
slug=alianca-prata-lisa          (opcional; se omitido, gera do name)
sku=AL-PRATA-001                (opcional; "" vira null)
```
Arquivos (opcionais):
```
files=<imagem1>
files=<imagem2>
positions=[0,1]
```
`positions[i]` ↔ `files[i]` pela ordem de envio. `positions` é um único campo de texto com JSON array (ex.: `positions=[0,1]`), mesmo tamanho de `files`, com valores 0–2 e sem repetição. Posições podem ser um subconjunto (ex.: `[0,2]`); `positions=[]` é aceito quando não há arquivos.

Validação Zod + normalização multipart:
| Campo | Regra |
|---|---|
| `name` | string trim, 2–150, obrigatório |
| `slug` | opcional; trim + lowercase; regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`; 2–180; `""` inválido |
| `sku` | opcional/nullable; trim, 1–100; `""` → `null`; **não único**, sem regex |
| `description` | string trim, 1–5000, obrigatório |
| `price` | string numérica finita, `> 0`, `<= 99999999.99`, obrigatório |
| `material` | `PRATA \| MOEDA_ANTIGA_BANHO_OURO_18K \| ACO_INOXIDAVEL`, obrigatório |
| `occasion` | campo repetido; 1 valor vira array de 1; array de `Occasion`; min 1, max 5, sem duplicatas; obrigatório |
| `size` | string numérica finita, `> 0`, `<= 999.99`, obrigatório |
| `stock` | inteiro string `>= 0`, default `0` |
| `weight` | string numérica finita, `> 0`, `<= 99999999.99`, obrigatório |
| `engravingAvailable` | `"true" \| "false"` (estrito), default `false` |
| `positions` | opcional; campo texto único com JSON array de inteiros 0–2 (ex.: `[0,2]`); único no request; obrigatório se houver `files`; `[]` aceito sem `files` |
| `files` | opcional; arquivos do campo `files`; até 3; 5 MB cada; jpeg/png/webp |
| `removePositions` | **não aceito no POST** (ignorado pelo Zod) |

Regras gerais:
- Campos desconhecidos são removidos pelo Zod.
- `files` sem `positions`, `positions` com valor sem `files`, tamanhos diferentes, `positions` duplicada ou fora de 0–2 → `400`.
- `files` > 3 → `400 "Máximo de 3 arquivos por requisição"`; arquivo > 5 MB → `413`; MIME inválido → `415`.
- `201 { "product": Product }` (já com as mídias enviadas).
- `400` validação; `409 { "error": "Slug já está em uso" }` (slug manual duplicado); `401`; `403`; `413`; `415`.
- `sku` duplicado **não** gera erro (repetição permitida).

### `PATCH /admin/products/:id`

Content-Type: **`multipart/form-data`** (outro → `415`).

Envia **apenas** os campos que quer alterar (todos opcionais), no mesmo formato de texto do POST, mais operações de mídia:
- `files` + `positions` (JSON array): pares para substituir/adicionar mídia nas posições indicadas (regras de 0–2, únicas, mesmo tamanho, até 3 arquivos por request).
- `removePositions` (JSON array de 0–2, ex.: `removePositions=[1]`): remove a mídia daquela posição; posição vazia = no-op; sem duplicatas.
- `removePositions` e `positions` com a **mesma posição** no mesmo request → `400`.
- Precisa ter **pelo menos uma operação**: algum campo reconhecido de produto, ou `files`, ou `removePositions`; sem nada reconhecido → `400 "Nenhum campo para atualizar"`.
- `sku=""` → limpa (`null`); ausente → mantém.
- `active` aceito (`"true"`/`"false"`) para desativar/reativar.
- `files` presente / `positions` ausente (ou vice-versa) → `400`.

Exemplo (troca foto da posição 1, adiciona na posição 2, remove a 0 e muda nome; posição 1 antiga é substituída):
```
name=Aliança Prata Lisa Premium
files=<novaFoto>
files=<fotoNova2>
positions=[1,2]
removePositions=[0]
```

Exemplo mínimo (só remove a posição 2):
```
removePositions=[2]
```

Comportamento:
- Posição ocupada por novo arquivo → substitui (linha + arquivo antigo removidos; novo arquivo na mesma posição).
- Posição vazia por novo arquivo → cria.
- `removePositions` → apaga mídia/arquivo; se vazia, no-op.
- Posições não citadas → intactas.
- `200 { "product": Product }` (com `media` já atualizada).
- `400` / `401` / `403` / `404` / `409` / `413` / `415`.
- Regras de slug/occasion/etc. iguais ao POST quando o campo for enviado; slug já existente em outro produto → `409`.

### `DELETE /admin/products/:id`

- **Hard delete**: remove a linha de `Product` do banco; linhas de `ProductMedia` são removidas em cascata.
- Não idempotente: produto inexistente → `404`. Sucesso → `204`.
- Não exige body/multipart.
- `204` sem body; `400` UUID inválido; `401`; `403`; `404` produto inexistente.
- Produto com `OrderItem` vinculado não pode ser deletado (`onDelete: Restrict`).

---

## 3. Fluxos

### POST /admin/products (multipart)
```
POST /admin/products
  → requireTrustedOrigin, requireAuth, requireRole('ADMIN')
  → requireMultipart (415 se não multipart)
  → uploadImages (multer memoryStorage: campo files, max 3 arquivos, 5MB, MIME)
  → validateBody(createProductSchema) (normaliza strings -> tipos; campos + positions)
  → parse/valida pares files×positions (400 se divergir/duplicar/fora 0–2)
  → service.createProduct:
      1. gera productId = randomUUID() (para o path do Storage)
      2. resolve slug (manual ou slugify com retry)
      3. sobe cada arquivo para products/{productId}/{uuid}.{ext}
         → se algum upload falhar: deleteFiles dos já enviados e propaga erro
      4. prisma.$transaction: cria Product (id gerado) + ProductMedia (position, imageUrl)
         → catch P2002 slug: retry/sufixo (slug automático) ou 409 (slug manual);
           em falha definitiva: deleteFiles dos arquivos enviados
  → 201 { product }
```
Nota: arquivos ficam em memória; só sobem depois da validação. Produto inexistente não se aplica aqui.

### PATCH /admin/products/:id (multipart)
```
PATCH /admin/products/:id
  → requireTrustedOrigin, requireAuth, requireRole('ADMIN')
  → validateParams(id uuid) (400)
  → requireMultipart (415)
  → uploadImages (mesmos limites)
  → validateBody(updateProductSchema) (parcial + positions + removePositions)
  → parse/valida pares files×positions e removePositions (400)
  → service.updateProduct:
      1. busca produto (404 se não existe)
      2. se slug enviado e já usado por outro → 409
      3. sobe novos arquivos para products/{productId}/{uuid}.{ext}
         → se upload falhar: deleteFiles dos já enviados e propaga erro
      4. prisma.$transaction:
          a. update dos campos do produto (se houver)
          b. para cada par (position, file):
               busca ProductMedia do produto naquela posição
               se existir: guarda imageUrl antiga e deleta a linha
               cria nova ProductMedia na mesma position com a nova imageUrl
          c. para cada removePositions:
               busca ProductMedia naquela posição
               se existir: guarda imageUrl e deleta a linha (se não existir: no-op)
         → catch P2002/P2025 de conflito de slot: rollback; deleteFiles dos arquivos novos; 409
      5. após commit: deleteFiles dos arquivos antigos coletados (best-effort; ignora objeto
         ausente; loga falha como órfão)
  → 200 { product } (reconsulta com include media ordenada)
```

### Hard delete
```
DELETE /admin/products/:id
  → validateParams(id uuid)
  → busca produto (404 se não existe)
  → prisma.product.delete (ProductMedia em cascata no banco)
  → 204
```

### Listar
```
GET /admin/products?page=&limit=&search=&material=&occasion=&active=
  → validateQuery(listProductsQuerySchema) (parse em req.validatedQuery)
  → where dinâmico: active/material/occasion e search com OR em name/slug/sku (contains + insensitive)
  → include media (orderBy position asc)
  → prisma.$transaction([findMany, count])
  → 200 { data, meta }
```

---

## 4. Middlewares

### Existentes (reutilizados)
- `requireTrustedOrigin` — valida Origin/Referer em mutações (router-level; roda antes do parsing multipart).
- `requireAuth` — valida access token e seta `req.user`.
- `requireRole('ADMIN')` — exige role admin.
- `validateBody(schema)` — existente; após multer parseia `req.body` (campos de texto normalizados pelo schema) e substitui pelo resultado.
- Error handler global em `src/app.js`.

### Novos / editados
| Middleware | Arquivo | Aplicação | Comportamento / falha |
|---|---|---|---|
| `validateQuery(schema)` | `src/middlewares/validate.js` (editar) | GET list | parseia `req.query` e guarda em `req.validatedQuery` (Express 5: `req.query` é getter somente leitura, não sobrescrever). `ZodError` → `400` |
| `validateParams(schema)` | `src/middlewares/validate.js` (editar) | rotas com `:id` | parseia `req.params` e guarda em `req.validatedParams`. `ZodError` → `400` |
| `requireMultipart` | `src/middlewares/upload.js` (novo) | POST `/` e PATCH `/:id` do admin | `req.is('multipart/form-data')` verdadeiro; senão `415 { error: "Tipo de conteúdo não suportado" }`. Roda antes do multer |
| `uploadImages` | `src/middlewares/upload.js` (novo) | POST `/` e PATCH `/:id` | wrapper do `multer` (`memoryStorage`, `.array('files', 3)`, `limits: { fileSize: 5MB, files: 3, fields: 50, fieldSize: 1MB }`, `fileFilter` MIME). Traduz `MulterError`: `LIMIT_FILE_SIZE` → `HttpError(413, "Arquivo muito grande")`; `LIMIT_FILE_COUNT`/`LIMIT_UNEXPECTED_FILE` → `HttpError(400, "Máximo de 3 arquivos por requisição")`; demais `LIMIT_*` → `HttpError(400, ...)`. MIME inválido no `fileFilter` → `HttpError(415, "Tipo de arquivo não suportado")`. Sucesso: `req.files` (array) e campos de texto em `req.body` via append-field (campos repetidos viram array) |

Observações:
- `validateParams(id)` roda antes do `uploadImages` no PATCH para não subir arquivo em memória com id inválido; `requireMultipart`/`uploadImages` vêm antes do `validateBody` (multer popula o body).
- Erros do multer são encapsulados em `HttpError` dentro do wrapper (não vaza inglês/`MulterError` para o handler global).
- Validação cruzada `files × positions` e `removePositions` fica num helper do módulo (`parseMediaRequest(req)` em `product.schemas.js`/`product.service.js`), chamado no controller/service após multer + validateBody; falha → `HttpError(400, ...)` em pt-BR.
- Não aplicar `requireMultipart` em GET/DELETE.

---

## 5. Arquivos e estrutura

### Novos
```
src/modules/products/
  product.routes.js          # router /admin/products (GETs, POST multipart, PATCH multipart, DELETE)
  product.controller.js      # handlers HTTP (produto + mídia do request)
  product.service.js         # CRUD produto, slug/retry, listagem, parseMediaRequest
  product.schemas.js         # Zod + preprocess multipart + schemas de params/query
  product-media.service.js   # upload/substituição/remoção no Storage + linhas ProductMedia

src/middlewares/
  upload.js                  # requireMultipart + uploadImages (multer memoryStorage + erros)

src/utils/
  slug.js                    # slugify(name)
  public-product.js          # productInclude + toPublicProduct (decimais string, media ordenada)
```

### Editados
```
src/middlewares/validate.js        # + validateQuery, validateParams
src/lib/storage.js                 # + storagePathFromPublicUrl(url)
src/app.js                         # + app.use('/admin/products', adminProductRouter)
package.json / package-lock.json   # + multer
prisma/schema.prisma               # + @@unique([productId, position]) em ProductMedia (sku já aplicado)
prisma/schema.test.prisma          # (se adicionar testes de integração) incluir Product/ProductMedia/enums
AGENTS.md                          # documentar módulo/rotas admin e multer após implementar
```

### Detalhe dos arquivos
- **`product.schemas.js`**:
  - enums: `productMaterialSchema = z.enum(['PRATA', 'MOEDA_ANTIGA_BANHO_OURO_18K', 'ACO_INOXIDAVEL'])`; `occasionSchema = z.enum(['CASAMENTO', 'NAMORO', 'NOIVADO', 'FORMATURA', 'BODAS'])`
  - `slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(2).max(180)`
  - preprocess multipart:
    - `formNumber`: string numérica (ou number) finita; `""` inválido; `Number(...)`.
    - `formInt`: inteiro >= 0 (ou coerce estrito com regex `^\d+$` para evitar `"1.5"`/`"1e2"`).
    - `formBoolean`: aceita boolean ou `"true"`/`"false"` **exatamente**; qualquer outra coisa inválida (não usar `z.coerce.boolean()`).
    - `formArray(itemSchema)`: se valor for string, envolve em `[valor]`; se array, mantém; valida cada item (usado em `occasion`).
    - `jsonArrayField(itemSchema)`: faz `JSON.parse` de um campo texto único; exige array; valida cada item (usado em `positions`, `removePositions`).
    - `nullableSku`: `""` ou `null` → `null`; ausente em PATCH continua `undefined`; `trim`, 1–100.
    - `positionsSchema`: `jsonArrayField(formInt)` com `0..2`, único no request, opcional.
    - `removePositionsSchema`: `jsonArrayField(formInt)` com `0..2`, único no request, opcional (só PATCH).
  - `createProductSchema`: campos obrigatórios/opcionais do POST; `positions` opcional; **sem** `removePositions` (ignorado).
  - `updateProductSchema`: campos parciais (sem defaults aplicados em omitidos — usar shape base sem defaults), `active` opcional, `positions`, `removePositions`; refine mínimo de campos + `removePositions` (arquivos checados em `parseMediaRequest`).
  - `listProductsQuerySchema`, `productIdParamSchema`.
  - `parseMediaRequest(req)`: lê `req.files ?? []` e `req.body.positions`/`removePositions` já parseados (JSON array); valida:
    - `files.length > 0` exige `positions` com mesmo tamanho; `positions` não vazio sem `files` → 400; `positions=[]` sem `files` é aceito;
    - no PATCH, `removePositions` e `positions` sem interseção; duplicatas já barradas no Zod;
    - retorna `{ files, positions, removePositions }` ou lança `HttpError(400, ...)`.
  - Sem defaults no update: aplicar default de `stock=0`/`engravingAvailable=false` só no create.
- **`public-product.js`**:
  - `productInclude = { media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } }`
  - `toPublicProduct(product)`: converte `price`, `size`, `weight` via `.toFixed(2)`; mapeia `media` para `{ id, position, imageUrl, createdAt }`; inclui `sku`; não esconde inativos.
- **`product.service.js`**:
  - `listProducts(filters)`, `getProductById(id)`, `createProduct(input, files)`, `updateProduct(id, input, files)`, `deleteProduct(id)`.
  - `sku` repassado direto (trim/empty→null); `P2002` no slug → 409/retry; conflito de slot de mídia (`P2002`/`P2025`) → 409.
  - transações de criação/atualização de produto + mídias; coleta URLs antigas e limpa Storage após commit; limpa novos uploads em falha.
- **`product-media.service.js`**:
  - `uploadProductFiles(productId, files)`: sobe cada arquivo para `products/{productId}/{uuid}.{ext}` com `uploadFile` + `getPublicUrl`; em falha parcial apaga enviados.
  - `deleteStoredMedia(imageUrls)`: `deleteFiles(imageUrls.map(storagePathFromPublicUrl))` best-effort (ignora ausente).
  - helpers puros para montar linhas `{ position, imageUrl }` a partir dos pares validados.
- **`product.routes.js`**:
  ```js
  router.use(requireTrustedOrigin, requireAuth, requireRole('ADMIN'));

  router.get('/', validateQuery(listProductsQuerySchema), list);
  router.get('/:id', validateParams(productIdParamSchema), getOne);
  router.post('/', requireMultipart, uploadImages, validateBody(createProductSchema), create);
  router.patch(
    '/:id',
    validateParams(productIdParamSchema),
    requireMultipart,
    uploadImages,
    validateBody(updateProductSchema),
    update,
  );
  router.delete('/:id', validateParams(productIdParamSchema), remove);
  ```
- **`upload.js`**: exports `requireMultipart` e `uploadImages` (wrapper `multer({ storage: memoryStorage(), limits, fileFilter }).array('files', 3)` com callback traduzindo erros para `HttpError`).

---

## 6. Segurança / casos de borda

- **Autorização**: todas as rotas admin passam por `requireRole('ADMIN')`; role vem do JWT (max 15 min de defasagem).
- **CSRF**: `requireTrustedOrigin` no router, antes do multer (mutações multipart incluídas); sem CSRF token; `requireMultipart` rejeita outros Content-Type.
- **Upload**: nunca confiar em `originalname`/extensão; extensão derivada do MIME permitido; nome aleatório; limites de tamanho/quantidade/campos; memória (sem arquivo temporário em disco).
- **Path traversal**: path montado só com `productId` (UUID validado) + UUID aleatório + extensão fixa.
- **Compensação**: falha no upload parcial, na validação cruzada ou no DB → apaga os arquivos novos já enviados; produto/linhas não mudam.
- **Slot ocupado**: substituição atômica em transação (apaga linha antiga e cria nova na mesma posição); `@@unique([productId, position])` impede duplicidade; conflito concorrente → `409` e rollback com limpeza dos novos arquivos.
- **Arquivos antigos**: removidos do Storage somente após commit do DB (best-effort; objeto já ausente é ignorado). Se a remoção falhar, loga URL/path órfão.
- **Remoção idempotente**: `removePositions` em posição vazia não falha.
- **Slug**: colisão manual → `409`; automático → retry com sufixo; `P2002` tratado.
- **Hard delete**: `DELETE` remove o produto fisicamente no banco (`ProductMedia` em cascata); arquivos no Storage não são limpos por essa rota e `OrderItem` com `onDelete: Restrict` impede deletar produtos já vendidos.
- **Decimal**: formatar no service/serializer; nunca confiar em arredondamento do cliente.
- **MIME spoofing**: validação de MIME do multer é básica; opcionalmente verificar magic bytes (jpeg/png/webp) no buffer antes de subir — recomendado como hardening.
- **Limpeza**: `storagePathFromPublicUrl` deve validar que a URL pertence ao bucket configurado antes de remover.

---

## 7. Testes

### Manuais (obrigatórios antes de concluir)
- Sem cookie → `401` em qualquer rota admin.
- Usuário `USER` logado → `403`.
- Admin logado (promover manualmente no banco e relogar):
  - Campos:
    - `POST /admin/products` multipart mínimo válido → `201`, slug automático, `sku: null`, `media: []`
    - `POST` com JSON / `application/x-www-form-urlencoded` → `415`
    - `POST` com `sku` preenchido → `201` com `sku`; dois produtos com mesmo `sku` → ambos `201`
    - `POST` com slug manual duplicado → `409`
    - `POST` com `material=PRATA_925` → `400`
    - `POST` com `occasion` ausente/vazia/repetida → `400`
    - `POST` com `price=abc`/negativo → `400`
    - `POST` com `occasion=CASAMENTO` (1 valor) → aceito como array de 1
    - `PATCH` parcial (só `stock`, multipart) → `200` demais campos intactos
    - `PATCH` sem campos reconhecidos nem mídia → `400`
    - `PATCH` com `slug` de outro produto → `409`; `sku=` → limpa (`null`)
    - `PATCH` JSON → `415`
    - `GET /admin/products/:id` inexistente → `404`; UUID inválido → `400`
    - `GET /admin/products` com paginação, `search` (nome, slug, sku), `material`, `occasion`, `active`
    - `DELETE` → `204` remove produto e mídias do banco; `GET` depois → `404`; segundo `DELETE` → `404`
  - Mídias:
    - `POST` com 2 arquivos e `positions=[0,2]` → `201`, mídias ordenadas, lacuna na 1 ok
    - `POST` com `files` sem `positions`, `positions` sem `files`, tamanhos diferentes → `400`
    - `POST` com `positions` duplicada, `-1` ou `3` → `400`
    - `POST` com 4 arquivos → `400`; arquivo > 5 MB → `413`; MIME inválido (ex.: `text/plain`) → `415`
    - `PATCH` só com `positions=[0]` + novo arquivo em produto que já tem mídia na 0 → `200`, linha antiga substituída, mesmo `position`, arquivo antigo removido do Storage, demais posições intactas
    - `PATCH` com `positions=[1]` + arquivo em posição vazia → `200`, nova mídia na 1
    - `PATCH` com `removePositions=[2]` → `200` remove mídia/arquivo; repetir → `200` no-op
    - `PATCH` com `positions=[1]` + arquivo e `removePositions=[1]` → `400`
    - `PATCH` com `removePositions` + alteração de campo e nova mídia em outra posição na mesma requisição → `200`
    - `PATCH` com `removePositions` duplicada → `400`
    - `PATCH` com `positions` fora de 0–2 → `400`
    - Produto continua com no máximo 3 mídias (posições 0,1,2)
  - Origin inválida em mutação → `403`

### Automatizados

- **Não criar testes automatizados** por regra do `AGENTS.md` (Rules). Cobertura fica nos testes manuais acima.

---

## 8. Ordem de implementação

1. Prisma: `@@unique([productId, position])` em `ProductMedia` → `npm run db:push` + `npm run db:generate` (`sku String?` já aplicado)
2. `npm install multer`
3. `src/lib/storage.js` (`storagePathFromPublicUrl`)
4. `src/middlewares/validate.js` (`validateQuery`, `validateParams`) + `src/middlewares/upload.js` (`requireMultipart`, `uploadImages`)
5. `src/utils/slug.js` + `src/utils/public-product.js`
6. `src/modules/products/product.schemas.js` (schemas + preprocess multipart + `parseMediaRequest`)
7. `src/modules/products/product-media.service.js` + `product.service.js` (CRUD, transações, compensação, Storage)
8. `src/modules/products/product.controller.js` + `product.routes.js`
9. `src/app.js` (montar `/admin/products`)
10. Testes manuais (com admin real no banco); não criar testes automatizados (regra do AGENTS.md)
11. Atualizar `AGENTS.md` (estrutura, rotas admin, multer, multipart-only) e este plano se algo mudar

---

## 9. Decisões confirmadas

1. Base `/admin/products` com `requireRole('ADMIN')`.
2. Mídia centralizada em `POST`/`PATCH`; **removidos** endpoints separados de mídia.
3. `POST`/`PATCH` aceitam **apenas `multipart/form-data`** (JSON e outros → `415`).
4. Posições `0–2` (base 0), máximo 3 mídias por produto e 3 arquivos por request; lacunas permitidas.
5. Pares `files[i]` ↔ `positions[i]` (JSON array) pela ordem; `positions` única e no range 0–2 por request.
6. Posição ocupada → substitui (apaga linha/arquivo antigo); vazia → adiciona; não citada → intacta.
7. `removePositions` (JSON array) no PATCH para remover mídia sem substituir; posição vazia é no-op; conflito com `positions` no mesmo request → `400`.
8. `@@unique([productId, position])` em `ProductMedia`.
9. `sku`: opcional/nullable, 1–100, `""`→`null`, não único, buscável.
10. `slug` opcional no create (auto) e estável em rename; `occasion` mínimo 1; decimais em string com 2 casas.
11. `DELETE` é hard delete (remove produto; `ProductMedia` em cascata; `404` se não existir); `active` continua ajustável via `PATCH`.
12. Mensagens de resposta em pt-BR; validação Zod via `src/config/zod.js`.

### Premissas em aberto
- Bucket do Supabase Storage é público para leitura (usa `getPublicUrl`). Se privado, será preciso mudar para signed URLs.
- Testes automatizados nesta etapa: opcional (manuais obrigatórios).
- Upload de 5 MB/arquivo e formatos `jpeg/png/webp` (herdados da conversa; ajustar se necessário).

---

## 10. Fora de escopo (por enquanto)

- Catálogo público (`GET /products`, `GET /products/:slug`) — próximo passo; `product.service`/`toPublicProduct` preparados para reuso.
- CRUD de cart/orders, webhook, job de pedidos.
- Limpeza dos arquivos das mídias no Storage ao deletar produto (hard delete remove o produto/mídias no banco).
- Mover mídia existente para outra posição sem reenviar o arquivo; ordenação arbitrária (só o que está em 0–2).
- Mais de 3 mídias por produto.
- Corpo JSON nos endpoints admin de escrita (multipart-only).
- Transformação/otimização de imagens, thumbnails, CDN, signed URLs para bucket privado.
- Gerenciamento de usuários admin/seed.
- Busca full-text, filtros de preço/tamanho, ordenação customizada, facets.
- Logs de auditoria de alterações admin.
