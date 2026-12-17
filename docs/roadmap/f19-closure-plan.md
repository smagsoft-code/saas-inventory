# FASE 19 — Alcance obligatorio, matriz maestra de cierre y bloques B0–B9

> **Estado de este documento (2026-12-15): B0 documental.** Formaliza una decisión del propietario y organiza el
> seguimiento. **Para producirlo no se ejecutó ninguna prueba, comprobación (lint, typecheck, build), migración ni
> operación de base de datos; solo se leyeron archivos.** **No cierra ningún hallazgo, no es una dispensa, no autoriza ningún bloque B1–B9, no autoriza
> publicación, PR, staging, piloto ni despliegue, y no cambia FASE 20 (sigue NO APTA).** FASE 19 sigue **EN CURSO y
> NO COMPLETA**.

## 0. Relación con los demás documentos

- **No reemplaza el [registro de pendientes](pending-register.md)**, que sigue siendo el hogar normativo de cada
  pendiente, de su evidencia y de sus cifras. Esta matriz solo **indexa y ordena** el cierre; no copia cifras.
  Donde esta matriz y el registro difieran en el *estado* de un hallazgo, **prevalece el registro** hasta que se
  reconcilie por una decisión expresa (véase la sección 5). La única novedad normativa de este documento es la
  decisión ratificada de la sección 1.
- Las etiquetas de evidencia son las del registro: `[V]` verificado, `[X]` revisión cruzada, `[C]` comunicado por
  el propietario sin evidencia primaria preservada, `[INF]` inferencia, `[NV]` no verificado. Un `[C]` o un `[NV]`
  **no** es evidencia de ejecución y **no** cierra por sí solo un control de seguridad (regla de [CLAUDE.md](../../CLAUDE.md)).
- Esta matriz **no asigna severidades**: se remiten a las del registro; donde el registro no asigna una, se
  indica «no asignada».
- Las referencias son por identificador, no por número de línea (los números cambian).
- **Nomenclatura (hay dos «D2» distintos, como advierte el ADR-0044):** `WSR-H6-D2` es el segundo grupo de
  superficies del ADR-0044; `ADR-0043-D2` es el restablecimiento global de contraseña del ADR-0043. Este documento
  los nombra siempre con esos prefijos; `D1` de WSR-H6 se escribe `WSR-H6-D1`.

## 1. Decisión ratificada del propietario `[C]`

Comunicada por el propietario en la sesión de trabajo del 2026-12-15 (2026-12-15 es la fecha de **registro**; la
fecha exacta de ratificación no está establecida; sin evidencia primaria preservada). Ratifica el **alcance
conservador** propuesto para cerrar FASE 19:

1. Los bloqueantes de seguridad, aislamiento, RLS, IDOR, migraciones y verificación integral identificados en el
   diagnóstico de la revisión del 2026-12-15 forman parte del trabajo **obligatorio** de cierre, salvo
   **exclusión expresa posterior del propietario**.
2. **P-C, P-D (integridad y exposición), H-UUID, el replay de idempotencia, `F19-PLATFORM-ADMIN-STATUS`, la
   rotación de refresh y las respuestas 409 previas a autorización no se consideran corregidos ni cerrados.**
3. La aceptación de P-C y P-D **sigue limitada a publicación**. No constituye corrección, cierre técnico ni
   autorización de staging, piloto o despliegue.
4. El subhallazgo de replay **no tiene aceptación de riesgo propia**.
5. WSR-H6 / [ADR-0044](../decisions/0044-stock-reads-respect-location-scope.md) **forma parte del alcance**.
   Deben **identificarse y resolverse** las superficies `WSR-H6-D1` pendientes. `WSR-H6-D2` **conserva su estado
   documentado** y no se presenta como corregido.
6. F6-APR, IMG-H3…H6, `ADR-0043-D2`/`D3`/`D4`, `POST /auth/register`, H11 y los pendientes de migraciones deben
   permanecer **identificados y trazables**. No se inventa su contenido ni se descartan por falta de información.
