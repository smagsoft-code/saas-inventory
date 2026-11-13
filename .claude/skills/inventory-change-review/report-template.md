# Final report template

Every run ends with this structure. It must be self-contained and pasteable into another conversation.
Repo-relative paths, no secrets, no references to earlier chat turns.

```markdown
# Informe inventory-change-review — <fecha> — modo <REVIEW|APPLY|COMMIT|CONTINUE>

## Resumen ejecutivo
What was reviewed and the result, in a few lines.

## Hallazgos
Findings per finding-template.md (or a table id | severidad | tipo | ubicación | resumen, with details below).
"Sin hallazgos" only if the review genuinely found none.

## Decisiones
- APROBADO: …
- PROPUESTO (recomendación de Claude, no aprobada): …
- PENDIENTE: …
- ACCEPTED_RISK: …

## Correcciones
Files modified and why (APPLY). "Ninguna — modo sin autorización de edición" otherwise.

## Validaciones
Each check: command, where it ran, real result. Anything not run → NO VERIFICADO + why.

## Git
HEAD inicial: <hash> · HEAD final: <hash> · rama: <branch>
Commits creados (hash, mensaje, archivos) · archivos staged · cambios sin commit (own vs. foreign) · estado del árbol.
Push: no realizado.

## Riesgos residuales
What could not be verified and why.

## Próximo paso recomendado
Exactly one action, with justification and the authorization it needs.
```
