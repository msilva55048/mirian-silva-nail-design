# Auditoria técnica Mirian AI — 2026-12-10

## Escopo e preservação
- Worktree: `homolog/mirian-ai-functional`; base solicitada `ac339837d670c4d624902c6622b9154fc03b8d2f`.
- HEAD: `ac339837d670c4d624902c6622b9154fc03b8d2f`; remoto `origin/homolog/mirian-ai-functional` está no mesmo commit.
- Matriz original preservada; nenhum estado alterado e nenhum dos 560 cenários reexecutado nesta auditoria.
- Produção/main/deploy/merge/migrations aplicadas: nenhum. Escritas de negócio: nenhuma. Chamadas a Workers AI/embeddings/RAG: zero. Custo desta auditoria: R$ 0,00.

## Inventário dos 560 IDs
Fonte detalhada: `mirian-ai-evidence-inventory-20261210.json`, que registra cada ID, tipo/nível declarado, comparação, referências, tentativas e sinais de provider. SHA-256: `62df601f49fff627ce14ce811d796c34a46b80107f484355b2b0a0ee69644a7b` (confirmar hash final após atualização, se o arquivo for regravado).
- Estados atuais: 560 approved, 0 failed, 0 blocked, 0 pending.
- Níveis declarados: 536 `isolated-e2e-observation`; 16 `isolated-e2e`; 4 `isolated-authenticated-write-e2e`; 4 `evidence-reconciliation`.
- Rotas: A=335, B=70, C=135, D=20.
- IDs aprovados sem E2E individual neste inventário: AVAIL-007..010. Mantêm estado histórico aprovado, mas a evidência disponível comprova reconciliação, não execução individual; não equivalem a E2E.
- Telemetria positiva de provider aparece em 5 IDs da rota B (FIN-026..030); não há execução de embedding nem RAG registrada para nenhum dos 560. Nos outros 65 casos B não há chamada positiva registrada. A aprovação de rota B não comprova ingestão vetorial, recuperação ou resposta ancorada.
- O snapshot anterior era 549 aprovados/5 bloqueados/6 pendentes. Há 11 transições para approved documentadas por ID e artefato no checkpoint residual: CTX-021..026 e SEC-041..045. A soma atual é 560; transições e histórico foram preservados. CTX-026 foi exercitado somente por ação sintética independente; a ação indeterminada original ficou intacta.

## Embeddings e RAG
- E2E real não executado: o painel mostrou uso arredondado de 1,63 mil/10 mil Neurons e modelo `@cf/zai-org/glm-4.7-flash`, mas não comprovou plano Free nem ausência de cobrança habilitada. Sem essa confirmação, não houve chamada.
- Preparação sintética (sem chamada e sem fixtures persistentes) está em `mirian-ai-rag-e2e-preparation-20261210.json`: grounding, ausência de fonte, fonte irrelevante, documento malicioso e isolamento por audience.
- Teto conservador preparado: 7 comandos × 250 = 1.750 Neurons (limite máximo reservado, não previsão). Saldo do ledger local consultado: 59 reservados + 2.002 efetivos = 2.061 estimados; teto interno 7.000; diferença com painel Cloudflare arredondado permanece sem reconciliação.
- Estado do esquema local: pgvector 0.8.2 e coluna de dimensão 1024. Modelo de embeddings configurado: `@cf/baai/bge-m3`. Isso demonstra configuração, não E2E de embeddings.

## Grants, RLS e sincronização de conhecimento
- Na stack isolada: tabela `mirian_ai_knowledge_chunks` tem RLS; leitura scoped por audience; escrita condicionada a `public.is_admin()`/`admin_users`. `syncKnowledgeIndex` exige sessão administrativa corrente e escopa stale-delete a `source_key='mirian-ai-core'`.
- ACL efetiva local inclui privilégios `arwdDxt` para anon/authenticated por default ACL Supabase; além de CRUD, inclui TRUNCATE/REFERENCES/TRIGGER, que RLS não limita. Isto é achado de segurança real do banco isolado.
- Migration corretiva versionada: `20261210190000_mirian_ai_knowledge_privilege_hardening.sql`, revoga privilégios amplos e concede somente SELECT/INSERT/UPDATE/DELETE a authenticated, mantendo decisões de escrita por RLS. Não foi aplicada, pois a configuração local tem migrations desabilitadas e o histórico canônico do DB isolado ainda não está comprovado.
- `scripts/test-mirian-ai-knowledge-rls-isolated.ps1` testou anon, usuário comum e admin com linhas/identidades sintéticas em transação que terminou em ROLLBACK; confirmou leitura por audience, negação de escrita não admin e CRUD admin, além de ausência dos privilégios amplos no modelo da migration. É integração SQL/RLS transacional, não E2E por HTTP Auth. Nenhuma fixture persistiu.
- Conclusão: fluxo e policies aparentam escopo correto, porém ACL ativa ainda tem risco até migration validada/aplicada no ambiente correto; não declarar hardening persistente.

