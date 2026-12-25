# Regras para assistentes de IA neste projeto

- Responder em português do Brasil.
- Push, deploy, migration e qualquer mudança em produção só com autorização explícita para a tarefa.
- O repositório é público: nada de chaves, tokens ou dados de clientes.
- Nunca desabilitar RLS, expor `service_role` ou usar metadados editáveis para acesso de administradora.
- Não criar, alterar nem apagar dados reais para testar.
- Antes de publicar: `npm run lint`, `npm run build` e `node --test tests/*.test.mjs` dentro de `frontend/`.
- Correção de erro começa por um teste que falha.
- Em dúvida de regra de negócio, perguntar.