7. `PRIVACY-GUARD` conserva el cierre previamente aprobado y sus límites.
8. `F19-SEC-RESERVED-01` permanece **reservado y opaco**: este trabajo no lo lee, divulga, copia ni modifica.
9. FASE 20 permanece bloqueada hasta el cierre formal de FASE 19.

**Lo que esta decisión no hace:** no cambia el estado de ningún hallazgo, no amplía ni reduce las aceptaciones de
riesgo vigentes (P-C y P-D siguen `ACCEPTED_RISK` solo para publicación; `PREDEPLOY-01` sigue abierto) y no
sustituye ninguna decisión anterior. Que exista una aceptación de riesgo para publicación **no es una dispensa**
de FASE 19 (la frase «hoy no existe ninguna dispensa» del roadmap sigue vigente y debe leerse así).

## 2. Cuatro niveles que no se mezclan

| Nivel | Significa | Qué **no** es |
| --- | --- | --- |
| **C — Código corregido** | Existe un cambio en el código (commit identificado) | No es prueba de que funcione |
| **P — Prueba ejecutada** | Una ejecución real, con salida leída, sobre un árbol/commit identificado | Una prueba sobre contenido idéntico no es una prueba sobre ese commit; un `[C]` no es P |
| **E — Evidencia revisada** | Un revisor contrastó la evidencia y su procedencia | No sustituye a P |
| **F — Cierre formal** | Declaración expresa del propietario con la evidencia a la vista | Ningún cierre se infiere de C, P o E |

Columnas de la matriz: `C / P / E / F` con `sí`, `parcial`, `no`, `n/a` o `NV`. Toda celda que dependa de una
cifra `[C]` se lee como `NV` en P. Las secciones 3.4 y 3.5 **no llevan** columnas C/P/E/F: sus ítems son
decisiones, diseño, trazabilidad u observaciones sin clasificar; C/P/E/F se completará al asignarse cada uno a un
bloque. «E: lectura estática» significa revisión de código sin ejecución, no prueba.

## 3. Matriz maestra de pendientes

**Los estados de esta columna son estados de seguimiento de la matriz, no los del registro** (p. ej., `BLOCKED`
no cambia el estado `open` del registro; solo indica que falta una decisión o autorización).
**Estado de seguimiento:** `OPEN` · `BLOCKED` (depende de una decisión o autorización que no existe) · `NOT VERIFIED`
· `CLOSED` (solo cuando el registro lo declara con autoridad). **Revisor:** especialista que revisa el ítem al
cierre (Seg = `security-auditor`, Cód = `code-reviewer`, Arq = `architecture-reviewer`, QA = `qa-evidence-reviewer`,
Doc = `documentation-auditor`); un revisor **no** autoriza ni cierra. **Bloque:** B1–B9 de la sección 4.

Los **criterios** marcados *(registro)* ya existen en el registro y se citan; los marcados *(PROPUESTO)* son
propuestas de la revisión del 2026-12-15, **no aprobadas**; los marcados *(por definir)* requieren decisión o
investigación del propietario y **no se inventan aquí**.

### 3.1 Seguridad, aislamiento y autorización