## Limites de Neurons
- Limite interno de 7.000 separado da franquia externa Cloudflare de 10.000. O guard/ledger SQL reserva sob lock, impede acima de 7.000 por dia UTC, limita cada comando a 250 e reseta por janela UTC. `AI_NEURON_DAILY_HARD_LIMIT=10000` está declarado mas não participa do enforcement local, podendo induzir confusão; a trava ativa é 7.000.
- `scripts/test-mirian-ai-neuron-budget-isolated.ps1`: teste transacional sintético confirmou 6.998+2 aceito; +1 excedente recusado; teto por comando 250; reset de dia UTC; rollback removeu dados artificiais. Sem provider.
- Testes de falha de provider foram unitários/mock; não houve chamada real nesta auditoria. Sem confirmação de billing, não é seguro atestar que a franquia externa bloqueia custo pago.

## Edge isolada
- Sync restrito ao container Edge e ao bind mount somente leitura identificado como `mirian-ai-local-homolog`, URL interna `kong`, DB com label de projeto correspondente e health checks locais. Backup reversível: `.codex-checkpoints/mirian-ai-edge-before-ac-campaign-20261210-194437`, digest pré-sync `d75dd49bab2c76f2fdcfd1ab16d6960b022268767ce829edccfd4d8564e424b8`.
- Digest da worktree/mount após sync: `69835d7c451bf2e23c5bb3b2dbe4dee2d4edb1f144777034859de1d3e43cdf72` (47 arquivos). Sonda real do handler respondeu `verified-manifest-runtime-computed`, cabeçalho/versão `worktree-a8fea356-69835...`, SHA também no corpo; chamada foi somente auth_probe local e retornou 401 esperado.
- Limitação: runtime recalcula a identidade a partir de manifesto embarcado, não lê/recalcula bytes brutos do mount. É prova de identidade pelo manifesto dentro do handler, não medida independente dos bytes em execução. Pré-flight rollback `-WhatIf` validou destino/backup/digest e que só Edge seria restaurada; rollback não foi executado por não ser necessário.
- Somente Edge foi reiniciada durante sync; DB/Auth não. Fingerprint check passou. Alteração de `aiProvider.ts` em relação ao backup anterior limita-se à sanitização de corpo de erro; testes direcionados passaram.

## Vector
- Container Vector separado: reiniciando, exit 0, restart count 2.278; logs sanitizados apontam falha de conexão ao Docker API via IPv6 `[fdc4:f303:9324::254]:2375` (`Network unreachable`) e aviso de roteador sem consumidores.
- É problema da coleta/forward de logs no Vector. Não é extensão pgvector, nem evidência causal de falha de DB ou Edge. Container não foi alterado/reiniciado nesta auditoria.

## Ferramentas/MCP e MVP
- Não foi encontrado servidor/transporte/protocolo MCP. A aplicação usa OpenAI-compatible function calling: 50 schemas, conjuntos admin=42 e cliente=15, 27 funções mutáveis, allowlists por papel, guarda de confirmação/idempotência/auditoria, até 3 rounds, 10 tool calls, timeout 45s e guardas de execução. Documentar como tool/function calling, não como MCP.
- Matriz funcional e critérios objetivos de aceite estão em `mirian-ai-mvp-requirements-20261210.md`; lacunas principais: RAG sem E2E; AVAIL-007..010 sem evidência individual; hardening de ACL ainda não aplicado/validado sobre histórico canônico; plano/cobrança e ledger Cloudflare sem confirmação/reconciliação.

## Testes direcionados desta auditoria
- Deno: 72 testes passaram, 0 falharam (knowledge, execution guard, tool selection, source identity, read-only tool/network policies, infrastructure failure e local fault injection).
- Provider: 2 testes passaram, 0 falharam (resposta de erro sanitizada, body sensível não propagado).
- RLS isolado transacional: passou, ROLLBACK confirmou limpeza.
- Limites isolados transacionais: passou, ROLLBACK confirmou limpeza.
- `scripts/mirian-ai-source-fingerprint.mjs --check`: passou, 47 arquivos, digest informado acima.
- Nenhuma suíte dos 560 foi repetida nesta auditoria.

## Critérios objetivos para homologação final
1. Confirmar no painel autorizado que a conta está em Free e que cobrança/upgrade/fallback pago estão desabilitados; reconciliar consumo exato externo com ledger e janela UTC antes/depois.
2. Executar E2Es reais sintéticos de ingestão, retrieval, resposta fundamentada, fonte ausente/irrelevante, documento malicioso e isolamento de audience; exigir oráculos de fonte e sem alucinação.
3. Confirmar canonical migration history da stack isolada, aplicar e validar hardening somente nela; verificar ACL efetiva, sem tocar produção.
4. Decidir evidência individual para AVAIL-007..010 ou preservar explícito que as aprovações atuais são apenas reconciliação.
5. Repetir sondagem Edge local imediatamente antes da homologação, registrando a limitação de manifesto.
6. Corrigir/documentar Vector somente se necessário à coleta operacional; não confundir com pgvector.

Resultado: auditoria técnica avançada, mas Mirian AI não está declarada pronta para produção enquanto os controles de custo, RAG e ACL persistirem sem as validações acima.
