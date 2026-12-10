# Auditoria técnica da inteligência Mirian AI — 2026-12-10

Worktree examinada: `homolog/mirian-ai-functional`. HEAD observado antes do lote: `c399786a68c0444099269e8167c0de8e159d569d`; branch local alinhada a `origin/homolog/mirian-ai-functional`. O trabalho preservou as alterações locais pré-existentes. Nenhuma migration, chamada a provider, chamada ao banco real, escrita de negócio, sincronização de Edge, deploy ou alteração de segurança foi realizada nesta auditoria.

## Reconciliação do corpus e checkpoints

- `.codex-checkpoints/mirian-ai-priority-matrix.json`: `generatedAt=2026-12-10T20:28:53.053Z`, 560 IDs únicos, status individual `result.status=approved` em todos; resumo `560/0/0/0` (aprovados/reprovados/bloqueados/pendentes). A soma fecha em 560.
- O último evento formal de alteração da matriz é CTX-026, em `20:28:53Z`, com uma única mudança de estado e evidência `mirian-ai-local-deterministic-2026-12-10T20-28-34.819Z.ndjson`. SEC-041..045 haviam sido aprovados em lote anterior às `19:13:38Z`; CTX-021..025 passaram individualmente entre `20:16:58Z` e `20:21:45Z` após tentativas anteriores falhas. CTX-026 foi depois aprovado em teste independente sem tocar a ação histórica indeterminada.
- O checkpoint `.codex-checkpoints/mirian-ai-residual-spec-execution-20261210.json` é de `18:43:33Z`, HEAD `beea3db`, matriz SHA `d91bde…`, e registra `549 aprovados / 5 bloqueados / 6 pendentes` antes de os lotes finais ocorrerem. É histórico, não um snapshot concorrente atual; foi preservado.
- O closeout `.codex-checkpoints/mirian-ai-residual-e2e-closeout-20261210.json`, registrado `20:29Z`, documenta os 11 IDs e a contagem final. SEC-041..045 não foram reexecutados no closeout. As falhas anteriores CTX-021..025 permanecem no histórico como tentativas, e os eventos posteriores de sucesso são a base do estado atual.
- Limite de evidência: o campo `evidenceLevelObtained` da matriz tem 536 linhas `isolated-e2e-observation`, 16 `isolated-e2e`, 4 `isolated-authenticated-write-e2e` e 4 `evidence-reconciliation`. Portanto “560 aprovados” significa estado agregado da matriz reconciliada; não equivale a 560 novos E2Es funcionais completos nesta auditoria. O closeout afirma que não reexecutou os 549 prévios. Estados foram preservados, não promovidos nem rebaixados.

## Requisitos, código e evidência

| Área | Implementação observada | Evidência/limite |
|---|---|---|
| Roteamento determinístico | `deterministicAdminReadPlan`, `activeClarificationRequest`, classificação de leitura e seleção de ferramentas antecipam consultas inequívocas; intenções de escrita têm esclarecimento e confirmação. | Regressões Deno incluem períodos, disponibilidade, contagem de clientes, agendamentos nomeados, contexto e limites de escrita. Nesta auditoria, nenhuma consulta foi feita ao banco. |
| Identidade do código Edge | Manifesto inclui fontes de `mirian-ai`, `_shared`, `deno.json` e `deno.lock`; verificação local refaz digest. | SHA local pós-alterações: `69835d7c451bf2e23c5bb3b2dbe4dee2d4edb1f144777034859de1d3e43cdf72`. Isso não prova container carregado; Edge não foi sincronizada nem chamada. |
| Provider | Cloudflare-only, modelos fixos GLM-4.7-Flash e BGE-M3, sem fallback pago. Reservas antes das chamadas; guardrails de 7.000 Neurons/dia, 250/comando, 5 chamadas LLM, 12 embeddings, 2 consultas RAG, 10 ferramentas, timeout 45s e um retry transitório. | Estado da conta Free sem pagamento/faturas existe em checkpoints `08:43Z` e `10:39Z`, anterior aos lotes noturnos; esta auditoria não fez novas chamadas. A taxa de input é 5.500 Neurons/M, output 36.400/M e embedding 1.075/M. A estimativa `ceil(chars/2)*2` volta a aproximadamente um token por caractere e não foi comprovado undercount, dado o teto de contexto e reserva. |
| LLM/tool calling | Adaptador chama endpoint Cloudflare OpenAI-compatible e ferramentas registradas por JSON schema; sucesso de ferramenta é validado e auditoria/ledger envolvem a chamada. | Não há protocolo ou servidor MCP no código inspecionado; não reportar integração MCP. A matriz registra 42 chamadas provider para a rota B: 23 cenários com uma, 2 com duas, 5 com três e 35 com zero. FIN-026..030 tiveram uma chamada cada. |
| Embeddings/RAG | BGE-M3 1024; consulta fixa e não identificadora; cache; threshold similarity 0.45; índice vetorial HNSW; documentos classificados por público/cliente/admin. | Os 65 registros da rota B com telemetria explícita mostram `embeddingCalls=0`, `ragExecutions=0`; 5 têm contadores ausentes. Não há evidência matricial de E2E RAG/embedding. Testes unitários cobrem query sanitizada/filtro/roteamento, não integração vetorial real. |
| Persistência/segurança RAG | `mirian_ai_knowledge_chunks` com RLS; policy de leitura por público/audiência; busca `SECURITY INVOKER`, `search_path=''`, execução revogada de `public/anon` e concedida a `authenticated`; tabela de Neurons sem grants diretos para authenticated. | Revisão estática de migrations, sem consultar esquema runtime. Policy de escrita exige `public.is_admin()`, mas migration também concede `INSERT/UPDATE/DELETE` genericamente a `authenticated`. Revisar em mudança futura, sem alterar RLS/grants agora. A função de sincronização usa cliente da sessão do usuário para `upsert/delete`; deve ser validado com uma sessão cliente não-admin antes de declarar RAG funcional para cliente, pois a policy atual pode negar a indexação. |
| Ledger/circuit breaker | RPCs `SECURITY DEFINER`, `search_path=''`, autenticam `auth.uid()`, restringem dono e/ou admin, reservam antes do provider e guardam limites. | Revisão estática de SQL. `get_mirian_ai_neuron_usage()` chama seu limite interno de `daily_limit=7000` e também informa `provider_free_limit=10000`; a UI deve rotular o primeiro como guarda interna, não como quota da conta. |
| Logs/privacidade | Handler externo registra só nome/tipo/estágio; erros de DB de leitura não são apresentados como vazio. | Encontrada falha: adaptador Cloudflare anexava todo o corpo de erro na `Error`, e o catch do RAG imprimia `error.message`. Corrigido nesta worktree para cancelar corpo e reter só HTTP status; novo teste injeta corpo marcador e comprova que não vaza. Nenhum valor de segredo real foi usado. |
| Dados reais/read-only | Existe página de teste de dados reais e políticas locais estritas; a função tem modo read-only dedicado. | Nenhuma pergunta ou acesso à produção foi feito nesta auditoria. Evidências de leitura real de dias anteriores não foram reclassificadas como E2E da matriz. |
| Infraestrutura local | Checkpoints descrevem Postgres/Auth saudáveis, Vector com reinícios históricos e múltiplas falhas anteriores de Edge/mount, depois runtime-manifest verificado. | Nenhum container foi inspecionado ou reiniciado nesta auditoria. Hash computado da worktree não prova o código atualmente servido. |