| ID (como en el registro) | Estado | C/P/E/F | Criterio verificable de cierre | Dependencias · Bloque · Revisor |
| --- | --- | --- | --- | --- |
| `GAP-F19-RLS-IDOR-DEPTH` | OPEN | parcial / NV (cifras mayormente `[C]`) / parcial / no | *(registro)* el criterio de la entrada. *(PROPUESTO)* además: las suites `rls-update-check` y `rls-select-delete-check`, hoy excluidas del perfil base, se ejecutan en una instancia desechable no protegida con salida preservada y control negativo, y las cifras no reconciliadas se concilian con los archivos | decisión de suficiencia del propietario · B6 · QA, Seg |
| `H-UUID` | OPEN, cierre **no declarado** | parcial (cambio local; su commit aún no tiene correspondencia en el mapa de reescritura) / no sobre este commit (pruebas sobre contenido idéntico) / parcial / no | *(PROPUESTO)* pruebas unitarias y de integración sobre el commit exacto de la corrección (o su sucesor tras la reconstrucción de historia), en una instancia desechable, con salida preservada y control negativo; CI sobre el commit final; referencia de commit resuelta en el mapa de historia | mapa de reescritura (el commit figura `n/a`) · B5 · Cód, QA |
| `P-C` (filas heredadas durante el TTL de 48 h) | OPEN · `ACCEPTED_RISK` **solo para publicación** | no / no / n/a / no | *(registro)* son dos cosas distintas: la **opción A de idempotencia de `receive`** está aprobada y **sin implementar**; el **tratamiento de las filas heredadas** sigue `PENDIENTE` (ninguna opción aprobada). Corrección **obligatoria antes de cualquier despliegue real** (incluidos staging y piloto). Las decisiones P-A…P-E del ADR-0044 siguen `PENDIENTE` | decisión del propietario sobre P-A…P-E · B2 · Seg, Arq |
| `P-C` subhallazgo: replay de una clave coincidente **antes de `assertAccess`** | OPEN · **sin aceptación de riesgo propia** | no / no / lectura estática / no | *(registro, evidencia mínima)* (i) prueba de integración que combine replay con **destino denegado** por `assertAccess` y muestre que la respuesta almacenada **no** se devuelve; (ii) control positivo del replay permitido; con RLS efectivo y rol de aplicación sin `BYPASSRLS` *(nivel decidido por el propietario `[C]`)*. Necesaria pero no suficiente | P-C · B2 · Seg, QA |
| Hash de idempotencia de `receive`: solo cubre el cuerpo, no el id de la transferencia ni el actor (lectura de `transfers.service.ts`, contrastada el 2026-12-15). **El registro ya la recoge como inferencia `[INF]` (b) dentro de P-C**, sin clasificarla aparte | NOT VERIFIED · **sin ID propio, sin severidad, sin clasificar** | n/a / no / lectura estática / no | *(por definir)*: el propietario decide si es parte del subhallazgo de P-C, de P-C o un pendiente propio; solo entonces se fija el criterio. **Clasificarla no amplía ninguna aceptación de riesgo vigente**: hereda solo lo que el propietario declare expresamente | P-C · B2 · Cód, Seg |
| `P-D` (integridad): `approve` y `cancel` sin comprobación de ubicación | OPEN · `ACCEPTED_RISK` **solo para publicación** | no / no / lectura estática / no | *(registro)* no puede cerrarse sin cambiar permisos; corrección obligatoria antes de cualquier despliegue real. *(PROPUESTO)* prueba de integración por ubicación una vez decidido el cambio | decisión sobre permisos · B3 · Seg |
| `P-D` (exposición de información): 200/404/409 y estado en el `409` de `approve` y `cancel` | OPEN · `ACCEPTED_RISK` **solo para publicación** | no / no / lectura estática / no | *(registro)* corrección o resolución obligatoria antes de cualquier despliegue real | P-D integridad · B3 · Seg |
| `[pendiente independiente: 409 antes de autorización]` (`prepare`, `dispatch`, `receive`) | OPEN · **sin ID formal, sin severidad, sin aceptación** | no / no / lectura estática / no | *(por definir)*: ID formal, severidad y criterio los fija el propietario | decisión del propietario · B2 · Seg, Doc |
| `F19-PLATFORM-ADMIN-STATUS` («H1» en las sesiones de revisión) | OPEN · `PENDIENTE` · sin decisión de remedio | no / no / lectura estática (contrastada con `tenant.guard.ts`, coherente con el registro) / no | *(por definir)* el registro solo plantea una opción **no aprobada**. *(PROPUESTO)* prueba HTTP real con un administrador deshabilitado en una instancia desechable, que cubra el access token vigente, el refresh y las sesiones de soporte abiertas | decisión de remedio (puede requerir enmienda de ADR-0032, hoy no autorizada) · B1 · Seg |
| Procedimiento de baja de administradores de plataforma (deshabilitar ⇒ revocar refresh ⇒ cerrar sesiones de soporte) | OPEN · NOT VERIFIED | no / no / lectura / no | *(por definir)*; vinculado a `F19-PLATFORM-ADMIN-STATUS` | B1 · Seg |
| Rotación de refresh: `D2-F1` / `D2-T7` (sección J del registro) | OPEN (conocido) | no / no / lectura estática / no | *(registro)* diseño técnico D2-F1 aprobado; implementación pendiente. *(PROPUESTO)* prueba concurrente de dos refrescos simultáneos, prueba de reutilización de un token ya rotado y comprobación con RLS efectivo | `D2-F1`/`D2-T7`; relacionados (no prerrequisitos): `ADR-0043-D2` y RP-1 · B4 · Seg |
| `POST /auth/register` público — retirada `RP-1`; `F19-RBAC-001`, `F19-RBAC-003` | BLOCKED (retirada aprobada **solo como diseño**; implementación no autorizada) | no / no / n/a / no | *(registro)* condiciones de la sección J; la retirada **no está autorizada** | autorización del propietario · B4 (relacionado) · Seg, Arq |
| `F19-RBAC-004`, `005`, `006`, `007` | OPEN; contenido **no revisado** en esta sesión | NV | *(por definir)*: leer su definición en el registro antes de fijar criterio; no se resumen aquí | B9 (identificación) · Doc |
| `F19-MASS-001` / `T11` (`variant.cost`, recibos masivos, importaciones) | OPEN | no | *(registro)* «fase independiente, **no** resuelto aquí» | decisión sobre su inclusión · Doc |
| `F19-RBAC-002` | CLOSED por decisión expresa del propietario (2026-11-11, reclasificación) | n/a | *(registro)* | — |

