## GitFlow obrigatório das esteiras

Antes de editar, inclusive documentação, confira a raiz, o status e as worktrees. Retome apenas a pasta exclusiva desta demanda. Para nova demanda, crie automaticamente uma worktree com `git nx-iniciar feature/assunto-a72c18` ou `git nx-iniciar fix/assunto-b629df` usando sufixo próprio. Em clone novo instale os hooks com `node .nexify/nexify-flow.mjs install`. Trabalhe no caminho retornado. Preserve o trabalho dos outros atendimentos.

Consulte [.nexify/GITFLOW.md](.nexify/GITFLOW.md) para as etapas. Mantenha stagging local. Teste a revisão selecionada e obtenha aprovação específica antes de integrar na main. Publicação exige autorização separada. Registre release e tag após comprovar a versão ativa e a saúde. Hotfix somente quando solicitado e a partir da tag ativa.
