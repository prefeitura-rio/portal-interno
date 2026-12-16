# CadMicro no portal-interno: plano de implementação

Módulo de consulta de cadastro de equipamentos (micromobilidade) para o agente de fiscalização da SEOP. É só leitura e **mobile first**: os agentes usam no celular, durante a vistoria. No app-rmi a feature se chama **mobilidade**; no superapp, **cadmicro**.

- Rotas do portal: `/cadmicro` (busca) e `/cadmicro/{cpf}` (detalhe).
- Papéis (Heimdall): `admin`, `superadmin`, `cadmicro:admin` e `cadmicro:editor`. Os dois `cadmicro:*` fazem a mesma coisa por enquanto.
- Protótipo do design (só referência visual): <https://cadmicro-prototipo.vercel.app/fiscalizacao>
- Repos: [app-rmi](https://github.com/prefeitura-rio/app-rmi) (API), [superapp](https://github.com/prefeitura-rio/superapp) (origem dos dados e dos uploads), este repo (UI e BFF).

## Status

| Fase | Estado |
| --- | --- |
| A. app-rmi | **Implementada** na branch `feat/cadmicro-fiscalizacao` (4 commits, a partir da `main`), testada e com lint limpo. Falta abrir o PR e fazer merge. |
| B. Infra e plataforma | Pendente (Heimdall, Cerbos, GCS, Infisical). |
| C. portal-interno | **Implementada** na branch `feat/cadmicro-fiscalizacao` (C1, C3, C4 e C5), com o client Orval gerado de um swagger **provisório** da branch do RMI. Falta: C2 definitivo (regenerar da `main` depois do merge do RMI), revisão com a Fase B pronta e teste ponta a ponta em staging. |

## 1. Decisões fechadas

| Tema | Decisão |
| --- | --- |
| Busca por pessoa | Só por **CPF completo e válido** (11 dígitos com dígitos verificadores). Sem busca parcial e sem debounce: dispara no botão "Pesquisar" ou Enter. Isso evita varrer a base por trechos de CPF (LGPD) e deixa a consulta um acesso exato por índice. O resultado é 0 ou 1 pessoa. |
| Busca por equipamento | Por **número de série completo** (4 a 40 caracteres: letras, números e hífen), normalizado no servidor (`ab-123` = `AB123`). |
| Alerta de série duplicada | Só para a SEOP. O superapp **não** bloqueia nem avisa o cidadão que cadastra um número já existente. É um indício a conferir (revenda sem baixa, erro de digitação ou possível furto), nunca uma prova. |
| Filtro de vínculo | **Removido** (decisão posterior ao plano): o resultado por CPF é 0 ou 1 pessoa e cada equipamento já mostra o vínculo (proprietário ou condutor). |
| Quem aparece | Dono de veículo não excluído, ou condutor com vínculo `accepted`. Convites `pending`, `rejected` e `revoked` e veículos excluídos ficam de fora (os excluídos só aparecem no histórico da busca por série). |
| Condutores no detalhe | Só os `accepted`. |
| Nota fiscal | **Não existe número da nota fiscal.** Só a imagem, quando houver. Sem imagem, a tela mostra "Sem nota fiscal". |
| Identificadores | Detalhe: "Nº de série" (`serial_number`) e "Nº de registro CadMicro" (`registration_number`, `RJ-E-000001`). Lista: "Marca Modelo · Nº de série". |
| Título do equipamento | Marca + modelo. O apelido (`display_name`) vai como subtítulo, quando existir e for diferente. |
| Histórico de excluídos | Mostra nome e CPF do dono anterior (sem telefone nem e-mail). |
| Autorização no RMI | O RMI consulta o Heimdall (`/api/v1/users/me`) num middleware. Falha fechada. |
| Imagens | O **BFF do portal assina** a leitura (V4, 15 min) com a service account do portal, no mesmo bucket do superapp. O RMI devolve só a URL estável do objeto. |
| Feature flag | `FEATURE_CADMICRO` (runtime, servidor). Ligada em staging, desligada em produção até a liberação. |
| Textos | Descrição: "Pesquise pelo CPF ou pelo número de série para localizar pessoas e os equipamentos vinculados a elas." Placeholders: "Pesquisar por CPF" e "Pesquisar por nº de série". Estado inicial: "Digite o CPF completo ou o número de série e pesquise para ver os resultados." |
| Fora de escopo agora | Comunicação de furto pelo cidadão (com nº do B.O.), miniaturas das fotos e integração com base policial. Ficam no backlog (seção 8). |

## 2. Ordem de execução

1. PR do app-rmi (A) e Fase B (infra) em paralelo; fundação do portal (C1) também em paralelo.
2. BFF e UI (C3 e C4) contra um **mock tipado** com o contrato da seção 3.1.
3. Merge do RMI na `main`, depois C2 (regenerar o Orval) e troca do mock pelo client gerado.
4. Rodar o backfill do nº de série em staging (seção 3.4).
5. Teste ponta a ponta em staging: um agente `cadmicro:editor`, um cidadão sem papel e dois cadastros com o mesmo número de série.
6. Ligar `FEATURE_CADMICRO` em produção.

---

## 3. Fase A: app-rmi (implementada)

Branch `feat/cadmicro-fiscalizacao`, com 4 commits: serial normalizado, papéis via Heimdall, rotas de consulta e documentação. Segue o `CLAUDE.md` do app-rmi (seção "Mobilidade: fiscalização").

### 3.1 Contrato

Grupo próprio `/v1/mobilidade/inspection`, atrás de `AuthMiddleware` e `RequireMobilidadeInspector`. Não reutiliza `/admin/mobilidade` (que usa `RequireAdmin`) nem `RequireOwnCPF`.

```
GET /v1/mobilidade/inspection/people/{cpf}
GET /v1/mobilidade/inspection/vehicles?serial_number=<4 a 40>
```

**`GET /people/{cpf}`** (`200`):

```json
{
  "person": { "cpf": "11122233344", "name": "Ana Paula", "phone": "(21) 98111-0001", "email": "" },
  "vehicles": [
    {
      "id": "…",
      "role": "owner",
      "display_name": "Minha moto",
      "vehicle_type": "ciclomotor",
      "brand_name": "Honda",
      "model_name": "Biz 125",
      "color": "Vermelho",
      "serial_number": "9C2JC30…",
      "registration_number": "RJ-E-000001",
      "has_invoice": true,
      "created_at": "2026-03-01T12:00:00Z",
      "serial_number_photo_url": "https://storage.googleapis.com/<bucket>/mobilidade/<cpf>/serial/<uuid>.png",
      "serial_number_photo_file_name": "numero-serie.png",
      "vehicle_photo_url": "…",
      "vehicle_photo_file_name": "…",
      "invoice_photo_url": null,
      "invoice_photo_file_name": null,
      "owner": null,
      "conductors": [{ "cpf": "…", "name": "…", "phone": "…", "email": "…" }],
      "serial_alert": { "level": "high", "active_records": 2 }
    }
  ]
}
```

- `owner` só vem preenchido quando a pessoa é **condutora** (nome, CPF, telefone, e-mail do proprietário). `conductors` só vem preenchido quando a pessoa é **dona**; nos outros casos é `[]`.
- `brand_name` e `model_name` já vêm resolvidos: o texto livre ("Outro") quando existe, senão o nome do catálogo.
- As URLs de arquivo são as URLs estáveis do objeto, sem assinatura. Quem assina é o portal.
- Erros: `400` CPF inválido (aceita CPF com máscara), `401`, `403` sem papel, `404` a pessoa não tem equipamento ativo, `503` Heimdall indisponível, `504` tempo esgotado (5 s).

**`GET /vehicles?serial_number=`** (`200`):

```json
{
  "serial_number_normalized": "AB123XYZ",
  "alert": { "level": "high", "active_records": 2, "distinct_owners": 2, "low_confidence": false },
  "records": [
    {
      "vehicle_id": "…", "display_name": "Bike", "vehicle_type": "bicicleta_eletrica",
      "brand_name": "Caloi", "model_name": "E-Vibe", "color": "Preto",
      "serial_number": "AB-123-XYZ", "registration_number": "RJ-E-000001",
      "created_at": "…", "first_registered": true,
      "owner": { "cpf": "…", "name": "…", "phone": "…", "email": "…" },
      "conductors_count": 1
    }
  ],
  "previous_records": [
    { "brand_name": "Caloi", "model_name": "E-Vibe",
      "owner": { "cpf": "…", "name": "…", "phone": "", "email": "" },
      "created_at": "…", "deleted_at": "…" }
  ],
  "truncated": false
}
```

- Um número sem cadastro responde `200` com `records` e `previous_records` vazios e `alert.level = "none"`. A tela deve dizer "Nenhum cadastro com este número de série". É informação útil para o agente.
- `first_registered` marca o cadastro ativo mais antigo, só quando há mais de um registro ativo.
- `400` para número inválido (menos de 4 ou mais de 40 caracteres, ou com espaço e símbolos).

**Níveis do alerta** (função `computeSerialAlert`):

| Nível | Quando | Leitura para o agente |
| --- | --- | --- |
| `high` | 2 ou mais registros **ativos**, de **donos diferentes**, e no máximo uma marca de catálogo (marca livre ou "Outro" conta como desconhecida) | "Este nº de série está cadastrado por mais de um proprietário. Pode ser furto, revenda sem baixa do cadastro anterior ou erro de digitação." |
| `medium` | 2 ou mais registros ativos, de donos diferentes, com 2 ou mais marcas de catálogo diferentes | "Mesmo número em marcas diferentes pode ser coincidência entre fabricantes. Confira marca e modelo no equipamento." |
| `info` | O mesmo dono cadastrou 2 vezes, ou há registro excluído de alguém que não é dono ativo | "Duplicidade do próprio dono" ou "histórico com outro proprietário". |
| `none` | Um só registro ativo e sem histórico de outro dono | Sem alerta. |

`low_confidence` é verdadeiro para número com um caractere repetido ("0000") ou com mais de 5 registros ativos. O portal deve avisar "número de série pouco confiável".

### 3.2 Autorização

`RequireMobilidadeInspector` (`internal/middleware/mobilidade_inspector.go`):

- Quem já é admin do RMI pelo JWT passa.
- Os demais precisam ter `admin`, `superadmin`, `cadmicro:admin` ou `cadmicro:editor` no Heimdall (`GET {HEIMDALL_BASE_URL}/api/v1/users/me` com o Bearer do agente). Isso também valida o token, que o `AuthMiddleware` só decodifica.
- **Falha fechada:** Heimdall com erro, timeout ou redirect responde `503`; sem papel, `403`; token recusado pelo Heimdall, `401`; `HEIMDALL_BASE_URL` vazio libera só os admins do JWT (e o log de subida avisa).
- Cache em memória por SHA-256 do token: 60 s para quem tem o papel (limitado ao `exp` do token), 10 s para negativa; erro nunca entra no cache; `singleflight` por token; teto de 10 mil entradas.

### 3.3 Desempenho

- Só leituras por igualdade em índices que já existem (`owner_cpf` parcial, `conductor_cpf`+`status`, `vehicle_id`+`status`, `_id`) e no novo `serial_number_normalized`. Um teste confere por `explain()` que não há `COLLSCAN`.
- Consultas independentes rodam em paralelo (`errgroup`); nomes de marca/modelo e contatos vêm em lote.
- Os contatos são lidos **direto do MongoDB** (`citizens` e `self_declared` pelo `cpf_1`, 2 consultas), não pelo DataManager: o circuit breaker dele conta "sem autodeclarado" (caso comum) como falha e deixaria os nomes em branco sob carga.
- Limites: 20 registros ativos e 20 excluídos por número de série (100 lidos, com `truncated`), 50 condutores por veículo, 5 s por requisição.
- Meta: p95 abaixo de 150 ms para ~500 mil equipamentos, acompanhada em `app_rmi_request_duration_seconds`.

### 3.4 Número de série

- O RMI valida o `serial_number` como o superapp (4 a 40 caracteres, letras, dígitos e hífen) na criação e no PATCH, e grava `serial_number_normalized` (maiúsculas, só A-Z e 0-9; O/0 e I/1 **não** são unificados, para não gerar alerta falso).
- Índice `idx_mobilidade_vehicles_serial_normalized` (`serial_number_normalized`, `created_at`), **não parcial** de propósito: os cadastros excluídos são o histórico.
- **Backfill obrigatório** dos veículos já cadastrados: `go run ./scripts/backfill_mobilidade_serial_normalized` (idempotente, em lotes). Até rodar, duplicatas de cadastros antigos não são detectadas.

### 3.5 Auditoria

Toda consulta grava um evento `READ` em `audit_logs`: `cpf` é o cidadão lido, `user_id` é o CPF do agente. Na busca por série há um evento por pessoa exibida (recurso `mobilidade_inspection_serial`, com o número normalizado); sem resultado, o evento fica no agente. Falha ao gravar o evento é logada e não bloqueia a consulta.

### 3.6 Entregues e testes

Middleware, normalização, serviço, handlers, auditoria, rotas no `main.go`, Swagger/OpenAPI v3, README, runbook, `CLAUDE.md` e `scripts/test_api.sh`. Testes com Mongo e Redis reais (sem mock; o Heimdall é um `httptest.Server`): matriz de autorização, cada nível de alerta, histórico, limites, `explain`, backfill, auditoria. `go test -race -p 1 ./...`, `golangci-lint` e `scripts/check_cpf_log_masking.sh` passam.

> Rodando `go test ./...` em paralelo contra um único Mongo/Redis local, 3 testes antigos (`TestReadCacheKey_MultipleKeys`, `TestSyncService_RedactDLQErrors_…` e `TestRedisPipeline_BatchSet`) falharam por interferência entre pacotes e passam isolados e com `-p 1`. Nenhum é desta feature.

---

## 4. Fase B: infra e plataforma

Responsáveis: quem administra Heimdall, Cerbos/gateway, Infisical e IAM do GCP.

1. **Heimdall:** criar os papéis `cadmicro:admin` e `cadmicro:editor`, os grupos correspondentes e cadastrar os agentes da SEOP (dá para fazer pela UI `/heimdall` deste portal).
   - **Associar ações aos papéis.** Um papel sem nenhuma ação faz o gateway negar até o `GET /users/me` (`403 denied by ext_authz: policy_denied`): o portal não obtém os papéis e o login cai em `/unauthorized`, mesmo com usuário, grupo e papel corretos. Todos os outros papéis têm ao menos `user:read` (conferido em staging). Dê pelo menos `user:read` a `cadmicro:admin` e `cadmicro:editor`, e depois as ações das rotas de fiscalização (item 2).
2. **Gateway (Cerbos/Heimdall):** registrar as ações e os mapeamentos para `GET /rmi/v1/mobilidade/inspection/people/{cpf}` e `GET /rmi/v1/mobilidade/inspection/vehicles`, em staging e depois em produção. Confirmar como o gateway trata rota sem ação registrada e garantir que as rotas novas **não** fiquem públicas.
3. **GCS:** staging usa o bucket `rj-superapp-staging-prefrio`; produção usa `rj-superapp-prefrio` (mesmo bucket do superapp, com service accounts diferentes). A service account do portal hoje só faz upload com `public-read`: **confirmar que ela tem `storage.objects.get`** nos objetos de `mobilidade/` (de preferência só nesse prefixo, com IAM Condition). Validar em staging assinando um objeto real.
4. **Infisical:**
   - Portal: `FEATURE_CADMICRO` (`true` em staging, `false` em produção). `GCS_*` e `RMI_BASE_API_URL` já existem.
   - RMI: `HEIMDALL_BASE_URL` (staging e produção). Sem ela só os admins do RMI usam a consulta.
   - Nunca versionar as chaves do GCS. O `.env` local está no `.gitignore`.
5. **Deploy do RMI e backfill:** depois do deploy, rodar o script de backfill do nº de série (seção 3.4) em staging e em produção.

---

## 5. Fase C: portal-interno (este repositório)

Antes de qualquer código Next.js, ler a doc remota do App Router (Route Handlers, `params` assíncrono, `use(params)`), conforme o `AGENTS.md`. Este repo está no Next 16.4 e as docs locais (`node_modules/next/dist/docs/`) existem depois do `npm install`; em CI/Jira sem `node_modules`, use o ponteiro remoto. No Next 16 o `middleware.ts` está depreciado em favor de `proxy.ts` (o repo ainda usa `middleware.ts`).

### C1. Fundação (RBAC, menu, flag)

Não depende do backend e dá para começar já.

1. `src/types/heimdall-roles.ts`
   - `CADMICRO_ROLES = ['admin', 'superadmin', 'cadmicro:admin', 'cadmicro:editor'] as const`.
   - Estender `HeimdallRole` e `isHeimdallRole`; criar `hasCadmicroAccess(roles)`; expor em `src/contexts/heimdall-user-context.tsx` e `src/hooks/use-heimdall-user.ts` se a UI precisar.
2. `src/lib/route-permissions.ts`
   - Páginas: `'/cadmicro'` e `'/cadmicro/*'` com `[...CADMICRO_ROLES]` (a rota exata antes do curinga).
   - Papéis novos em `'/'`, `'/account'` e `BACKOFFICE_ROLES`. Sem isso, quem só tem `cadmicro:*` cai em `/unauthorized`.
   - APIs: `'/api/cadmicro/pessoas/[cpf]'` e `'/api/cadmicro/equipamentos'` com `anyOf(CADMICRO_ROLES)`. Rota de API sem regra é negada.
3. `src/lib/menu-list.ts`
   - Grupo "CadMicro" com o item "Consulta de cadastro" (`/cadmicro`), ícone Lucide `Bike`.
   - Papéis novos no Dashboard (`allowedRoles`).
   - Esconder o item quando a flag `cadmicro` estiver desligada (como o Dashboard de Capacitações).
4. `src/lib/feature-flags.ts`
   - `isCadmicroEnabled()` lendo `process.env.FEATURE_CADMICRO === 'true'`; incluir `cadmicro` em `RuntimeFeatureFlags` e `getRuntimeFeatureFlags()`.
   - Estender `isPageDisabledByFeatureFlag` para `/cadmicro` e `/cadmicro/…`, comparando com `=== '/cadmicro'` ou `startsWith('/cadmicro/')` (não pegar `/cadmicroX`).
   - O `notFound()` no `layout.tsx` da rota é a segunda barreira (prefetch).
5. `src/lib/account-role-info.ts`: entradas em `ROLE_INFO` para os dois papéis.

### C2. Orval (depois do merge do RMI)

> **Estado:** o client já foi gerado em `src/http-rmi` (commits `a3f51d2` e `e4c99a9`) a partir do arquivo **provisório** `swagger_temp_app_rmi_feat_cadmicro.json`, e o `orval.config.ts` aponta para ele. **Antes do PR:** voltar o `input` do `orval.config.ts` para a URL da `main` do app-rmi, remover o arquivo temporário e, com o RMI mergeado, regenerar (commit isolado). O BFF e a UI usam as funções geradas e convertem o retorno em `src/types/cadmicro.ts`, não há interface local a trocar.

1. Regenerar `src/http-rmi` com o `orval.config.ts` atual (lê `swagger.json` da `main` do app-rmi).
2. O config usa `clean: true` e o client está defasado, então o diff pode trazer mudanças antigas. Se ficar grande, gerar numa pasta temporária e copiar só `mobilidade/` e os modelos relacionados. Fazer num commit isolado, sem editar arquivos gerados à mão.
3. Até o merge do RMI, o BFF e a UI usam interfaces locais em `src/types/cadmicro.ts` com o contrato da seção 3.1, trocadas pelos tipos do Orval depois.

### C3. BFF (`src/app/api/cadmicro/`)

Handler fino, chamando as funções Orval de `src/http-rmi/mobilidade`, repassando o status. Modelo: `src/app/api/empregabilidade/banco-curriculos`.

1. **`pessoas/[cpf]/route.ts` (GET)**
   - Responde 404 se a flag estiver desligada, antes de chamar o RMI.
   - Exige CPF com 11 dígitos válidos (senão `400`).
   - Chama `GET /people/{cpf}` e, para cada arquivo de cada veículo, **valida a URL antes de assinar**: host exato `storage.googleapis.com`; bucket igual a `GCS_BUCKET_NAME`; caminho `mobilidade/<11 dígitos>/<serial|vehicle|invoice>/<uuid>.<png|jpg|pdf>`; CPF do caminho igual ao `owner_cpf` do veículo (para o condutor, o do dono, que vem em `owner.cpf`).
   - Assina com `@google-cloud/storage` (V4, `read`, 15 min). Referências: `src/app/api/upload/signed-url/route.ts` e, no superapp, `src/lib/cadmicro/gcs.ts`.
   - Troca as URLs cruas por `{ signedUrl, fileName, isPdf }`. A URL sem assinatura não sai do servidor.
   - Sem credenciais GCS: a página carrega e os arquivos aparecem como indisponíveis.
   - A validação de URL fica em `src/lib/cadmicro-files.ts`, para testar sem rede.
2. **`equipamentos/route.ts` (GET `?serie=`)**
   - Mesma checagem de flag. Valida o número de série (4 a 40, letras, dígitos e hífen) e chama `GET /vehicles`.
   - Não assina arquivos: a lista não mostra imagens. As fotos ficam na tela do dono.
3. Em todas as respostas: `Cache-Control: no-store`. Os logs nunca levam CPF, número de série, URL assinada nem corpo; mensagens fixas (padrão de `route-logs.test.ts`).
4. Erros em português, no formato `{ error }`. `503` do RMI vira "Serviço de autorização indisponível. Tente de novo em instantes."

### C4. UI mobile first (`src/app/(private)/(app)/cadmicro/`)

Referência de estrutura: `gorio/banco-curriculos`. Projetar para 360 px de largura primeiro; as telas largas só ampliam.

1. **`layout.tsx`**: `ProtectedRoute requiredRoles={CADMICRO_ROLES}` e `notFound()` com a flag desligada.
2. **Busca (`page.tsx`)**
   - `ContentLayout`, breadcrumb "CadMicro › Consulta de cadastro de equipamento", título "CadMicro - consulta de cadastro" e a descrição da seção 1.
   - Abas (`Tabs`) "CPF" e "Nº de série".
   - Modo CPF: input com `formatCPF`, `inputMode="numeric"` e `autoComplete="off"`; validação de dígitos verificadores no cliente (`validateCPF`), com erro no próprio campo e sem chamar a API.
   - Modo série: `autoCapitalize="characters"`, `autoCorrect="off"` e `spellCheck={false}`; só letras, números e hífen.
   - Os dois campos com altura de 44 px ou mais, `enterKeyHint="search"` e botão "Pesquisar" na largura toda no celular. Sem debounce.
   - O estado vai na URL (`?modo=`, `?cpf=`, `?serie=`), para voltar do detalhe sem perder a busca.
3. **Resultado por CPF:** card da pessoa (nome, CPF, equipamentos como "Marca Modelo · série (proprietário|condutor)") com o botão "Ver mais". A partir de `md`, a mesma informação numa `DataTable` (Nome, CPF, Equipamentos, Ações). Estados: inicial, carregando (skeleton), vazio, erro e "N resultado(s)." (0 ou 1).
4. **Resultado por série:**
   - Banner de alerta no topo (componente shadcn `alert`, a adicionar), colorido por nível, com o texto da seção 3.1; aviso extra para `low_confidence`.
   - Um card por registro ativo: equipamento, nº de série, nº de registro, proprietário (nome, CPF e telefone como link `tel:`), "Cadastrado em" com o selo "Cadastro mais antigo", `conductors_count` e "Ver mais" para `/cadmicro/{cpf}#veiculo-{id}`.
   - "Histórico (registros excluídos)" recolhido, com nome e CPF do dono anterior e as datas.
   - Sem registros: "Nenhum cadastro com este número de série."
5. **Detalhe (`[cpf]/page.tsx`)**
   - Coluna única no celular. Breadcrumb "CadMicro › {nome}" e título com o nome.
   - Card "Dados pessoais": CPF (com botão de copiar), Telefone (`tel:`) e E-mail, com "Não informado" quando faltar.
   - "Equipamentos vinculados (n)", um card por equipamento com `id="veiculo-{id}"` (a âncora rola até ele e o destaca):
     - cabeçalho com marca + modelo, apelido como subtítulo, badge do vínculo e **badge do alerta de nº de série** (com link para a busca por série) quando o nível não for `none`;
     - **Identificação:** Tipo, Nº de série, Nº de registro CadMicro, Marca, Modelo, Cor predominante;
     - **Arquivos enviados:** Número de série, Nota fiscal (ou "Sem nota fiscal") e Foto do equipamento, em miniaturas quadradas;
     - **Condutores** (se for dono; "Nenhum condutor cadastrado." quando vazio) ou **Proprietário** (se for condutor): nome, CPF, telefone, e-mail.
   - Erros: `400` "CPF inválido.", `404` "Pessoa não encontrada ou sem equipamento.", demais com mensagem genérica e botão de voltar.
6. **Imagens e PDF** (`components/arquivo-preview.tsx`) — **revisado depois do plano original:** no celular os arquivos empilham em linhas (miniatura de 64 px); a imagem abre no `react-photo-view` e o PDF num dialog com `react-pdf`, via proxy `POST /api/cadmicro/arquivos` (detalhes em `docs/agents/04-domains.md`). O texto abaixo é o desenho original (dialog próprio com `<img>` e link "Abrir" para o PDF), mantido como histórico:
   - `<img loading="lazy" referrerPolicy="no-referrer">` com `alt` descritivo (o repo não usa `next/image` com host remoto). Tocar abre um `Dialog` em tela cheia, com zoom nativo.
   - `onError` refaz a consulta do detalhe para renovar as URLs assinadas; a query tem `staleTime` de ~10 min (abaixo dos 15 min da assinatura).
   - PDF: ícone com o nome do arquivo e link "Abrir" em nova aba (`rel="noopener noreferrer"`). A CSP não tem `frame-src` para o GCS, então não dá para embutir.
   - A CSP já libera `https://storage.googleapis.com` em `img-src`. Não precisa mudar `src/lib/csp.ts`.
7. **Hook `src/hooks/use-cadmicro.ts`**
   - Chaves de query (`all`, `pessoa(cpf)`, `serie(serial)`), `enabled` só com CPF válido ou série válida e busca confirmada, retry só para erro de rede ou 5xx (uma vez), como em `use-banco-curriculos.ts`.
   - **Cache (revisado):** `queryOptions` por consulta (`pessoaQueryOptions`, `serieQueryOptions`) com `skipToken` em vez de `enabled`; pessoa 10 min, série 2 min (`gcTime` igual ao `staleTime`); 404 "sem equipamento" como dado em cache; "Pesquisar" repetido usa o cache (`fetchQuery`); imagem com erro só renova as URLs com os dados a partir de 12 min. Detalhe e proibições (sem cache de servidor, sem persistência, sem pré-busca) em `docs/agents/04-domains.md`.
   - "Ver mais" abre o detalhe a partir do cache da mesma query `pessoa(cpf)`, sem nova chamada.
8. Seguir `docs/agents/05-code-style.md`: shadcn, Tailwind com tokens do `globals.css`, ícones Lucide, sem CSS inline. Validar a 360 px e no Lighthouse em modo mobile (alvos de toque, contraste e CLS). O menu lateral já vira um `Sheet` abaixo de `lg`.

### C5. Testes e documentação

> **Estado:** feito. Testes novos (todos no script `test`): `cadmicro-flag-middleware`, `cadmicro-files`, `cadmicro-params`, `cadmicro-types`, `cadmicro-format`, `cadmicro-client-boundary` e, em `src/app/api/cadmicro/__tests__/`, `route-pessoas`, `route-equipamentos` e `route-logs`; além dos ajustes em `api-route-permissions`, `menu-group-label`, `account-role-info` e `feature-flags`. Rodar com Node ≥ 22.15 (o 23.7 quebra o carregamento de `next/navigation` em 8 testes antigos). Desvios do plano original, por decisão: as regras de API só entram junto com os handlers (o teste estrutural de rotas exige que a regra aponte para um `route.ts` existente); a tabela do resultado usa as primitivas de `ui/table` (a `DataTable` sempre mostra paginação); o alerta usa os tokens novos `--warning` e `--info` do `globals.css`.

Os testes rodam com `node --experimental-strip-types --test`, e o script `test` do `package.json` lista cada arquivo. **Todo teste novo precisa entrar nessa lista.**

- `src/lib/__tests__/api-route-permissions.test.ts`: as rotas novas (papel certo passa; papel de outro módulo e sem papel nega). A regra `[cpf]` precisa ser `kind: 'roles'`. Incluir `cadmicro` em "cada módulo nega quem só tem papel de outro módulo".
- `src/lib/__tests__/menu-group-label.test.ts`: ícone `Bike` no stub do `lucide-react`; o novo grupo e a flag.
- `src/lib/__tests__/account-role-info.test.ts`: os novos papéis em `KNOWN_ROLES`.
- `src/lib/__tests__/feature-flags.test.ts` e o teste de middleware das flags: `isCadmicroEnabled` e 404 em `/cadmicro` e `/cadmicro/{cpf}` com a flag desligada, sem afetar `/cadmicroX`.
- Novo teste da validação de URL GCS (`src/lib/cadmicro-files.ts`): aceita o formato esperado; rejeita outro host, outro bucket, caminho fora de `mobilidade/`, CPF diferente do dono, extensão inválida e `..`.
- Novo teste de higiene de log dos handlers do BFF (modelo: `src/app/api/empregabilidade/candidaturas/__tests__/route-logs.test.ts`).
- Novo teste dos parâmetros: CPF com dígitos verificadores, nº de série (4 a 40, caracteres permitidos) e `modo` válido.
- Docs: `HEIMDALL_RBAC.md` (papéis, matriz, parágrafo do módulo, trecho de `ROUTE_PERMISSIONS`, checklist e data), `docs/agents/04-domains.md` (domínio e flag `FEATURE_CADMICRO`) e `docs/agents/02-auth.md`.

Antes de abrir o PR: `npm run format && npm run lint && npm run typecheck && npm test`. Na descrição, listar os papéis Heimdall afetados e as dependências de outros repos (PR do app-rmi, mapeamentos do gateway, leitura no GCS, backfill).

---

## 6. Critérios de aceite

- Sem `admin`, `superadmin` ou `cadmicro:*`, o usuário não vê o menu e recebe `/unauthorized` nas páginas e `403` nas APIs. Um cidadão dono de veículo, mas sem papel, também recebe `403` no RMI.
- Com a flag desligada, `/cadmicro`, `/cadmicro/{cpf}` e `/api/cadmicro/*` respondem `404` para todos os papéis, e o item some do menu.
- A busca só dispara com CPF completo e válido (ou número de série válido), por botão ou Enter. Não há consulta por trecho.
- O resultado por CPF mostra o vínculo (proprietário ou condutor) de cada equipamento.
- Dois cadastros com o mesmo número de série (mesmo escrito diferente, como `ab-123` e `AB123`) mostram o alerta correto na busca por série e o badge no detalhe do CPF. O cidadão não vê alerta nenhum no superapp.
- O detalhe mostra dados pessoais, equipamentos, arquivos (imagem ou PDF), condutores `accepted` ou proprietário e "Sem nota fiscal" quando não houver.
- Tudo funciona a 360 px de largura, com alvos de toque de 44 px ou mais.
- A URL crua do GCS nunca chega ao navegador, e uma URL fora do padrão (bucket, prefixo ou CPF) nunca é assinada.
- Nenhum log do portal ou do RMI contém CPF, número de série, URL assinada ou corpo de resposta. Cada leitura fica na auditoria do RMI.
- `npm run format`, `lint`, `typecheck` e `test` passam.

## 7. Riscos e pontos de atenção

| Risco | Mitigação |
| --- | --- |
| A service account do portal não tem leitura no bucket: as imagens falham com 403. | Confirmar o IAM na Fase B e testar em staging com um objeto real. |
| O gateway não tem ação para as rotas novas e as bloqueia, ou deixa passar sem checar o papel. | Registrar os mapeamentos; o middleware do RMI cobre o segundo caso. |
| O Heimdall fora do ar impede as consultas. | Falha fechada de propósito (`503`) e mensagem clara na UI; erro não entra no cache e a recuperação é automática. |
| Esquecer o backfill: duplicatas de cadastros antigos não aparecem. | Passo explícito na Fase B e na ordem de execução. |
| Erro de digitação do cidadão gera alerta falso, ou esconde uma duplicata verdadeira. | O texto do alerta diz que é um indício a conferir, não prova de furto. |
| Fotos de até 7 MB no 4G do celular. | `loading="lazy"` e só uma pessoa por tela. Se ficar lento em campo, gerar miniaturas no upload (backlog). |
| URL assinada expira com a página aberta. | `onError` renova; `staleTime` menor que o TTL. |
| Dados pessoais de terceiros expostos a mais gente que o necessário. | Papéis restritos, CPF completo obrigatório, auditoria de leitura no RMI, `no-store` e logs sem CPF. |
| O diff do Orval vem grande por causa de `clean: true`. | Commit isolado ou geração numa pasta temporária. |

## 8. Fora de escopo e backlog

- Qualquer escrita (editar, excluir ou aprovar cadastro) pelo portal.
- Número da nota fiscal (o dado não existe).
- Busca por nome ou por trecho de CPF.
- Diferenciar `cadmicro:admin` de `cadmicro:editor`.
- **Backlog:** o cidadão comunicar furto/roubo no superapp (com o nº do B.O.), mostrado como sinal forte na busca por série; miniaturas das fotos; integração com a base de ocorrências policiais.