### 3.2 Inventario por ubicación (WSR-H6 / ADR-0044)

| ID | Estado | C/P/E/F | Criterio verificable de cierre | Dependencias · Bloque · Revisor |
| --- | --- | --- | --- | --- |
| `WSR-H6-LOCATION-SCOPE` — superficies **`WSR-H6-D1`** pendientes | OPEN · en alcance obligatorio (decisión 1.5) | parcial (I1–I3, U-R1, U-R2 unidad A) / **parcial** (U-R2 `VERIFICADO` solo para `GET /inventory/balances` —lista y `/:id`— y `GET /reports/movements-summary`, una ejecución local sobre el árbol de `f429142` más los dos archivos de pruebas que después se comprometieron, sin CI ni suite completa; **no cubre** `6b82ba2`, `b34bec3` ni `b0f7a3e`; I1–I3 con evidencia unitaria) / parcial / no | *(PROPUESTO)* primero **identificar** cada superficie D1 pendiente contra el ADR-0044 (inventario de superficies, sin código); luego una prueba de integración por superficie resuelta. El conjunto exacto de superficies **lo determina B7**, no este documento | decisión sobre el orden y P-A (bloquea `groupBy=variant`) · B7 · Arq, Seg |
| `WSR-H6-LOCATION-SCOPE` — **`WSR-H6-D2`** | OPEN · **conserva su estado documentado; no corregido** | no | *(registro / ADR-0044)* según su propio texto; no se redefine aquí | B7 · Arq |
| `WSR-H6-U1` (comprobación de estado del administrador de plataforma en la sesión de soporte; según la lectura de código del 2026-12-15, en el inicio de sesión, en el guard de soporte y en las lecturas GET de soporte; `current` y `end` quedan exentos por una decisión de diseño) | OPEN · `IMPLEMENTADO`, `NO VERIFICADO` más allá de pruebas unitarias con mocks | sí / no / parcial / no | *(registro)* | mismo dominio que `F19-PLATFORM-ADMIN-STATUS`: se coordina con B1 · B7 · Seg, QA |
| `GAP-INV-LOCATION-SCOPE` | OPEN | parcial | *(registro)*; vinculado a WSR-H6 | B7 · Arq |

### 3.3 Migraciones, RLS y verificación