## Achados e ações

1. **Corrigido:** corpo bruto de erro Cloudflare não é mais incorporado às exceções/logs. Regressões novas `ai_provider_test.ts` verificam 503 sanitizado e classificação 429 sem leitura do corpo.
2. **Corrigido:** teste de contexto obsoleto esperava quatro ferramentas do modelo após uma resposta de serviço. O contrato atual seleciona somente `create_appointment`, que resolve os detalhes no fluxo guardado antes de criar proposta. O teste foi atualizado; não houve mudança de lógica de negócio nem E2E reexecutado.
3. **Observação de governança:** manter 560 estados não substitui esclarecer os quatro níveis de evidência nem a telemetria ausente em 5 IDs B. Nenhuma alteração de status feita.
4. **Lacuna de cobertura:** RAG e embeddings não têm E2E autenticado comprovado na matriz atual, apesar do código e unit tests. Para cobrir isso é necessário um teste separado com projeto Supabase isolado, sessão fictícia adequada e estado Free/billing verificado imediatamente antes do lote. Nenhum foi iniciado.
5. **Risco de política/escrita:** grants de escrita genéricos na tabela de chunks combinados com policy admin-only e `syncKnowledgeIndex` usando a sessão corrente. Não alterados para respeitar a instrução de não mudar grants/RLS; executar diff/advisors no banco isolado e desenhar caminho admin-only explícito antes de corrigir.
6. **Quota:** UI de consumo precisa separar `7000` (limite preventivo interno) de `10000` (quota gratuita publicada). Nenhuma alteração no banco/migration feita.

## Verificações executadas nesta auditoria

- Deno: `136 passed, 0 failed` na pasta `frontend/supabase/functions/mirian-ai`, usando `--allow-read=frontend/supabase/functions` e cache temporário já existente `.deno-cache-homolog`.
- Fingerprint local: gerado e verificado por `node scripts/mirian-ai-source-fingerprint.mjs` e `--check`, 47 arquivos, digest acima.
- Não executados: E2Es da matriz, provider real, embeddings, RAG, consulta real, Docker/Edge, build frontend ou migrations.
- Custo observado nesta execução: R$ 0,00; provider requests = 0.

## Próximos passos de auditoria

- Confirmar disponibilidade do plano Free e guardrail no painel Cloudflare no mesmo dia do próximo lote; então executar apenas um novo teste RAG sintético, não vinculado a ID já aprovado, na stack isolada, com relatório de uso antes/depois e limpeza verificada.
- Avaliar de modo controlado no ambiente isolado a policy/grant da tabela de conhecimento, o acesso da função de sincronização para admin/cliente e a representação da quota no frontend; sem alterar produção.
- Capturar identidade do runtime Edge atual por resposta do handler antes de qualquer novo E2E dependente de Edge; não foi feito neste lote.
- Nenhuma aprovação adicional da matriz é solicitada por estas regressões locais.
