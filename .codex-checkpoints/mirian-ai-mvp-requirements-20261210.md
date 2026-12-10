# Matriz de requisitos do MVP — auditoria técnica

Fonte de requisitos: catálogo versionado dos 560 cenários, contratos em `frontend/supabase/functions/mirian-ai/index.ts`, knowledge curado em `_shared/knowledge.ts` e migrations versionadas. Não foi localizado um PRD único separado para a Mirian AI.

| Requisito | Implementação observada | Evidência | Lacuna / decisão |
|---|---|---|---|
| Consultas naturais determinísticas de agenda, clientes e serviços | Planejadores determinísticos e subconjunto de ferramentas por papel antes da rota de provider | `tool_selection_test.ts` (53 testes); inventário por ID no `mirian-ai-evidence-inventory-20261210.json` | Quatro aprovações AVAIL-007..010 têm nível `evidence-reconciliation`, sem tentativa E2E individual no registro atual |
| Autenticação e separação admin/cliente | JWT validado por Supabase Auth; `is_admin()` consulta `admin_users`; conjuntos distintos de ferramentas; RLS em dados e knowledge | Testes de classificação/autorização; execução SQL isolada de RLS com usuário e administrador sintéticos | O DB isolado concede TRUNCATE/REFERENCES/TRIGGER a anon e authenticated pela ACL padrão; migration corretiva criada, mas não aplicada porque o histórico canônico de migrations do stack não foi confirmado |
| Escritas administrativas seguras | Ferramenta mutável exige ação proposta e confirmação; ledger de ação, idempotência e auditoria | E2Es residuais CTX-021..026 e cenários de escrita na matriz; CTX-026 original permanece indeterminado e intocado | Não extrapolar a evidência isolada para produção |
| Respostas apoiadas em conhecimento | BGE-M3 1024 dimensões, índice `vector(1024)`, filtros por audience/RLS, limiar de similaridade, regras contra instruções em documentos e validação de resposta fundamentada | Testes unitários de knowledge; inspeção da migration e do handler; testes RLS transacionais | Nenhuma ingestão de embedding, recuperação RAG ou resposta fundamentada real está comprovada por E2E na matriz; 0 embeddings e 0 RAG registrados |
| Orçamento e degradação segura | Reserva atômica diária 7.000, limite por comando 250, janela UTC, limites por tipo de chamada, circuit breaker e sem provider alternativo pago | Teste SQL transacional de limites 7.000/250/reset; testes de provider com resposta mockada | Limite Cloudflare 10.000 é externo. Plano/cobrança atual não foi comprovado; ledger local 2.061 difere do painel arredondado em 1,63 mil |
| Ferramentas de IA auditáveis | OpenAI-compatible function calling com schemas JSON, allowlists por papel, lista de mutações, timeout e idempotência | 50 schemas, 42 no conjunto admin, 15 no cliente, 27 classificados mutáveis; testes de seleção e fronteira read-only | Não há servidor/transport MCP nem dependência MCP; a documentação deve chamar isto de function calling/tool layer |
| Experiência e confiabilidade | Interface web autenticada, erros em pt-BR/UTF-8, respostas formatadas e falhas de rede explícitas | Regressões Deno de encoding, seleção, rede e fault injection; Edge atual respondeu com identidade runtime | Falta teste atual de provider/RAG e confirmação de custo antes da homologação final |
| Observabilidade e suporte | Ledger diário, reservas, logs de operação e erros sanitizados | SQL de ledger; testes de sanitização; Vector observado separadamente | Container Vector reinicia por inacessibilidade ao Docker API IPv6; não é o `pgvector` usado pela IA nem evidência de falha do DB/Edge |

## Critérios objetivos antes da homologação final para produção

1. Confirmar no painel Cloudflare plano Free e cobrança desabilitada; verificar novamente o saldo antes do lote e comparar depois o consumo exato com o ledger.
2. Executar os cinco E2Es RAG preparados com documentos sintéticos: sucesso fundamentado, ausência de fonte, fonte irrelevante, prompt injection em documento e isolamento por audience. Comparar cada resposta e fonte a oráculos SQL.
3. Resolver a divergência entre a ACL real e o hardening versionado; comprovar em ambiente isolado e definir a revisão/aplicação apropriada antes de qualquer release.
4. Atribuir evidência E2E individual aos quatro IDs de reconciliação, sem reexecutar os outros 556 IDs.
5. Reconciliar ledger local e métrica Cloudflare por mesmo intervalo/conta; conservar a trava de 7.000 abaixo da franquia externa de 10.000.
6. Repetir a sonda de identidade no runtime local imediatamente antes da campanha final, registrando que a prova atual deriva do manifesto embarcado e não de leitura dos bytes montados.

Esta matriz não declara prontidão de produção.