| ID | Estado | C/P/E/F | Criterio verificable de cierre | Dependencias · Bloque · Revisor |
| --- | --- | --- | --- | --- |
| `PG-VERIFY-FULL-RUN` | OPEN (cerrado solo para el árbol del 2026-10-26, según el registro) | sí / parcial (ejecuciones 2026-12-01 y 2026-12-03 `PASS`, salida fuera del repositorio; el 2026-11-30 `FAIL`) / parcial / no | *(registro)* criterio de la entrada. *(PROPUESTO)* una ejecución sobre el árbol final con salida preservada y un fallo controlado | «Lost failures» sin resolver · B6 · QA |
| `PGV-HARDEN-A` | OPEN (el registro mantiene la entrada `open`; el estado `fixed-pending-validation` corresponde a un hallazgo interno, `UA-10`) | sí / parcial / parcial / no | *(registro)* | B6 · QA |
| `MIG-OWNERSHIP-AUDIT` | NOT VERIFIED (`to-verify`) | n/a | *(registro)* requiere autorización expresa sobre una base concreta; cualquier corrección de propiedad sería una **migración nueva** (ADR-0041) | autorización · B6 (identificación) · Arq |
| `MIG-RLS-CONTRACT-NOT-ENFORCED` | OPEN | no | *(registro)* | decisión: ¿cuenta para F19? · Arq |
| `MIG-SQL-RLS-LINTER` | OPEN (implementado con límites; PL/pgSQL y SQL dinámico sin analizar) | parcial | *(registro)* | Arq |
| `MIG-IDENTITY-HISTORY` | OPEN | parcial / NV (sin ubicación de evidencia para sus cifras) | *(registro)* | QA |
| `MIG-PG16-HARNESS` | OPEN · decisión pendiente | parcial | *(registro)* | QA |
| `F19-RESET-GUARD` | OPEN | parcial / `[C]` sin ejecución | *(registro)*; cifras no reconciliadas entre unidades | autorización de ejecución · B6 · QA |
| `OBS-DEV-CREDENTIAL-IN-SPEC` | OPEN en la parte histórica (cerrado con evidencia solo para la rotación) | parcial | *(registro)* | Seg |
| `DEFECT-INTEGRATION-STALE-TESTS`, `TEST-FLAKY-DEADLOCKS`, `DEFECT-API-TEST-TYPECHECK` | figuran `closed-with-evidence` en el registro, con evidencia atribuida a la ejecución del 2026-10-26 | n/a / NV (la revisión de QA no encontró la salida de esa ejecución conservada; **por verificar**) | *(por definir)*: el propietario decide si se reetiquetan `[C]` o se re-ejecutan | decisión del propietario · B6 · QA |

### 3.4 Decisiones del propietario, diseño y trazabilidad

| ID | Estado | Criterio verificable de cierre | Notas |
| --- | --- | --- | --- |
| F6-APR **H3, H4, H6** | OPEN, sin decisión del propietario | *(por definir)* | H5 `fixed-pending-validation`; H1 y H2 `closed-with-evidence` solo `[C]` |
| `FINDING-APR-NEWPRICE-ROLLBACK`, `FINDING-APR-REQUEST-LOCATION-SCOPE`, `FINDING-APR-RESOLVE-ORDER-STATUS` | OPEN | *(por definir)* | decisión del propietario pendiente |
| **IMG-H3…H6** | **SIN DEFINIR · origen desconocido · NV** | *(por definir)*: el propietario las define o las descarta | no se les asigna significado |
| **H11** | **SIN DEFINIR · sin entrada en el registro ni en `docs/` (búsqueda del 2026-12-15)** | *(por definir)*: investigar su origen o que el propietario lo defina | no se inventa contenido; permanece trazable aquí |
| ADR-0043 **D2** (restablecimiento global) | BLOCKED: diseño aprobado, `IMPLEMENTATION_PENDING` | *(registro)* | bloqueado por D2-F1/D2-T7 y por RP-1.d |
| ADR-0043 **D3** | diseño aprobado, pendiente | *(registro)* C-3 espera una auditoría de datos autorizada | |
| ADR-0043 **D4** | entrega manual vigente y aprobada; brechas abiertas | *(registro)* regla 1 `IMPLEMENTATION_PENDING`; la automatización por n8n es `FUTURE_WORK` diferido, no requisito | no confundir con la «restricción de publicación» de ADR-0036 |
| `PRIVACY-GUARD` | **CLOSED** por decisión del propietario con límites aceptados `[C]` (2026-12-03) | conserva el cierre y sus límites (decisión 1.7) | no se reabre por este documento |
| `PREDEPLOY-01` | OPEN | *(registro)* solo cierra por declaración expresa del propietario | |
| `F19-SEC-RESERVED-01` | **reservado y opaco** | n/a | solo se conserva su ID; este documento no contiene nada más |
| `GAP-F19-PARSE-UUID`, `GAP-F19-EMPTY-BODY` | el registro los declara cerrados | *(registro)* | **lectura de código** del 2026-12-15 (sin ejecución) sin discrepancias; el texto de apertura del primero está desfasado (véase 5) |
| `OBS-FASTIFY-INVALID-PAYLOAD` | OPEN (el registro lo mantiene `open`; corrección local `adfd265`; BAJA según el registro) | *(registro)* | logo e imágenes no reproducidos |

