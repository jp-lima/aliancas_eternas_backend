# Bugs e observações — Auth

> Registro de defeitos encontrados nos testes do fluxo de auth (`docs/tests/auth-test-plan.md`).
> Observações que não são defeitos registrados ficam em seção separada.

## Observações (não são bugs registrados)

### OBS-01 — Mensagens de resposta devem ser em português do Brasil

- **Origem:** regra de projeto em `AGENTS.md` ("response messages from the endpoints must always be in Brazilian Portuguese"), adicionada após a implementação do fluxo de auth.
- **Situação atual:** resolvido — mensagens de resposta dos endpoints (erros de auth, middlewares, error handler global e validação Zod via locale `pt-BR`) foram traduzidas para português do Brasil.
- **Decisão de teste:** os testes devem validar apenas o status code das respostas de erro, sem fixar o texto da mensagem. A mensagem correta deve estar em português do Brasil.
- **Classificação:** observação registrada propositalmente aqui pelo responsável; não trata-se de bug formal deste ciclo de testes.

---

## Bugs registrados

### BUG-001 — Mutações do fluxo de auth não retornam `415` para `Content-Type` não-JSON

- **Classificação:** defeito de implementação (camada CSRF/JSON apenas).
- **Regra esperada:** `docs/auth-plan.md` §1 item 3 — mutações devem rejeitar `Content-Type` diferente de `application/json`; decisão AMB-03: responder `415`, inclusive em rotas sem body, sem executar a ação.
- **Resultado obtido:**
  - `POST /auth/register` com `application/x-www-form-urlencoded` → `400` (validação Zod), não `415`.
  - `POST /auth/login` com `application/x-www-form-urlencoded` → `400`, não `415`.
  - `POST /auth/refresh` com `text/plain` e cookie válido → `200` (rotaciona o token), não `415`.
  - `POST /auth/logout` com `text/plain` e cookie válido → `204` (revoga a sessão), não `415`.
- **Causa observada:** `express.json()` ignora corpos não-JSON; não há middleware que valide `Content-Type` das mutações no router de auth. Em `register`/`login` o body fica ausente e o Zod retorna `400`; em `refresh`/`logout` o controller nem usa o body e a operação é concluída.
- **Impacto:** a terceira camada da proteção CSRF descrita na spec (JSON apenas) não é aplicada; formulários HTML conseguem disparar `refresh`/`logout` com cookies do usuário (além de dependerem de SameSite/Origin).
- **Testes que falham antes da correção:** `AUTH-REGISTER-009`, `AUTH-LOGIN-007`, `AUTH-REFRESH-010`, `AUTH-LOGOUT-006`.
- **Status:** aberto (não corrigido neste ciclo — restrição de alterar apenas testes/planejamento; permanece conhecido após o ciclo de checkout).

### BUG-002 — `requireTrustedOrigin` desativado (regressão detectada nos testes de cart)

- **Classificação:** defeito de implementação crítico (camada CSRF/Origin), compartilhado por `/auth` e `/cart`.
- **Regra esperada:** `docs/auth-plan.md` §4/§6 — mutações com Origin inválida/ausente/Referer malformado devem retornar `403` sem efeitos; `GET`/`HEAD`/`OPTIONS` são isentos.
- **Resultado obtido:** `src/middlewares/origin.js` tem o `403` comentado e chama `next()` sempre (`console.log("Origem invalida, mas ambiente dev")`). Mutações inválidas prosseguem.
- **Testes que falham antes da correção:** `AUTH-MW-005`, `AUTH-MW-006`, `AUTH-ORIGIN-001`, `AUTH-ORIGIN-002`, `AUTH-ORIGIN-004`, `AUTH-ORIGIN-006`; também `CART-ORIGIN-002` (ver `docs/bugs/cart.md`, BUG-CART-001).
- **Status:** resolvido no ciclo de checkout — `requireTrustedOrigin` voltou a retornar `403 "Origem inválida"` quando Origin/Referer são inválidos ou ausentes.

---

| Bug ID | Descrição | Testes que devem falhar antes da correção | Evidência (resultado obtido × esperado) | Status |
| --- | --- | --- | --- | --- |
| **BUG-001** | Sem rejeição `415` para `Content-Type` não-JSON em mutações de auth | `AUTH-REGISTER-009`, `AUTH-LOGIN-007`, `AUTH-REFRESH-010`, `AUTH-LOGOUT-006` | register/login: `400` × `415`; refresh: `200` × `415`; logout: `204` × `415` | Aberto |
| **BUG-002** | `requireTrustedOrigin` desativado: mutações não retornam `403` | `AUTH-MW-005/006`, `AUTH-ORIGIN-001/002/004/006`, `CART-ORIGIN-002` | Origin inválida/ausente: `400/201/401/200/204` × `403` | Resolvido |
