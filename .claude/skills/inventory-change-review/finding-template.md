# Finding template

One block per finding, ordered by severity (CRÍTICA → BAJA).

```markdown
### F-NN — <short title>
- **Severidad:** CRÍTICA | ALTA | MEDIA | BAJA
- **Tipo:** error demostrado | riesgo potencial | inconsistencia documental | falta de evidencia | decisión arquitectónica pendiente
- **Ubicación:** `path/to/file.ext:line`
- **Evidencia:** concrete quote/observation (never a secret value)
- **Problema:** what is wrong, stated as fact only if demonstrated
- **Impacto:** functional / security impact; exploitation scenario if security-related
- **ADR relacionado:** ADR-00NN (status label: APROBADO / SUPERADO / …) or "ninguno"
- **Alternativas:** A) … B) … C) …
- **Solución recomendada:** the preferred option and why it beats the others (label PROPUESTO)
- **Riesgo residual:** what remains after the fix
- **Pruebas necesarias:** tests that would demonstrate the fix (and whether they exist / ran)
- **Autorización requerida:** none (read-only) | APPLY (scope) | COMMIT | owner decision (ADR/amendment)
```

Severity guide: CRÍTICA = cross-tenant exposure, auth bypass, data loss, secret exposure; ALTA = security or
integrity weakness with a plausible path, or an approved decision contradicted in code; MEDIA = correctness,
test-evidence or documentation gaps with limited blast radius; BAJA = clarity, consistency, polish.