### 3.5 Observaciones de lectura estática de la revisión del 2026-12-15 — **sin registrar, sin clasificar**

La revisión del 2026-12-15 reportó, **por lectura de código y sin reproducir**, un conjunto de observaciones que
**no tienen ID, severidad ni decisión del propietario** y que **no son hallazgos aprobados ni cambian ningún
estado**. Para no exponer detalle explotable en un documento publicable, aquí solo se conservan **las áreas
afectadas, en términos neutros**; el detalle se comunicó al propietario en el informe de la sesión y se registrará,
con ID y severidad, solo si el propietario lo decide:

- autorización de la asignación de ubicaciones a usuarios;
- limitación de intentos en la autenticación y en el alta pública (y configuración de proxy);
- comprobación CSRF en las rutas con cookie;
- cobertura del guard de permisos en rutas sin decorador;
- atributos del rol de aplicación de la base de datos frente a RLS (comprobación en ejecución);
- concurrencia de `receive` con claves de idempotencia repetidas.

Cada área se reportó como **hipótesis o lectura sin verificar**. Además, la revisión **no cubrió** varias áreas
(dependencias, procesos en segundo plano, ventas/devoluciones/aprobaciones, QR e importaciones, aceptación de
invitaciones, contenido real de las políticas RLS, registros y auditoría); su cobertura es una condición de B9.

## 4. Bloques B0–B9 y dependencias

Ningún bloque posterior a B0 está autorizado por este documento: **cada uno requiere una autorización expresa
propia** (modo y alcance). Los bloques de código/seguridad y los de documentación tienen ciclos de revisión
independientes y **no se mezclan**. Toda ejecución usa una instancia desechable distinta de la base de desarrollo
protegida del propietario; **cada autorización de bloque debe nombrar el host, el puerto y la base objetivo y dónde
se preservará la salida** (véase [environments.md](../architecture/environments.md)). Un puerto solo se considera
«no protegido» cuando la autorización lo declara expresamente.

| Bloque | Objetivo | Depende de | Evidencia que debe producir | Modo posterior recomendado |
| --- | --- | --- | --- | --- |
| **B0** | Formalizar la decisión y la matriz (**este documento**) | — | este documento | documental (hecho al registrarse; sin cerrar nada) |
| **B1** | `F19-PLATFORM-ADMIN-STATUS` y baja de administradores: decidir remedio y, si se aprueba, corregir | B0 y decisión del propietario sobre el remedio | prueba con administrador deshabilitado | REVIEW y luego APPLY por separado |
| **B2** | Idempotencia de `receive` (P-C, subhallazgo de replay, observación del hash) y 409 previo | B0, las decisiones de ADR-0044 que apliquen a `receive` (P-A…P-E según cuáles toquen la operación; se precisa en B2) y clasificación de la observación del hash | pruebas de integración de replay con destino denegado y control positivo | APPLY de código y pruebas; ejecución autorizada |
| **B3** | P-D: integridad y exposición en `approve`/`cancel` | B0 y decisión sobre permisos | pruebas de integración por ubicación | APPLY |
| **B4** | Rotación atómica de refresh (`D2-F1`/`D2-T7`); relacionados, no prerrequisitos: `ADR-0043-D2` y RP-1 | B0 y su propia autorización | prueba concurrente, reutilización de un token ya rotado y RLS efectivo | APPLY |
| **B5** | Verificar H-UUID sobre el commit exacto | B0 | unit e integración con control negativo; CI | verificación autorizada |
| **B6** | Suites RLS excluidas, `PG-VERIFY-FULL-RUN`, `F19-RESET-GUARD`, MIG-* | B0, decisiones de suficiencia | salida preservada y cifras reconciliadas | verificación autorizada |
| **B7** | WSR-H6: inventario de superficies `WSR-H6-D1` y su resolución; `WSR-H6-D2` no corregido | B0, P-A, y B2/B3 en lo que toque el servicio de transferencias | una prueba por superficie | REVIEW (inventario) y luego APPLY por superficie |
| **B8** | Reconciliación documental: snapshots de `CLAUDE.md` y roadmap, glosario de IDs; **cualquier cambio en un ADR (p. ej., addendum del ADR-0044, índice de ADR-0036) solo si el propietario lo aprueba por separado** | B0 y el resultado de B1–B7 | documentación coherente | APPLY de documentación |
| **B9** | Auditoría final de FASE 19 | todos | informe de auditoría | REVIEW |

