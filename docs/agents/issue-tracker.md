# Gestor de trabajo

Las especificaciones y los tickets viven en GitHub Issues de `JGD2108/TEBURU`. Usa `gh` y verifica el destino con `gh repo view --json nameWithOwner` antes de la primera escritura. Publicar una especificación significa crear un issue. Lee tickets con `gh issue view <n> --json number,title,body,labels,comments` y lista trabajo con `gh issue list`.

Vincula subissues y dependencias mediante los controles nativos de GitHub. Usa `gh issue edit <padre> --add-sub-issue <hijo>` para añadir un subissue y `gh issue edit <hijo> --add-blocked-by <bloqueador>` para registrar un bloqueo. Si el repositorio carece de esos controles, indica la relación o el bloqueo en el cuerpo del ticket.

**PRs as a request surface: no.**
