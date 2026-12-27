# Bugs — Carrinho (e regressões compartilhadas)

> Registro de defeitos encontrados nos testes do carrinho (`docs/tests/cart-test-plan.md`).
> Observações que não são defeitos ficam em seção separada.

## Observações (não são bugs registrados)

### OBS-CART-01 — Mensagens de resposta em pt-BR

- **Decisão (P-01):** os testes validam apenas o status code das respostas de erro.
- As mensagens continuam obrigatórias em português do Brasil por regra do `AGENTS.md`, mas não são fixadas nos testes.
- **Classificação:** observação, não bug.

---

## Bugs registrados

### BUG-CART-001 — `requireTrustedOrigin` está desativado e não retorna `403`

- **Classificação:** defeito de implementação crítico (camada CSRF/Origin), compartilhado por `/auth` e `/cart`.
- **Regra esperada:** `docs/cart-plan.md` §Endpoints ("Todas em `/cart`, com `router.use(requireTrustedOrigin, requireAuth)`"; erros `403 "Origem inválida"`) e §Casos de borda; `docs/auth-plan.md` §4 — mutações (métodos não seguros) com `Origin` inválida, sem `Origin`/`Referer` ou com `Referer` malformado devem retornar `403` sem executar a ação; `GET`/`HEAD`/`OPTIONS` são isentos.
- **Resultado obtido:** `src/middlewares/origin.js` (linhas 36–41) tem o `res.status(403)...` comentado e cai em `console.log("Origem invalida, mas ambiente dev")` seguido de `next()` em todos os casos.
  - Em `CART-ORIGIN-002`, `POST /cart/items` com `Origin: https://evil.example` e sem Origin retornou `200` e alterou o carrinho (esperado `403` sem efeito).
  - O mesmo bypass derruba os testes existentes de auth: `AUTH-MW-005`, `AUTH-MW-006`, `AUTH-ORIGIN-001`, `AUTH-ORIGIN-002`, `AUTH-ORIGIN-004`, `AUTH-ORIGIN-006`.
- **Impacto:** a proteção CSRF da aplicação (Origin/Referer em mutações de cookie-auth) está completamente desligada em todos os ambientes, inclusive produção; qualquer origem pode disparar mutações com os cookies do usuário.
- **Causa observada:** alteração no middleware em commit de catálogo/produtos (`8f31645`), aparentemente para facilitar desenvolvimento local, sem restringir a `NODE_ENV` de teste/dev.
- **Testes que falham antes da correção:** `CART-ORIGIN-002`; regressão em `AUTH-MW-005`, `AUTH-MW-006`, `AUTH-ORIGIN-001`, `AUTH-ORIGIN-002`, `AUTH-ORIGIN-004`, `AUTH-ORIGIN-006`.
- **Status:** resolvido no ciclo de checkout — `src/middlewares/origin.js` voltou a responder `403 "Origem inválida"`.

---

| Bug ID | Descrição | Testes que devem falhar antes da correção | Evidência (resultado obtido × esperado) | Status |
| --- | --- | --- | --- | --- |
| **BUG-CART-001** | `requireTrustedOrigin` não bloqueia mutações com Origin inválida/ausente | `CART-ORIGIN-002`; regressão em `AUTH-MW-005/006`, `AUTH-ORIGIN-001/002/004/006` | `CART-ORIGIN-002`: `200` × `403`; auth: `400/201/401/200` × `403` | Resolvido |