**Paralelizable:** B5 y B6 son independientes del resto. **No lo son** B1 y B4 (tocan el servicio y el repositorio
de autenticación; B1 menciona revocar refresh) ni `WSR-H6-U1` con B1 (mismo dominio de estado de administradores),
que se coordinan. **Orden sobre el servicio de transferencias: B2 → B3 → B7**, para evitar conflictos. B7 puede
empezar por su inventario (solo lectura). B8 va al final. **Lo que realmente bloquea:** la decisión de los asuntos de la sección 6 y la autorización de cada bloque.

## 5. Contradicciones y desfases conservados (no resueltos aquí)

Se conservan como pendientes de reconciliación; **ninguno se resuelve inventando una decisión**.

1. El registro (nota de `WSR-H6-LOCATION-SCOPE`, fechada 2026-12-08) dice que U-R2 está `PENDIENTE`, lo que
   contradice las entradas posteriores que registran sus commits y su cierre técnico limitado.
2. Banner de `CLAUDE.md` y «Estado vigente» del roadmap describen un HEAD anterior y no mencionan WSR-H6, H-UUID
   ni el pendiente del 409.
3. El texto de apertura de `GAP-F19-PARSE-UUID` describe un estado previo a su cierre.
4. La referencia al commit de H-UUID figura sin correspondencia en el mapa de reescritura de historia.
5. La observación del hash de idempotencia de `receive` figura en el registro solo como inferencia dentro de P-C;
   falta decidir si merece clasificación propia.
6. Cifras no reconciliadas entre entradas del registro (suites RLS de `GAP-F19-RLS-IDOR-DEPTH` y unidades de
   `F19-RESET-GUARD`); las cifras no se repiten aquí, véanse esas entradas.
7. Tres defectos de pruebas figuran `closed-with-evidence`; la salida de la ejecución que los respalda no se
   encontró conservada (por verificar).
8. IDs ambiguos: «H1», «H-3», «U1/U-R2/U3b/WSR-H6-U1» y «P-D» frente a P1–P5/P-A…P-E; el pendiente del 409 no
   tiene ID.
9. ADR-0044 recibió precisiones sobre una nota ya fechada; el índice de ADR omite addenda de ADR-0036. (Cambios
   sin commitear de otro trabajo; no se tocan aquí.)

## 6. Asuntos que requieren definición, investigación o decisión del propietario

1. Severidad y criterio de cierre de H-UUID y del pendiente del 409.
2. Clasificación de la observación del hash de idempotencia (¿P-C, subhallazgo o pendiente propio?).
3. Remedio de `F19-PLATFORM-ADMIN-STATUS`.
4. Cambio de permisos que P-D necesita.
5. Decisiones P-A…P-E del ADR-0044; orden y alcance exacto de las superficies D1 (lo propone B7).
6. Si MIG-OWNERSHIP-AUDIT y MIG-RLS-CONTRACT cuentan para FASE 19 y bajo qué autorización se audita.
7. F6-APR H3, H4, H6; definición u origen de **IMG-H3…H6** y de **H11**.
8. Si `ADR-0043-D2`/`D3`/`D4` y la retirada de `POST /auth/register` son entregables de FASE 19 o trabajo posterior
   (decisión 1.6 los mantiene trazables, no los fija como entregables).
9. Qué evidencia `[C]` se acepta y cuál se rehace.
10. Si se registran las observaciones de la sección 3.5 (cada una queda registrada con ID y severidad, o descartada
    expresamente por el propietario).
11. Autorización de cada bloque y de cada ejecución de pruebas.

## 7. Criterios propuestos para la auditoría final de FASE 19 (B9) — **PROPUESTO, no aprobado**

La auditoría final solo podría recomendar el cierre si se cumplen todos:

1. Existe una lista cerrada de bloqueantes aprobada por el propietario (sección 6).
2. Cada bloqueante tiene C, P, E y F; ningún `[C]` o `[NV]` sustituye a P.
3. Las pruebas corrieron sobre el commit final o sobre un equivalente documentado, no sobre árboles anteriores.
4. Ninguna `ACCEPTED_RISK` se presenta como corrección.
5. `git status` sin cambios ajenos, sin secretos en el diff, y una comprobación **en ejecución** de los privilegios
   del rol de aplicación (no solo en la migración).
6. Toda observación de la sección 3.5 está registrada o descartada por el propietario, y las áreas que la revisión
   no cubrió quedan revisadas o excluidas expresamente.
7. La documentación (roadmap, `CLAUDE.md`, registro, ADR) es coherente.
8. El cierre lo declara el propietario de forma expresa. FASE 20 sigue bloqueada hasta entonces.

## 8. Ejecución (2026-12-16) — bloques B1–B8 completados; B9 y F pendientes del propietario

El 2026-12-16 el propietario aprobó en la sesión de trabajo `[C]` un **paquete de decisiones** que responde a los asuntos de la
sección 6, y autorizó implementarlo y probarlo en PostgreSQL desechable, con commit y sin push. Las respuestas:

- **6.1 a 6.5:** el remedio de B1 se ratifica; el hash de `receive` forma parte de P-C (opción A); P-D se resuelve exigiendo el
  origen; P-A…P-D quedan decididos (P-E fuera); y las superficies D1 están inventariadas en el addendum de ADR-0044.
- **6.7:** F6-APR H3, H4 y H6 se difieren con decisión escrita; IMG-H3…H6 y H11 se descartan con nota.
- **6.8:** ADR-0043 D2, D3 y D4 pasan a FASE 20+; la retirada de `POST /auth/register` se hace ahora.
- **6.9:** toda la evidencia se rehace sobre el árbol final.
- **6.10:** las observaciones de 3.5 quedan clasificadas.
- **6.6:** MIG-OWNERSHIP-AUDIT y MIG-RLS-CONTRACT conservan su estado del registro y no se reabren aquí.

| Bloque | Resultado |
| --- | --- |
| B1 | remedio ratificado; suites de estado y ciclo de vida del administrador de plataforma en verde |
| B2, B3 | P-C (con replay y hash), 409 previo, P-B, P-D: corregidos y probados (`transfers-location-authorization`) |
| B4 | D2-F1 provisional (reclamación atómica) probado con concurrencia real; RP-1 retirado y probado (F5-4) |
| B5 | H-UUID en verde sobre el árbol final |
| B6 | `rls-update-check` y `rls-select-delete-check` en el arnés aislado (emulación `f19_admin`); verify completo en verde |
| B7 | superficies `WSR-H6-D1` resueltas, una prueba por superficie (`wsr-h6-d1-surfaces`) |
| B8 | ADR-0044, 0032, 0036, 0040 y 0043, registro (sección L), roadmap y `CLAUDE.md` reconciliados |

Estado, cifras y archivos de evidencia: **solo** en el [registro](pending-register.md), sección L. Las matrices 3.1 a 3.5 de arriba
se conservan como estaban el 2026-12-15 (historia del plan); donde difieran, prevalece la sección L del registro. **B9, la auditoría
final, y F, el cierre formal, son del propietario:** este documento no declara FASE 19 cerrada y FASE 20 sigue no apta hasta esa
declaración.
