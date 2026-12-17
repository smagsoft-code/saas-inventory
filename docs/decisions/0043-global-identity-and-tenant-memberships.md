# ADR-0043: Identidad global, membresías por empresa y ciclo de vida de credenciales (D1–D5)

## Estado

**Aprobado funcionalmente por el propietario (D1–D5). Implementación pendiente.**

Este ADR es **documental**. No describe código ya escrito para estas decisiones, salvo donde la sección
[Comportamiento actualmente implementado](#comportamiento-actualmente-implementado-verificado-estáticamente)
lo afirma expresamente con referencia a archivo. Fecha de consolidación: 2026-11-11, rama `develop`,
HEAD `913ae6a872ba5966fbf12c94ad16379fe4084867`.

**Nota de estado acumulado (2026-11-12; la fecha de consolidación anterior se conserva como histórica).** Además de D1–D5, este ADR
recoge decisiones **aprobadas solo como diseño** el 2026-11-11 (J-1 a J-5, H-1 a H-3, H-6, K9, C-4, M3, M8, M10, M12, M13, M15 a M17) y el
2026-11-12 (D-1 a D-10, con las precisiones P1 a P3). **Ninguna está implementada ni verificada en ejecución**, y ninguna autoriza código,
DDL, SQL, roles, grants, migraciones ni despliegue. Siguen abiertos, entre otros: D-3.P1 a D-3.P4, D-8.P1, la designación de la pestaña
líder (D-7.a), los grants exactos de M9, M6, M7, K3 (dividido en K3-A/K3-B), K8 y D2-F1 (`OPEN`). **Nomenclatura:** `D-n.x` es la regla
`x` de la decisión `D-n`; `P1`–`P3` (sin prefijo) son las precisiones aprobadas sobre D-1/D-2; `D-3.P1`–`D-3.P4` y `D-8.P1` son
**pendientes abiertos, no decisiones**.

Este ADR es la **fuente normativa principal** de las decisiones D1–D5. Los ADR
[0010](0010-outbox-pattern.md), [0011](0011-n8n-external-automation.md),
[0012](0012-telegram-through-n8n.md), [0030](0030-authentication-foundation.md),
[0031](0031-role-assignment-escalation-prevention.md),
[0033](0033-global-identity-tenant-memberships.md),
[0034](0034-role-permission-self-escalation-prevention.md) y
[0036](0036-tenant-onboarding-and-support.md) conservan su texto histórico y llevan un *addendum* que
remite a este documento. Donde un texto histórico contradiga lo aquí decidido sobre estos puntos,
**prevalece este ADR**. Los demás documentos (`docs/architecture/*`, `docs/integrations/n8n.md`,
`docs/roadmap/*`, `CLAUDE.md`) enlazan este ADR y no duplican su norma.

**Nota (2026-11-11, D4).** Los addenda de los ADR 0010, 0011 y 0012, y las notas de `events.md`,
`n8n.md`, `api.md`, `docs/decisions/README.md` y `CLAUDE.md`, describen el diseño de automatización de
D4 que el propietario **aplazó** (ver D4, «Trabajo futuro»). No se han actualizado: requieren
autorización expresa. Donde contradigan a D4, prevalece este ADR.

### Convenciones de estado usadas en este documento

| Etiqueta | Significado |
| --- | --- |
| **Aprobado funcionalmente** | Decisión expresa del propietario. No se reabre aquí. |
| `ACCEPTED_RISK` | Riesgo conocido, aceptado expresamente por el propietario. **No** significa resuelto ni mitigado por completo. |
| `APPROVED` / `DECIDED` | Decisión cerrada. |
| `FUNCTIONAL_RULE_APPROVED` | La regla funcional está cerrada; su mecanismo técnico no. |
| `IMPLEMENTATION_PENDING` | Decidido o diseñado, **no implementado**. |
| `TECHNICAL_REVIEW_PENDING` | Requiere diseño técnico adicional antes de implementar. |
| `FUTURE_WORK` | Aplazado por decisión expresa del propietario. **No** es requisito de la etapa actual ni bloquea lo vigente. |
| `DOCUMENTATION_DRIFT` | Documentación que contradice al código o a otra documentación. |
| **Verificado en código** | Leído en el código o en el esquema de este repositorio (lectura estática, 2026-11-11). **No** implica verificado en ejecución. |
| **No verificado en runtime** | Nada de este ADR se ha ejecutado ni probado contra una base de datos. |

## Contexto

La arquitectura ya cuenta con identidades globales (`identities`) y membresías por empresa
(`tenant_memberships`), con `users` como perfil de cada empresa
([ADR-0033](0033-global-identity-tenant-memberships.md)). El login ya no usa `tenantSlug`
(016-C). Al estudiar cómo completar ese modelo se identificó que faltaban, o estaban sin norma:

1. cómo una empresa agrega a una persona que ya tiene identidad;
2. cómo se restablece una contraseña que es global y qué ocurre con las sesiones;
3. qué hacer con membresías heredadas de la migración `0029` cuya procedencia no se puede demostrar;
4. cómo se entrega la invitación del administrador inicial de una empresa (hoy de forma manual por el
   SuperAdmin; la entrega automática por correo queda como trabajo futuro);
5. qué es y cómo se comporta el identificador global de acceso.

El propietario aprobó decisiones funcionales para cada punto (D1–D5). Este ADR las consolida,
separando lo **aprobado**, lo **aceptado como riesgo**, lo **pendiente de diseño técnico**, lo
**pendiente de implementación** y lo **verificado en código**.

## Vocabulario

| Término | Significado |
| --- | --- |
| **Identidad global** | La persona, una sola vez en toda la plataforma: `identities`, con su identificador global y su contraseña. |
| **Membresía** | El vínculo entre una identidad global y una empresa: `tenant_memberships`. Un estado por empresa. |
| **Perfil tenant** | La fila de `users` de esa persona dentro de una empresa: nombre, roles, permisos, asignaciones. |
| **Identificador global** | El valor con el que la persona inicia sesión. No es necesariamente un correo electrónico. |
| **Correo verificado** | Un correo cuya propiedad la persona ha demostrado. Un identificador con forma de correo **no** es un correo verificado. |
| **Restablecimiento global** | Cambiar la contraseña de la identidad global; afecta su acceso a todas sus empresas. |

No se usa «usuario» como sinónimo de identidad, perfil y membresía a la vez.

## Modelo que se preserva

- `identities`: identidad y credenciales globales.
- `tenant_memberships`: relación entre identidad y empresa.
- `users`: perfil de la persona dentro de cada empresa.
- Roles y permisos: ámbito de cada empresa.
- `platform_admins`: administradores de la plataforma, estructuralmente distintos.
- `tenant_admin_invitations`: invitaciones iniciales de administradores de empresa.
- `event_outbox`: transporte de eventos de dominio.
- Se preservan `TenantGuard` con revalidación en vivo de la membresía, el aislamiento RLS, la
  separación `app_platform` / `app_tenant`, el RBAC por empresa, la auditoría, el Outbox y el
  Event Processor, y la separación entre administración de plataforma y administración empresarial.
- La sesión de empresa identifica una sola empresa activa. El `tenantId` nunca se toma de un valor
  arbitrario enviado por el cliente.
- Arquitectura **monolito modular** (ADR-0001). Este ADR no introduce microservicios.
- La opción de convertir `users` en la cuenta autenticable, las credenciales independientes por
  empresa y el login con `tenantSlug` quedan **descartados** (ver *Alternativas descartadas*).

## Decisiones

### D1 — Identidad global y vinculación directa de empleados

**Aprobado funcionalmente.**

1. La identidad de una persona es global. Una identidad puede tener membresías en varias empresas.
2. Un administrador puede agregar directamente a una identidad existente mediante su **identificador
   global exacto**.
3. La vinculación es **unilateral**: no requiere invitación ni aceptación del empleado.
4. Al vincular una identidad existente no se crea una segunda identidad ni una segunda contraseña.
5. Cada empresa tiene su propia membresía, perfil tenant, rol, permisos y estado del empleado.
6. Desactivar una membresía no desactiva las membresías de otras empresas. Cambiar el rol en una
   empresa no modifica los permisos en otra.
7. Se audita quién vinculó la identidad, a qué empresa y cuándo.
8. No se revela si un identificador pertenece a una identidad existente ni información de sus otras
   empresas.
9. No se vincula por coincidencia de nombre, apellidos ni datos aproximados. Solo por el
   identificador global exacto.

La autorización de esta vinculación corresponde al administrador de la empresa que agrega al
empleado.

**Directorio y administración de usuarios por empresa.**

- El administrador solo puede listar, consultar y administrar a las personas **vinculadas a su propia
  empresa**, y solo modifica perfiles, roles, permisos y estados de **las membresías de su empresa**.
- No puede consultar el directorio de otras empresas, ni saber a qué otras empresas pertenece una
  identidad, ni consultar perfiles, movimientos o permisos de otras empresas.
- La identidad y la contraseña son globales; **el directorio de empleados y la administración
  ordinaria son tenant-scoped**.
- El nombre de una persona **no** es un identificador único. Dos personas llamadas Marta deben poder
  tener identidades distintas. Una misma Marta que trabaja en dos empresas conserva **una** identidad
  global y tiene **dos** membresías independientes.
- Al iniciar sesión, si tiene varias membresías activas, selecciona la empresa; el backend aplica el
  contexto y los permisos de la membresía seleccionada.
- El identificador global de acceso **no** se confunde con un eventual código interno de empleado por
  empresa. Ese código interno es una idea futura **no aprobada** y no forma parte de este ADR (ver
  *Fuera de alcance*).

### D2 — Restablecimiento global de contraseña

**Aprobado funcionalmente.** El propietario confirmó expresamente que cualquier administrador
autorizado puede restablecer la contraseña global de una identidad, aunque esa persona pertenezca a
varias empresas. **No** se limita por cantidad de empresas asociadas.

Salvaguardas aprobadas:

1. Nunca se muestra la contraseña actual ni la anterior.
2. Se genera una contraseña temporal nueva y se muestra **una sola vez** al administrador autorizado.
3. Se exige el cambio de contraseña en el siguiente inicio de sesión.
4. Se revocan **todas** las sesiones activas de esa identidad en **todas** las empresas.
5. Se audita quién realizó el restablecimiento, sobre qué identidad y cuándo.
6. Se notifica el evento a las empresas afectadas y la auditoría correspondiente se hace visible a
   esas empresas.
7. No se afecta a otras personas que tengan el mismo nombre.

**Aclaración obligatoria.** La contraseña pertenece a la identidad global, no a la empresa. El
administrador de A que restablece la contraseña de Marta afecta su acceso en A, B y cualquier otra
empresa donde tenga membresía. Esto no afecta a otras personas llamadas Marta, porque son identidades
distintas. El propietario confirmó y ratificó este comportamiento y aceptó el riesgo residual C-1
(ver abajo). **No se cambia este diseño a contraseñas independientes por empresa.**

Esta facultad **no** autoriza a cambiar membresías, roles ni permisos de otras empresas.

*(Nota informativa de 2026-11-12, sin efecto normativo: además de D2-T7/D2-F1, la implementación de D2 tiene un bloqueo adicional
asociado al aprovisionamiento no autorizado; sus condiciones constan en el addendum de 2026-11-12 de
[ADR-0030](0030-authentication-foundation.md) y en el registro de pendientes. Cumplirlas no desbloquea automáticamente D2. Esta
nota no modifica D2, D2-T7, D2-F1, C-1 ni C-2.)*

**Permiso específico (C-2, `APPROVED` / `IMPLEMENTATION_PENDING`):**
`core.users.reset_global_password`.

- Exclusivo del rol Administrador. No se asigna a Supervisor, Vendedor ni Bodega.
- Se prohíbe **estructuralmente** el autorrestablecimiento: un administrador no puede restablecer su
  propia contraseña mediante este flujo, independientemente de los permisos que tenga.
- No se usan comparaciones de subconjuntos («superset») de permisos ni jerarquías implícitas. Es
  coherente con [ADR-0031](0031-role-assignment-escalation-prevention.md) §3 y
  [ADR-0034](0034-role-permission-self-escalation-prevention.md) §4, que no se alteran.
- Su alta en el catálogo, su concesión al Administrador (incluidas las empresas ya existentes) y sus
  pruebas **están pendientes**.

#### Diseño técnico de D2 — decisiones aprobadas (2026-11-11)

El propietario aprobó expresamente el 2026-11-11 las siete propuestas técnicas siguientes. Para no
confundirlas con la tabla «T1 a T11» de las observaciones técnicas, aquí se designan **D2-T1 a D2-T7**.
Estado de todas: **`APPROVED` — `IMPLEMENTATION_PENDING`**. **Nada de esto existe hoy en el repositorio**
(lectura estática, 2026-11-11): no hay `identities.session_version`, ni `credentials_changed_at`, ni
`identity_id` o versión en `auth_refresh_tokens`, ni versión en el JWT, ni flujo de restablecimiento,
contraseña temporal o cambio obligatorio (ver «Comportamiento actualmente implementado (verificado
estáticamente)», fila «Restablecimiento y revocación global»). Los nombres de columnas y de claims son **nombres propuestos**, no existentes y no
decididos de forma definitiva. Referencias: informe de auditoría estática de autenticación y sesiones (D2,
2026-11-11; se presentó en la conversación y **no** está persistido en el repositorio), hallazgos B1–B8 y
riesgos de concurrencia §7, más el código citado en cada fila.

El alcance funcional de D2 (puntos 1–7 de arriba, permiso `core.users.reset_global_password`, prohibición
de autorrestablecimiento, contraseña temporal mostrada una vez, cambio obligatorio en el siguiente inicio
de sesión, revocación en todas las empresas, sin afectar a otras identidades ni a roles, perfiles o estados
de otras membresías) **no cambia**.

| ID | Decisión aprobada | Evidencia actual | Pendiente de diseño |
| --- | --- | --- | --- |
| D2-T1 | `identities.session_version` (nombre propuesto) es la **fuente única de verdad** de la revocación global. Cada refresh token guarda la versión global vigente al emitirse; la renovación compara la versión almacenada con la actual de la identidad y **rechaza si no coinciden**. `credentials_changed_at` (nombre propuesto) es solo dato complementario de auditoría y compatibilidad, **nunca** el mecanismo principal. Se evalúa incorporar `identity_id` a `auth_refresh_tokens` para identificar al propietario del token y detectar reutilización a escala global | `14-identity.ts:31-57` (sin versión ni fecha de cambio); `12-auth.ts:20-35` (solo `tenantId` y `userId`); `refresh-tokens-platform.repository.ts:7-14,33-40` (sin `createdAt` ni versión) | Necesidad y forma de `identity_id` en el refresh (se evalúa, no se ha decidido). **Filas históricas:** hoy no hay `identity_id` ni versión en ellas y **no existe evidencia que fundamente una estrategia de backfill**; no se define aquí. Hecho verificado y no una decisión: `tenant_memberships` tiene `UNIQUE(user_id)` (`0028:38`), de modo que `(tenant_id, user_id)` identifica una sola membresía. Comportamiento de los tokens existentes al introducir la versión. Migración de datos (solo describir; una migración ya aplicada no se edita) |
| D2-T2 | Reactivar una **identidad** incrementa `identities.session_version` e invalida sus sesiones globalmente. Reactivar una **membresía** incrementa una versión propia de esa membresía (nombre propuesto `tenant_memberships.session_version`), que invalida solo las sesiones de esa empresa. La versión local no sustituye ni modifica la global. ~~Los tokens empresariales deben permitir comprobar **ambas** versiones.~~ *(Redacción histórica **sustituida** el 2026-11-11 por H-3: ya no son dos versiones sino tres, ver la anotación siguiente.)* Reactivar nunca devuelve validez a tokens anteriores. **[Anotación 2026-11-11 — H-3, `APROBADA — DISEÑO`]** Las versiones son tres, independientes, y cada una se incrementa en la transacción de su autoridad: **`gv`** (`identities.session_version`), **`mv`** (versión de `tenant_memberships`) y **`uv`** (versión de `users`). Los nombres de columna siguen siendo **propuestos** (no verificados; no existen en el esquema). **Deshabilitar y reactivar incrementan las versiones correspondientes** según el orden aprobado en H-3 (revocación: perfil tenant e `uv`, luego membresía y `mv`; reactivación: `mv` con la membresía aún desactivada, luego perfil e `uv`, luego activar la membresía; reactivación global de la identidad: estado y `gv` en una transacción de plataforma). **Atribución de las reglas:** (1) **H-3** define el modelo de tres versiones independientes y sus reglas de invalidación (incremento al deshabilitar y al reactivar); (2) **H-1** establece la protección frente al replay y el tratamiento del estado de la sesión: la invalidación efectiva de los access tokens ya emitidos depende de que los puntos de aceptación protegidos comprueben en vivo el estado de la sesión (`sid`), porque la revocación de una familia no los invalida por sí sola. El texto aprobado de H-1 se refiere además a «las versiones correspondientes», sin enumerarlas ni exigir expresamente las tres; (3) **H-3** aprueba el modelo de tres versiones independientes (`gv`, `mv`, `uv`), sus autoridades y sus reglas de invalidación, pero no establece por sí sola qué versiones debe comprobar cada punto de aceptación. **No se ha identificado una decisión aprobada que exija comprobar las tres versiones en cada punto de aceptación** (el bloque C exige, para la recuperación idempotente, comprobar identidad, membresía, versión global y versión local de membresía); por tanto, el **alcance exacto de la comprobación de versiones en los puntos de aceptación queda pendiente de definición** *[nota de vigencia 2026-11-12: el alcance de esa comprobación quedó aprobado como diseño en D-6; este texto histórico se conserva por trazabilidad]*; (4) **M17** se limita a la revalidación autoritativa del tenant (perfil, roles y permisos) después de la rotación ejecutada en el plano de plataforma. La **cobertura técnica** de estas comprobaciones en el código está **pendiente de verificación**: no se afirma que exista hoy y no se enumeran aquí los puntos de aceptación. Es una decisión de diseño: no está implementada | `auth.service.ts:293-305` (un refresh se deja sin revocar al fallar el estado y vuelve a funcionar al reactivar); `tenant.guard.ts:144-150` (solo compara estados) | Dónde se guarda la versión local en el refresh y los nombres de los claims (**sigue pendiente**); ~~si deshabilitar (no solo reactivar) incrementa alguna versión (hoy el estado se comprueba en vivo en cada petición)~~ *(punto **resuelto a nivel de diseño** por H-3 el 2026-11-11: deshabilitar y reactivar incrementan las versiones correspondientes; no implementado)* |
| D2-T3 | El token de selección de empresa incorpora la versión global de sesión y se **valida al canjearlo**; uno emitido antes de un restablecimiento global se rechaza. La duración corta del token **no** sustituye esta validación | `access-token-payload.ts:47-52` (sin versión); `auth.service.ts:255-258` (solo exige identidad `active`); TTL por defecto 300 s (`auth-config.ts:61`) | Nombre del claim; momento y fuente de la lectura de la versión al canjear |
| D2-T4 | No es obligatorio borrar físicamente las filas de refresh. La **comparación de versiones es el mecanismo efectivo** de revocación. Marcar filas como revocadas es solo medida complementaria de trazabilidad u operación; la seguridad **nunca** depende exclusivamente de ese marcado | `refresh-tokens.repository.ts:42-57` (revocación por fila y por `(tenant, usuario)`); `0013:29-31` (sin `DELETE` por diseño) | Si se marcan filas al restablecer y con qué alcance |
| D2-T5 | El actor del restablecimiento es un **administrador de empresa**, no un `platform_admin`; la auditoría distingue ambos tipos de actor. Se registran actor, identidad afectada, empresa de origen, fecha, resultado e identificador de correlación. Se genera un **registro aislado por cada empresa afectada**; cada empresa consulta solo el suyo y no conoce las demás membresías de la identidad. El registro global conserva el contexto necesario de la operación | **Modelo actual, distinto del aprobado:** `AuditLogService.record` exige una transacción de tenant y fija `actorType: 'user'` (`audit-log.service.ts:30-35`); `PlatformAuditLogService.record` fija `actorType: 'platform_admin'` y admite un solo `tenantId` opcional (`platform-audit-log.service.ts:40-53`); `audit_log` admite `'user'`, `'platform_admin'` y `'system'` (`02-core.ts:125`). **No existe** soporte de auditoría originada por un actor de tenant desde una operación de plataforma | Cómo se escribe el registro global y los de cada empresa sin transacción común; qué tipo de actor y qué forma de fila usa el registro global; cómo se consulta (no se encontró lectura de `audit_log` en `apps/api/src`); mecanismo de notificación (C-9) |
| D2-T6 | ~~La **reutilización confirmada** de un refresh ya consumido provoca la revocación global de la identidad propietaria mediante incremento de `identities.session_version`, y se registra el incidente de seguridad.~~ *(Redacción histórica, **sustituida** el 2026-11-11 por la definición siguiente.)* **[2026-11-11 — J-1 y H-1, `APROBADA — DISEÑO`]** Se entiende por **reutilización confirmada** (`REUSE_CONFIRMED`) **únicamente** la que cuente con **evidencia criptográfica verificable de incumplimiento de la vinculación de emisor**; solo con ella se revoca globalmente la identidad propietaria (incremento de `identities.session_version`, nombre propuesto) y se registra el incidente de seguridad. Un **replay bearer ambiguo** (`SUSPICIOUS_UNCONFIRMED` y toda presentación de un refresh token consumido sin recuperación idempotente válida) **no** es reutilización confirmada: se rechaza y se **revoca la familia de la sesión** (H-1), **sin** incremento global por sí solo y **sin** atribuir automáticamente la solicitud a un atacante. La definición histórica de «cinco condiciones» (bloque D) no basta por sí sola. La detección opera a escala de identidad, no solo `(tenant_id, user_id)`. Una reutilización confirmada **no** debe confundirse con dos solicitudes legítimas concurrentes que compiten por rotar el mismo token | `auth.service.ts:282-290` (la reutilización revoca solo `(tenant, usuario)`); `refresh-tokens.repository.ts:52-57` | Diseño técnico aprobado en «Diseño técnico aprobado de D2-F1» (clasificación `SUSPICIOUS_UNCONFIRMED` / `REUSE_CONFIRMED`, condiciones de confirmación, ventana idempotente); **implementación pendiente**. Siguen abiertas las decisiones de implementación listadas allí |
| D2-T7 | La **rotación atómica es prerrequisito de implementación de D2.** Exactamente una solicitud puede consumir un refresh token; dos solicitudes concurrentes no pueden emitir dos sesiones válidas a partir del mismo token. La reclamación del token es atómica y condicional a que siga vigente y no esté revocado | **No cumplido hoy:** `auth.service.ts:277` busca el token fuera de transacción y `:307-327` lo revoca y emite uno nuevo; `refresh-tokens.repository.ts:42-47` revoca sin condición `revoked_at IS NULL` ni bloqueo de fila | Diseño técnico aprobado en «Diseño técnico aprobado de D2-F1» (`rotation_request_id`, un solo ganador, atomicidad con registro idempotente cifrado); **implementación pendiente**; frontera de base de datos del registro y forma de la reclamación sin decidir |

**Hallazgo técnico independiente D2-F1 — doble uso concurrente del refresh token (`OPEN`).** Con la lectura
estática, dos solicitudes simultáneas con el mismo refresh pueden superar la comprobación y emitir cada una
una sesión nueva (ver las referencias de D2-T7). Es un defecto de la rotación actual, **independiente** de
D2, y se vincula a D2 como **bloqueo y prerrequisito** (D2-T7). **No está corregido ni probado.** Su diseño
técnico está aprobado (ver «Diseño técnico aprobado de D2-F1»); el defecto sigue `OPEN` hasta su corrección
y sus pruebas.

##### Consistencia y concurrencia de D2

1. La actualización de la contraseña, el incremento de la versión global, la activación del cambio
   obligatorio y la auditoría global deben ser **atómicos en la conexión de plataforma** (`app_platform` en el estado
   actual documentado; en la arquitectura objetivo, la conexión del plano de plataforma del servicio correspondiente,
   con roles y credenciales separados por servicio: K9/J-3).
2. La conexión de plataforma (hoy `app_platform`; en el diseño objetivo, la del servicio correspondiente, K9/J-3) y
   `app_tenant` **no comparten transacción**; no se asume atomicidad entre ambas.
3. La auditoría y la notificación por empresa necesitan **consistencia recuperable, idempotencia y un
   mecanismo de reparación**.
4. Un fallo de notificación **no revierte** el cambio de contraseña ya confirmado.
5. La lectura de versiones durante el refresh debe tener una **semántica de concurrencia definida**: una
   solicitud que emita tokens con una versión obsoleta **no puede producir una sesión utilizable** después
   de un restablecimiento confirmado (la lectura del refresh y su emisión usan conexiones distintas, hoy
   `auth.service.ts:299` frente a `:307`).
6. La rotación atómica (D2-T7) y la detección de reutilización (D2-T6) se diseñan **juntas**, para evitar
   revocaciones globales falsas causadas por carreras legítimas.

##### Diseño técnico aprobado de D2-F1 — rotación atómica e idempotente del refresh token

**Estado:** requisitos técnicos y arquitectura A **aprobados** por el propietario (bloques A a G y
«Arquitectura A aprobada», más abajo); **consolidación documental** realizada en este apartado;
**D2-F1 sigue `OPEN`** con el **diseño detallado pendiente de completar**; **implementación pendiente de
autorización**, **migraciones no autorizadas** y pruebas de implementación pendientes
(`APPROVED` — `IMPLEMENTATION_PENDING`). **D2 no está completado y
FASE 19 no está completa.** Este apartado desarrolla D2-T6 y D2-T7 y los vincula al hallazgo D2-F1; no
sustituye ni modifica D2-T1 a D2-T5. **Evidencia actual (lectura estática, 2026-11-11):** no existe nada de
lo descrito aquí. La búsqueda de `createCipheriv`, `aes-256-gcm`, KMS, `rotation_request_id`, Web Locks y
`BroadcastChannel` en `apps/` no dio resultados, y la rotación vigente no es atómica (D2-F1,
`auth.service.ts:277,307-327`; `refresh-tokens.repository.ts:42-47`). Los nombres técnicos
(`rotation_request_id` y los de tablas o columnas que surjan) son nombres propuestos, no existentes.

**Arquitectura A aprobada — `app_platform` como autoridad transaccional de la renovación de sesiones.**
El propietario aprobó expresamente la alternativa A durante la revisión de D2-F1 (la fecha de esta
aprobación no consta en el material recibido y no se consigna). Alcance aprobado:

- Los refresh tokens se administran en `app_platform`; los registros de idempotencia se almacenan en
  `app_platform`.
- La identidad y la membresía se validan contra sus registros autoritativos en `app_platform`.
- La rotación usa **una única transacción PostgreSQL dentro del plano de plataforma** (en este apartado
  «`app_platform`» designa el plano lógico de autoridad, **no** una credencial compartida por todos los servicios;
  ver K9/J-3 en «Consolidación…»), que garantiza
  conjuntamente el consumo del refresh token de origen, la creación del token sustituto, el registro
  idempotente y la persistencia del resultado principal de la operación.
- `app_tenant` conserva los perfiles locales, los roles y los permisos de empresa; **no** es la autoridad de
  renovación.
- **No se asumen transacciones distribuidas** entre `app_platform` y `app_tenant`. La auditoría secundaria
  que deba propagarse entre bases usa mecanismos **durables, recuperables e idempotentes**.
- Se conservan las garantías de revocación global y local; la renovación **nunca** puede restaurar una
  sesión revocada.

Esta decisión es de **arquitectura y persistencia**. **No** aprueba el esquema de tablas, índices,
restricciones, privilegios ni el código. **Evidencia actual (no cambia por esta decisión):** hoy
`auth_refresh_tokens` es una tabla de tenant con RLS (`12-auth.ts:20-48`; `app_platform` solo tiene
`SELECT`, `0013:37`) y la rotación se ejecuta en la transacción del tenant (`auth.service.ts:307-327`).
La arquitectura A implica que esa autoridad pasa a `app_platform`; **cómo** (tabla existente, tabla nueva,
transición) sigue sin decidir, ver «Propuestas de diseño detallado no aprobadas».

**Aclaración (K9, J-3, 2026-11-11).** Las menciones a `app_platform` de la «Arquitectura A aprobada»
designan el **plano lógico de autoridad de plataforma**. La decisión aprobada es separar los roles
PostgreSQL por servicio (un rol propio para el servicio de autenticación, otro para el Cleanup Worker, un
lector específico para el Import Worker), con credenciales, conexiones y pools separados, y **no** usar
`app_platform` como credencial compartida. Es una decisión **de diseño**: no existen esos roles ni sus grants, y
sus nombres y privilegios exactos quedan pendientes (ver «Consolidación…»). La exclusividad del rol del servicio de
autenticación se refiere a las operaciones de autenticación, emisión, rotación, revocación lógica y gestión ordinaria
de sesiones; **no** impide el mantenimiento y la purga física asignados al Cleanup Worker (M8, M13). Esa purga física
se limita a los registros y familias que cumplan los criterios de elegibilidad aprobados en M8/M13: la purga del
ciphertext y la eliminación posterior de familias son **etapas distintas**, y eliminar una familia exige que se hayan
cumplido las condiciones de expiración y margen aplicables y que no se trate de una familia activa. No constituye
emisión, rotación ni revocación lógica de sesiones, y el Cleanup Worker no modifica versiones de seguridad. Los plazos
definitivos y la retención forense estaban pendientes (M11) en la fecha de este texto y quedaron **aprobados como diseño el 2026-11-12** (ver «Decisión D-3»); los grants exactos siguen pendientes (M9) y no se
describen como implementados ni aprobados.

**A. Rotación atómica e idempotencia**

- Cada renovación lógica usa un `rotation_request_id` UUID aleatorio. Los reintentos de la **misma**
  operación reutilizan el mismo identificador; una renovación nueva usa otro.
- El identificador queda vinculado a la identidad y al token de origen. El mismo identificador **no puede
  reutilizarse con datos diferentes**.
- Un token de origen solo puede tener **una rotación exitosa**: debe haber un único ganador.
- La operación es **atómica**: el consumo del token anterior, la creación del nuevo refresh token y el
  registro idempotente se confirman o se revierten **conjuntamente**.
- La **base de datos es la autoridad final** frente a la concurrencia.

**B. Registro idempotente y respuesta cifrada**

- Se mantiene un registro técnico de idempotencia vinculado a `rotation_request_id`, identidad y token de
  origen.
- El access token, el refresh token y el `csrf_token` resultantes (H-2, 2026-11-11) se cifran **conjuntamente**; **no** se guardan en texto
  plano en el registro. Cifrado autenticado con AAD vinculado a identidad, token de origen, operación y
  propósito. **Recomendación, pendiente de confirmación (no aprobada):** precisar explícitamente
  `rotation_request_id` entre los elementos del AAD.
- Un reintento válido recupera la **respuesta original** sin otra rotación.
- **Ventana de recuperación: 2 minutos.** **Margen operativo inicial para purgar el contenido cifrado: 5
  minutos, provisional (J-2, 2026-11-11; sustituye la redacción original «Retención máxima del contenido
  cifrado: 5 minutos»; no es retención forense).** Pasados
  los 2 minutos no se permite recuperar la respuesta; pasados los 5 minutos el contenido cifrado se elimina
  o queda irrecuperable. **La seguridad no depende de la puntualidad de la limpieza física.**

**C. Revocación durante la ventana idempotente.** Antes de devolver una respuesta cifrada ya generada,
**incluso dentro de los 2 minutos**, se comprueba:

1. identidad activa;
2. membresía activa;
3. `identities.session_version` sin cambios;
4. versión local de membresía sin cambios (D2-T2).

Si alguna falla: **no** se devuelve la respuesta y el registro idempotente se invalida o se hace
irrecuperable. Si el estado no puede comprobarse por un fallo de infraestructura, se **falla de forma
segura**, se registra un **error operativo** (no una reutilización sospechosa ni confirmada). **Una respuesta
idempotente nunca puede restaurar una sesión revocada.**

**D. Clasificación de reutilización**

| Clasificación | Efecto |
| --- | --- |
| `SUSPICIOUS_UNCONFIRMED` | Rechazar y **revocar la familia de la sesión** (H-1, M15; ver «Consolidación…», más abajo). Es una clasificación descriptiva de una presentación anómala: **no** atribuye la solicitud a un atacante y **no** incrementa por sí sola `session_version` (J-1). *Texto original sustituido (2026-11-11): «Rechazar y registrar. No incrementa automáticamente `session_version`».* |
| `REUSE_CONFIRMED` | **Reservado (J-1, 2026-11-11):** solo con evidencia criptográfica **verificable** de incumplimiento de una vinculación de emisor. Con ella: rechazar, auditar el incidente e **incrementar la versión global** de sesión de la identidad (D2-T6). **No** se activa por un replay bearer ambiguo ni por una coincidencia de estados |

Para confirmar reutilización deben cumplirse **todas** estas condiciones: (1) el token original fue
consumido correctamente; (2) la operación original terminó y quedó registrada de forma duradera; (3) no
existe un reintento idempotente válido; (4) la nueva solicitud no puede explicarse por una operación
concurrente legítima registrada; (5) el token está vinculado inequívocamente a una identidad global. IP,
navegador y User-Agent **no** son evidencia suficiente por sí solos. Los fallos de infraestructura, de base
de datos o de KMS **no** se clasifican automáticamente como reutilización confirmada.

> **Actualización (J-1, 2026-11-11).** Las cinco condiciones anteriores describen hechos de **estado** que un
> replay bearer ambiguo puede cumplir sin que se demuestre quién realizó la solicitud. Por sí solas **no
> bastan** para activar `REUSE_CONFIRMED` ni el incremento global de `session_version`: ese resultado exige
> además la evidencia criptográfica verificable indicada en la tabla. Un replay ambiguo se trata conforme a H-1
> (rechazo y revocación de la familia). La redacción original se conserva arriba por trazabilidad.

**E. Coordinación entre pestañas (cliente)**

- Una sola renovación activa por sesión; las demás pestañas esperan el resultado. Si se pierde la respuesta,
  se reutiliza el mismo `rotation_request_id`.
- **Web Locks API** para la exclusión y **BroadcastChannel** para la notificación. Si Web Locks no está
  disponible, **no** se sustituye por `localStorage` como mecanismo de seguridad. Si BroadcastChannel no está
  disponible, las pestañas verifican el estado de autenticación y **no asumen** que otra completó la
  renovación. Si faltan ambos, la protección del servidor y de la base de datos sigue siendo obligatoria.
- La coordinación del navegador es una **optimización, nunca la garantía definitiva.**
- Evidencia documental (no verificada en el código del frontend): CLAUDE.md describe para FASE 16 un
  `POST /auth/refresh` de vuelo único deduplicado entre llamadas concurrentes; no describe coordinación
  entre pestañas.

**F. Gestión criptográfica**

- AES-256-GCM, con **nonce único por cifrado**. Se guardan identificador de clave, nonce, texto cifrado y
  etiqueta de autenticación.
- Gestor de secretos o **KMS administrado**; las claves quedan **fuera** de PostgreSQL, del repositorio, de
  los logs y de los archivos versionados. Acceso exclusivo del servicio de autenticación con mínimo
  privilegio.
- Una clave **activa** para cifrados nuevos. Las anteriores pasan a **solo descifrado** mientras existan
  registros idempotentes vigentes que dependan de ellas, y se retiran cuando esos registros hayan expirado y
  sean irrecuperables. La rotación de claves no invalida anticipadamente registros vigentes ni permite
  recuperar registros vencidos.
- Clave **no disponible en la operación inicial:** se revierte la transacción **sin consumir** el token de
  origen. Clave no disponible en un **reintento:** error operativo temporal, el registro se conserva hasta su
  vencimiento y **no** se incrementa `session_version`.

**G. Auditoría y limpieza.** Se registran, con correlación: creación y recuperación de respuestas
idempotentes; expiración e invalidación; rechazos y clasificación de reutilización; creación, rotación,
indisponibilidad y retiro de claves; errores operativos relevantes. **Nunca** se registran claves, tokens ni
respuestas descifradas. La limpieza física **no determina** la validez de una respuesta: un registro vencido
no puede recuperarse aunque siga almacenado, y no se elimina información necesaria para la auditoría de
seguridad.

**Coherencia con D2-T1 a D2-T5 (sin cambios):** `identities.session_version` sigue siendo la fuente global
y `credentials_changed_at` solo un dato complementario; la reactivación global incrementa la versión global
y la de membresía la local; los tokens de selección incluyen y validan la versión global; no se exige borrado
físico de sesiones; la auditoría tiene actor administrador de empresa, un registro por empresa afectada y
correlation ID; no se asumen transacciones distribuidas entre plataforma y tenant; la reutilización
confirmada invalida globalmente las sesiones de la identidad; la rotación atómica es requisito previo de D2.

**Decisiones de implementación todavía abiertas (no se resuelven aquí):**

- **Frontera de base de datos del registro idempotente: resuelta a nivel de arquitectura** por la
  «Arquitectura A aprobada» (refresh tokens y registro idempotente en el plano de plataforma —aquí `app_platform`
  designa el plano lógico de autoridad, no una credencial compartida: K9/J-3—, una sola transacción).
  Queda sin decidir su realización física (tablas, nombres, restricciones, privilegios, RLS o funciones
  restringidas), ver «Propuestas de diseño detallado no aprobadas».
- Forma concreta del registro (tabla, columnas, restricciones de unicidad, índices) y de la reclamación
  atómica; qué datos exactos componen «datos diferentes» para rechazar la reutilización del identificador.
- **Resuelto a nivel de diseño (J-4, 2026-11-11):** el cliente genera `rotation_request_id` y viaja en el
  encabezado HTTP `X-Rotation-Request-Id` (ver «Consolidación…»). *Texto original: «Cómo viaja
  `rotation_request_id` en el contrato de la API y quién lo genera en el cliente».*
- Si la ventana de recuperación de 2 minutos y el margen operativo provisional de 5 minutos (J-2) son configurables;
  mecanismo de limpieza física y su cadencia (M8/M13).
- Producto de KMS o gestor de secretos, identificadores de clave, política y calendario de rotación,
  permisos concretos de la identidad de servicio.
- Cómo se persiste «la operación original terminó y quedó registrada de forma duradera» (condición D.2) y
  cómo se evalúa «operación concurrente legítima registrada» (condición D.4).
- Nombres y estructura de los eventos de auditoría de G, y la política de retención de auditoría.
- **Principios resueltos (J-4, 2026-11-11); detalle de migración de datos pendiente:** tratamiento de los refresh
  tokens existentes al introducir `rotation_request_id` y las versiones (ver «Consolidación…»). *Texto original:
  «Tratamiento de los refresh tokens existentes al introducir `rotation_request_id` y las versiones».*

##### Propuestas de diseño detallado no aprobadas (pendientes de revisión del propietario)

Los puntos siguientes son **propuestas o temas abiertos**; **no son decisiones aprobadas** y no se han
convertido en tales:

1. Modelo físico concreto de tablas para sesiones, refresh tokens e idempotencia.
2. Nombres definitivos de tablas y columnas.
3. Restricciones únicas, índices y claves foráneas.
4. Orden definitivo de bloqueos entre identidad, membresía, sesión, token y registro idempotente.
5. Estrategia exacta para preparar tokens candidatos y el cifrado antes del commit.
6. Política exacta de RLS y elección entre políticas ordinarias o funciones restringidas de base de datos.
7. Privilegios específicos del servicio de autenticación, de limpieza y de auditoría.
8. Tratamiento de sesiones y refresh tokens existentes y estrategia de transición.
9. Esquema final de auditoría y retención.
10. Política definitiva de limpieza y expiración.
11. Definición exacta del fingerprint de la solicitud.
12. Detalles de concurrencia y clasificación de solicitudes simultáneas.
13. Producto KMS, identificadores de claves y procedimiento operativo de rotación.

**Actualización (2026-11-11):** de las cuatro preguntas de revisión que siguen, la (a) queda **resuelta en
sentido contrario** (se aprueban varias sesiones simultáneas por identidad y membresía, cada una con su propia
cadena de refresh tokens), la (b) queda **aprobada como diseño**, la (d) queda **aprobada como diseño** mediante
K9 (el servicio de autenticación es el único rol de aplicación autorizado para las operaciones de autenticación,
emisión, rotación, revocación lógica y gestión ordinaria de sesiones —no para el mantenimiento y la purga física,
que corresponden al Cleanup Worker—,
sujeto a la validación futura del esquema) y la (c) se rige por J-1. El texto original se conserva a continuación
por trazabilidad: «Tampoco están aprobadas las cuatro preguntas de revisión planteadas al final del diseño: (a) una sesión por
identidad y membresía; (b) revocar todas las sesiones de una identidad dentro de una empresa al revocar su
membresía; (c) el incremento global de `session_version` ante reutilización confirmada **como detalle de
este diseño**, y (d) el servicio de autenticación como único servicio con privilegios de modificación sobre
sesiones y refresh tokens.»

**Distinción para (c):** el incremento global de `session_version` ante una reutilización **confirmada**
**sí es una decisión ya aprobada** (D2-T6, bloque D); lo que **no** está aprobado son los detalles
adicionales de su diseño incluidos en esa pregunta de revisión.

##### Aprobado frente a pendiente de diseño

- **Aprobado** (`APPROVED` — `IMPLEMENTATION_PENDING`): D2-T1 a D2-T7 tal como figuran en la tabla; los
  requisitos técnicos de D2-F1 (bloques A a G); y la **arquitectura A** (`app_platform` —plano lógico de autoridad de
  plataforma, no una credencial compartida: K9/J-3— como autoridad
  transaccional de renovación).
- **Pendiente de diseño** (no se decide aquí ni se inventa mecanismo definitivo): todo lo listado en
  «Propuestas de diseño detallado no aprobadas»; además, forma y backfill de `identity_id`; nombres de
  columnas y claims; semántica exacta de lectura de versiones; escritura, consulta y notificación de la
  auditoría por empresa; TTL y almacenamiento de la contraseña temporal.
- **Estado:** arquitectura A **aprobada**; D2-F1 **`OPEN`**; D2 **no completado**; FASE 19 **no completa**;
  implementación **pendiente de autorización**; migraciones **no autorizadas**; pruebas de implementación
  **pendientes**.

##### Consolidación documental de las decisiones J-1 a J-5 y de las decisiones de diseño asociadas (2026-11-11)

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

**Estado y origen.** Todas las decisiones de este apartado constan como **`APROBADA — DISEÑO`**, con fecha
**2026-11-11**, según lo comunicado por el propietario en la sesión de trabajo de esa fecha. Los informes de
revisión que las precedieron (R9, R10 y anteriores) se presentaron en la conversación y **no están persistidos en
el repositorio**. **Ninguna está implementada** (`IMPLEMENTATION_PENDING`). Los nombres de roles y de columnas que
se citan son **conceptuales**: no se afirma que existan ni se fijan como definitivos. Una búsqueda documental
(2026-11-11) no encontró en el repositorio `app_auth`, `app_auth_cleanup` ni `X-Rotation-Request-Id`.
**K3 y K8 no se cierran por esta consolidación; D2-F1 sigue `OPEN`.** Esta consolidación documental no
modifica código, migraciones ni configuración.

**Decisiones nuevas (J-1 a J-5)**

| ID | Estado · fecha | Alcance | Restricciones | Dependencias y pendientes asociados | Referencias |
| --- | --- | --- | --- | --- | --- |
| **J-1** Evidencia criptográfica para `REUSE_CONFIRMED` | `APROBADA — DISEÑO` · 2026-11-11 | `REUSE_CONFIRMED` queda reservado a evidencia criptográfica **verificable** de incumplimiento de una vinculación de emisor. Un replay bearer ambiguo **no** demuestra quién realizó la solicitud, **no** se atribuye automáticamente a un atacante y **no** incrementa por sí solo `gv`. Se trata conforme a H-1: revoca la familia de la sesión. La evidencia debe distinguirse de una simple coincidencia de estados o de un conflicto técnico | H-1 se mantiene: cualquier presentación de un refresh token consumido sin recuperación idempotente válida revoca su familia. La revocación de la familia **no** invalida por sí sola los access tokens ya emitidos: mientras no exista validación activa del estado de la sesión (`sid`) en los puntos de aceptación protegidos (y de las versiones correspondientes, cuyo alcance exacto está pendiente de definición *[nota de vigencia 2026-11-12: aprobado como diseño en D-6]*), un access token sigue aceptándose hasta su expiración. No se modifican access tokens por revocar una familia | El mecanismo concreto de prueba de posesión no está decidido ni existe. La validación de aceptación del estado de la sesión (`sid`, H-1) no existe hoy; el alcance exacto de la comprobación de versiones por punto de aceptación (modelo en H-3) está pendiente de definición y su cobertura técnica, de verificación. Detalle de D2-T6 | Tabla de clasificación (bloque D), D2-T6, H-1, H-3, M15; [pending-register.md](../roadmap/pending-register.md), sección J |
| **J-2** Margen operativo de ciphertext | `APROBADA — DISEÑO` · 2026-11-11 | Se distinguen: ventana de recuperación idempotente de **2 minutos**; margen operativo inicial de **5 minutos, provisional**, para purgar el ciphertext. La respuesta cifrada de recuperación contiene access token, refresh token y `csrf_token` (H-2) | Los 5 minutos **requieren validación técnica**. **No** son retención forense y **no** representan la retención máxima de hashes, linaje, metadatos de idempotencia ni eventos de seguridad. Sustituyen la redacción «retención máxima del contenido cifrado: 5 minutos» del bloque B | M11 (retención forense) y M13 etapa 2 siguen pendientes; los 5 minutos **no** resuelven M11; M9 | Bloque B, H-2, M13; pending-register J |
| **J-3** Roles PostgreSQL por servicio | `APROBADA — DISEÑO` · 2026-11-11 | Catálogo **conceptual** de roles por servicio (tabla siguiente). Credenciales, conexiones y pools separados. El plano lógico de plataforma sigue siendo la autoridad, sin credenciales compartidas entre servicios | Roles de ejecución **no propietarios** de objetos. No se conceden `BYPASSRLS`, `SUPERUSER`, `CREATEROLE` ni otros privilegios elevados por conveniencia. El rol del servicio de autenticación (`app_auth`, conceptual) será el **único rol de aplicación** autorizado para las operaciones de **autenticación, emisión, rotación, revocación lógica y gestión ordinaria de sesiones**, **sujeto a la futura validación del esquema**. Esa exclusividad se refiere a esas operaciones: **no** impide las operaciones de mantenimiento y **purga física** aprobadas (M8, M13) expresamente asignadas al Cleanup Worker (`app_auth_cleanup`, conceptual), limitada a los registros y familias que cumplan los criterios de elegibilidad aprobados en M8/M13 (la purga del ciphertext y la eliminación posterior de familias son etapas distintas; eliminar una familia exige que se hayan cumplido las condiciones de expiración y margen aplicables y que no se trate de una familia activa; los plazos definitivos y la retención forense siguen pendientes de M11 *[nota de vigencia 2026-11-12: M11 quedó aprobado como diseño en D-3]*); esas operaciones **no** constituyen emisión de tokens, rotación ni revocación lógica de sesiones, y el Cleanup Worker **no** modifica versiones de seguridad. No se definen grants exactos, no se describe ningún privilegio como existente ni se inventan permisos: M9 sigue pendiente. La verificación del rol efectivo en tiempo de ejecución es un **requisito documental y técnico pendiente** | **Grants exactos por tabla y columna: pendientes** de la revisión del esquema y de su validación en PostgreSQL (M9). Pendiente documentalmente el requisito de privilegios del reclamo `SELECT … FOR UPDATE SKIP LOCKED` en PostgreSQL 16 (la documentación general de PostgreSQL indica que los bloqueos de fila exigen, además de `SELECT`, privilegio `UPDATE` sobre al menos una columna; **no verificado en este proyecto**: no se concede ningún permiso adicional por suposición). K3 (propiedad, ACL, verificación en ejecución) | K9, C-4, M3, M8, M9; ADR-0029, ADR-0033; `database.md` (§Database roles) |
| **J-4** Transporte del RID y tokens heredados | `APROBADA — DISEÑO` · 2026-11-11 | El cliente genera un UUID aleatorio por cada operación lógica de refresh y lo envía en el encabezado HTTP `X-Rotation-Request-Id`. Los reintentos de la misma operación reutilizan el mismo RID **y el mismo refresh token de origen**; una operación lógica nueva exige un RID nuevo. **Transición de tokens heredados:** se migran únicamente los refresh tokens cuya identidad, membresía, estado y vinculación puedan verificarse sin ambigüedad; se crean cadenas de sesión independientes para las sesiones heredadas verificables; los que no puedan verificarse se invalidan y se exige nueva autenticación cuando corresponda | El RID **no** es una credencial y **no** sustituye la validación del refresh token. **No** se aceptan rotaciones nuevas sin RID y el servidor **no** genera uno silenciosamente (M12). No se conserva indefinidamente un protocolo heredado que permita rotaciones sin RID. No se asume que los registros históricos contengan los datos necesarios para migrar (hoy `auth_refresh_tokens` no tiene `identity_id` ni versión, ver D2-T1). Se mantienen las sesiones simultáneas por identidad y membresía con cadenas independientes (D2-F1) | Detalle y plazo de la migración de datos: pendientes (sin estrategia de backfill aprobada). Coordinación entre pestañas: H-5 sigue pendiente *[nota de vigencia 2026-11-12: H-5 aprobada como diseño en D-7; la designación de la pestaña líder sigue pendiente de diseño]* | Bloque A, M12, D2-T1, D2-F1 |
| **J-5** PostgreSQL gestionada | `APROBADA — DISEÑO` · 2026-11-11 | PostgreSQL **gestionada** es el modelo **previsto** para producción. Docker Compose con PostgreSQL es andamiaje local o de desarrollo, **no** la arquitectura objetivo de producción. ADR-0013, `environments.md`, `database.md` y `docker.md` deben expresarlo sin contradicciones | **No** se afirma que exista un proveedor seleccionado ni que staging o producción estén desplegados (siguen «no configurados»). Selección del proveedor, configuración, credenciales, copias, restauración y despliegue: **pendientes de evidencia** | J-8 (versión de PostgreSQL objetivo y orden de despliegue); K3 | [ADR-0013](0013-docker-deployment.md) (anexo), `environments.md`, `docker.md`, `database.md` |

**Catálogo conceptual de roles (J-3).** Nombres **conceptuales**; ninguno de los nuevos existe.

| Servicio | Rol conceptual |
| --- | --- |
| API tenant | `app_tenant` |
| Autenticación | `app_auth` (nombre conceptual; no existe): autoridad de las operaciones de autenticación, emisión, rotación, **revocación lógica** y gestión ordinaria de sesiones |
| Import Worker | `app_import_worker` y un lector de plataforma específico (sin nombre asignado; no existe) |
| Cleanup Worker | `app_auth_cleanup` (nombre conceptual; no existe): autoridad **limitada** a las operaciones de mantenimiento y **purga física** aprobadas (M8, M13), limitada a los registros y familias que cumplan los criterios de elegibilidad aprobados en M8/M13 (ciphertext y familias son etapas distintas; una familia solo se elimina cumplidas las condiciones de expiración y margen aplicables y si no es una familia activa; plazos definitivos y retención forense: M11 pendiente *[nota de vigencia 2026-11-12: M11 aprobado como diseño en D-3]*); esas operaciones **no** constituyen emisión de tokens, rotación ni revocación lógica de sesiones, y este rol **no** modifica versiones de seguridad. Sus grants exactos siguen pendientes (M9); no se describe ningún privilegio como existente ni como aprobado |
| Public Resolver | `app_public_resolver` |
| Event Processor | `app_event_processor` |
| Migraciones | `app_migrator` |

**Reglas que se conservan sin cambios (APROBADA — DISEÑO, 2026-11-11)**

| ID | Contenido | Relación con el texto anterior |
| --- | --- | --- |
| H-1 | Toda presentación de un refresh token consumido sin recuperación idempotente válida revoca la familia de sesión. Incluye `ROTATION_CONFLICT`, `SUSPICIOUS_UNCONFIRMED`, el mismo `rotation_request_id` fuera de la ventana y el replay sin recuperación válida. Se aceptan falsos positivos (carreras, reintentos tardíos, perfiles clonados). Un bearer no demuestra quién hizo el replay | Sustituye la redacción «rechazar y registrar» de `SUSPICIOUS_UNCONFIRMED` (bloque D) |
| H-2 | Ciphertext AES-256-GCM con nonce único y AAD que vincule identidad, token de origen, operación y propósito; contiene access token, refresh token y `csrf_token`; el mismo RID recuperable devuelve exactamente los mismos tres valores; nada en texto plano; los errores no escriben ni borran cookies | Amplía el bloque B (que solo citaba access y refresh). Las pruebas reales de concurrencia y de orden de respuestas en navegador siguen pendientes |
| H-3 | `gv` (`identities`), `mv` (`tenant_memberships`) y `uv` (`users`), cada una incrementada en la transacción de su autoridad. **Revocación:** (1) desactivar el perfil tenant e incrementar `uv`; (2) desactivar la membresía e incrementar `mv`. **Reactivación:** (1) incrementar `mv` manteniendo la membresía desactivada; (2) activar el perfil e incrementar `uv`; (3) activar la membresía. **Revocación global:** estado de la identidad y `gv` en una transacción de plataforma. Falla cerrada; no se asume una transacción distribuida | Concreta D2-T2 y resuelve su punto abierto «si deshabilitar también incrementa»; añade `uv`, que el bloque C no mencionaba. Los nombres de columna siguen siendo propuestos |
| H-6 | `pepper_version` como puerta de esquema, sin `DEFAULT` y `NOT NULL` tras la transición; peppers antiguos deshabilitados salvo necesidad forense concreta; doble aceptación temporal de invitaciones durante la transición, como preferencia | Sustituye el pepper único compartido (`JWT_REFRESH_SECRET`) citado en ADR-0030 y ADR-0036 |
| K9 | Roles PostgreSQL separados por servicio, con el plano lógico de plataforma como autoridad; sin credencial compartida; la separación de roles no sustituye la separación de procesos y responsabilidades | Aclara «Arquitectura A» (ver su aclaración) |
| C-4 | El Import Worker dispone de un rol propio de **solo lectura**, con acceso mínimo a identidad, membresía, perfil y estado del tenant; privilegios por columna cuando corresponda; sin información personal innecesaria; sin sesiones, refresh tokens ni credenciales; sin escritura; sin `BYPASSRLS`. Ante indisponibilidad de la autoridad: **pausar y permitir reanudar**; la indisponibilidad **no** se interpreta como autorización | Los grants exactos **no** están aprobados |
| M3 | `gv`, `mv` y `uv` nunca disminuyen; `consumed_at` y `revoked_at` no vuelven a NULL; toda transición que invalide sesiones incrementa su versión; protección en la base de datos (disparadores u otro mecanismo equivalente aprobado) y separación entre propietarios de objetos y roles de aplicación, que no pueden desactivar las protecciones | Límite documentado: no protege frente al propietario ni a un superusuario; el orden entre autoridades de H-3 lo garantiza la saga (M16), no la base de datos. Su compatibilidad con K3 depende de la propiedad real de los objetos (K3 pendiente) |
| M8 | Cleanup Worker independiente; reclama por lotes con `FOR UPDATE SKIP LOCKED`; transacción por sesión o unidad de trabajo; no participa en autenticación ni renovación; no modifica versiones globales ni de membresía; purga controlada y auditable; sin privilegios excesivos | Resuelve parcialmente el punto abierto de «mecanismo de limpieza física»; M9 pendiente |
| M10 | Operaciones idempotentes, reintentos seguros, fallos parciales recuperables; no se confirma una purga incompleta; no se asume que un lote completo terminó cuando falla una transacción | — |
| M12 | `rotation_request_id`: UUID aleatorio generado por el cliente; obligatorio en toda rotación nueva; el mismo intento lógico lo reutiliza; vinculado a identidad, token de origen y operación; no reutilizable con otros datos; su ausencia se rechaza; el servidor no genera uno | Concreta el bloque A (que no lo hacía obligatorio) |
| M13 | Purga en dos etapas: (1) eliminar el ciphertext tras la ventana de recuperación y un margen operativo (J-2); (2) eliminar la familia cuando todos sus tokens expiraron y se cumplió el margen forense **aprobado** (M11, pendiente en la fecha de esta fila; **aprobado como diseño el 2026-11-12: F = 90 días tras expirar el último token de la familia, ver «Decisión D-3»**), respetando las restricciones referenciales; la purga se registra con un evento durable y atómico o un mecanismo equivalente | Los 5 minutos son una propuesta inicial de margen operativo, no un plazo forense |
| M15 | ADR-0043 debe reflejar H-1 | Realizado documentalmente en este ADR (2026-11-11), sin implementación |
| M16 | Saga durable e idempotente para las operaciones parciales de H-3: estados explícitos, identificador de correlación, reintentos seguros, recuperación desde el último estado confirmado, fallo cerrado, **sin reactivar automáticamente por indisponibilidad**; respeta exactamente el orden de H-3 | Cierra a nivel de diseño la «recuperación durable de operaciones parciales» de H-3; la realización física no está definida |
| M17 | La rotación ocurre en plataforma; perfil, roles y permisos se consultan desde tenant; cada punto de aceptación comprueba el estado autoritativo; no se usa información almacenada previamente como autorización suficiente; si la autoridad no está disponible se rechaza o se pausa según el tipo de operación; no se asume una transacción distribuida | Su objeto es la revalidación autoritativa del tenant (perfil, roles y permisos) tras la rotación ejecutada en el plano de plataforma. **No** enumera `gv`, `mv`, `uv` ni `sid`: el estado de la sesión en los puntos de aceptación se rige por H-1 y el modelo de versiones por H-3; el alcance exacto de la comprobación de versiones en cada punto de aceptación está pendiente de definición y su cobertura técnica, de verificación *[nota de vigencia 2026-11-12: el alcance quedó aprobado como diseño en D-6; la cobertura técnica sigue sin verificar]*; nada de ello es alcance de M17 (se retira la redacción anterior «amplía la comprobación del bloque C») |

**Relación con el texto anterior de este ADR (sin borrarlo):**
- Bloque D: las filas de `SUSPICIOUS_UNCONFIRMED` y `REUSE_CONFIRMED` se corrigieron en línea; el texto original
  figura en cursiva o en la nota de actualización.
- Bloque B: los 5 minutos pasan de «retención máxima» a «margen operativo inicial, provisional» (J-2); el contenido
  cifrado incluye `csrf_token` (H-2).
- «Arquitectura A aprobada»: `app_platform` designa el plano lógico, no una credencial compartida (K9, J-3).
- Cuatro preguntas de revisión: ver la nota de actualización que las precede.
- D2-T6 conserva su alcance (el incremento global ante reutilización **confirmada**), pero «confirmada» exige la
  evidencia criptográfica de J-1; un replay ambiguo no la constituye.
- Bloque E (coordinación entre pestañas) **no cambia**: H-5 sigue pendiente *(nota de vigencia 2026-11-12: H-5 y J-9 quedaron aprobados como diseño en D-7, J-8 en D-4 y J-6/M11 en D-3)*. Esta consolidación **no** aprueba
  ningún protocolo de cliente que se apoye en `localStorage` como garantía.

**Pendientes que permanecen abiertos (no aprobados)**

| ID | Asunto |
| --- | --- |
| J-6 / M11 | **Aprobado como diseño (D-3, 2026-11-12)**: estructura, plazos y reglas; ver «Decisión D-3». Auditoría general y de plataforma **fuera** de D-3. Pendientes: mecanismo de retención legal, validación legal antes de producción, política independiente de auditoría, quién purga los eventos a los 24 meses (matriz de D-8.c), M9, M6/M7, verificación en PostgreSQL 16.15, DDL e implementación. Los 5 minutos de J-2 siguen siendo solo el margen operativo del ciphertext |
| J-7 / M2, M4, M5 | **Aprobado como diseño (D-1 y D-2, 2026-11-12)**; ver «Decisiones D-1 y D-2». D-1.e sujeta a M6; DDL, nombres e índices exactos pendientes; M6 y M7 siguen pendientes |
| J-8 | **Aprobado como diseño (D-4, 2026-11-12)**; ver «Decisiones D-4 y D-7». Proveedor y versión de producción siguen sin definirse (J-5, K3-B) |
| J-9 / H-5 | **Aprobado como diseño (D-7, 2026-11-12)**; ver «Decisiones D-4 y D-7». Verificación multi-pestaña pendiente |
| H-4 | **Aprobada como diseño (D-5, 2026-11-12)**; ver «Decisiones D-6 y D-5». Lista de operaciones sensibles, nombres, grants y estado de pausa exacto pendientes |
| M6, M7 | Validaciones técnicas del comportamiento de FK y de la compatibilidad de bloqueos |
| M9 | **Método, reglas y matriz conceptual aprobados como diseño (D-8, 2026-11-12)**; ver «Decisión D-8». **Los grants exactos (columnas, privilegio de bloqueo) siguen pendientes** y condicionados a la verificación en PostgreSQL 16.15 (K3-B). **Pendiente de aclaración:** plano de lectura del estado del perfil y de `uv` (ver «Decisión D-8») |
| Alcance de la validación de aceptación | **Aprobado como diseño (D-6, 2026-11-12)**; ver «Decisiones D-6 y D-5». Pendientes: la cobertura técnica en el código (sin verificar), la lista exhaustiva de puntos de aceptación fuera de la cadena de autenticación del API, nombres, grants del lector de aceptación (M9) y el contrato de API |
| K3 | **Dividido en K3-A (especificación documental) y K3-B (evidencia de entorno)** — D-9, 2026-11-12; ver «División de K3». K3-B: topología, propiedad de objetos, ACL, verificación de rol en ejecución, copias, restauración y rollback; sin entorno destino configurado. **K3 sigue sin cerrar** |
| K8 | Cerrado **solo** cuando M9, M11 y las validaciones técnicas se completen; no lo cierra esta consolidación |

**División de K3 (D-9) y ronda documental D-10 — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de estas decisiones es exclusivamente de diseño y de organización documental. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

- **D-9.** K3 se divide en dos partes para poder avanzar sin presuponer un entorno inexistente:
  - **K3-A — especificación documental** (puede completarse sin entorno cuando se aprueben sus decisiones): topología
    prevista (J-5); catálogo conceptual de roles por servicio (K9/J-3) y reglas de propiedad esperada (roles de ejecución no
    propietarios); la especificación de la verificación del rol efectivo en tiempo de ejecución (por especificar); el alcance
    de la auditoría de propiedad, ACL, `PUBLIC`, funciones, vistas, políticas y disparadores, como especificación y sin
    ejecutarla; y los requisitos de provisión de roles y credenciales, orden de despliegue y compatibilidad de migraciones,
    copias, restauración y rollback, como requisitos y sin evidencia. Siguen condicionándola J-8 (versión de PostgreSQL y orden
    de despliegue; *nota de vigencia 2026-11-12:* J-8 quedó aprobado como diseño en D-4, y el proveedor y la versión de producción siguen sin definirse) y los grants exactos (M9).
  - **K3-B — evidencia de entorno** (**bloqueada por ausencia de entorno**): privilegios efectivos y propiedad real de los
    objetos; atributos y membresías de roles; topología real (instancias, réplicas, poolers); provisión real de credenciales;
    verificación de rol en ejecución en un entorno; copias, restauración probada y rollback ejecutado; versión y configuración
    de PostgreSQL por entorno. Solo puede completarse con un entorno destino y una autorización expresa.
  - La división **no cierra** K3: ni K3-A ni K3-B están cerradas. K8 y D2-F1 no cambian.
- **D-10.** Una única ronda documental corrigió tres desfases de redacción, sin tocar J-1 a J-5: (C1) la fila de propuestas no
  aprobadas del registro de pendientes ya no cuenta como abiertas las cuatro preguntas de revisión; (C2) `security.md` anota que
  la revocación de todos los tokens del usuario ante un token revocado es el comportamiento vigente y que el diseño aprobado
  (H-1, J-1) revoca la familia de la sesión; (C3) la referencia a los «5 minutos» de la lista de decisiones abiertas distingue la
  ventana de 2 minutos del margen operativo provisional (J-2).

**Decisiones D-1 y D-2 (J-7: M2, M4, M5) — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

Los nombres de tablas y columnas son **conceptuales**: no existe DDL, migración, rol ni grant, y no se fijan nombres definitivos ni la
lista exacta de índices. Estas decisiones aprueban **reglas de diseño**: con ellas, los puntos 3 y 4 de «Propuestas de diseño detallado
no aprobadas» (restricciones e índices; orden de bloqueos) quedan aprobados a ese nivel; nombres, índices exactos y DDL siguen
pendientes. M6 y M7 (validaciones técnicas) siguen pendientes y M9 (grants exactos) también.

**D-1 — Catálogo de restricciones (M2)**

| ID | Regla aprobada | Condición |
| --- | --- | --- |
| D-1.a | La sesión se ancla a la membresía mediante una FK `(identity_id, tenant_id)` hacia la clave única que ya existe en `tenant_memberships` | Sin unicidad adicional en las sesiones por identidad y empresa (varias sesiones simultáneas) |
| D-1.b | Tokens de refresh: `token_hash` único; **un sucesor por token de origen** (restricción única parcial sobre el padre); **un token no consumido ni revocado por sesión**; linaje dentro de la **misma sesión** (FK compuesta con su superclave) | El token de origen se consume antes de insertar el sucesor, dentro de la misma transacción (D-2) |
| D-1.c | Rotaciones idempotentes: `rotation_request_id` **obligatorio y único por identidad**; **una rotación por token de origen**; resultado vinculado a un sucesor (no puede existir un registro sin sucesor); FK compuestas hacia los tokens de la misma sesión; las columnas cifradas son todas nulas o todas no nulas y el nonce mide 12 bytes | No se graba en el esquema el margen provisional de 5 minutos (J-2); solo la invariante estructural «`recoverable_until` ≤ `ciphertext_purge_after`». La base de datos no impide un sucesor sin registro: lo garantiza la transacción única (Arquitectura A) |
| D-1.d | Los eventos de seguridad **no llevan FK** hacia sesiones ni tokens; se guardan como valores, con datos suficientes para interpretarlos después de purgar la sesión; una restricción única parcial (tipo, token de origen) deduplica un incidente | Conservar datos suficientes para interpretar el evento tras la purga |
| D-1.e | Acciones de borrado `NO ACTION` y **sin `CASCADE`**: token→sesión, token→padre, rotación→token y rotación→sesión. La purga elimina la **familia completa**, con una sentencia por tabla en este orden: rotaciones, tokens, sesión | **Diseño preferente, sujeto a los resultados de M6.** Si M6 lo refuta, se vuelve a decidir. Desviación documentada de la convención del proyecto (todas las FK existentes usan `restrict`) |

**D-2 — Orden de bloqueos y relectura (M4, M5)**

- **M4 — «sesión primero».** Toda operación que escribe tokens o rotaciones de una sesión toma **primero el bloqueo de la fila de esa
  sesión**. Categorías: rotación, recuperación (si escribe), cierre de sesión, revocación de familia (H-1) y Cleanup Worker (con
  `SKIP LOCKED`, M8). La rotación **no bloquea** la identidad, la membresía ni el perfil: solo los lee en una sentencia de validación.
  Las revocaciones y reactivaciones de esas autoridades tocan solo su propia fila y **nunca** toman bloqueos de sesión. Aislamiento
  `READ COMMITTED`. **Descartadas:** bloqueo de la identidad (serializaría los dispositivos), bloqueo solo del token, bloqueo
  consultivo por sesión (no excluye al worker de purga, que reclama por filas), `FOR SHARE` sobre las autoridades (exigiría privilegio
  `UPDATE` al rol del servicio de autenticación, contrario a M3 y al mínimo privilegio, y no añade seguridad) y `SERIALIZABLE`.
- **M5 — relectura tras bloquear.** La búsqueda del token por hash anterior a la transacción es solo una **pista**. Tras tomar el
  bloqueo de la sesión, la rotación relee el estado con una sentencia nueva. Orden: (1) bloquear la sesión; (2) releer; (3) validar
  identidad, membresía y perfil en una sola sentencia; (4) consumir el origen con una actualización condicional a que siga vigente;
  (5) insertar sucesor, rotación y evento; (6) confirmar. Las restricciones únicas son el **respaldo**, no la lógica principal.
- **Sin prueba real no se garantiza** (M6/M7): el orden real de adquisición, la relectura tras esperar y la compatibilidad de
  bloqueos entre la rotación y el incremento de versiones. No se fijan valores de `lock_timeout` ni `statement_timeout`.

**Precisiones P1 a P3 (opción A, 2026-11-12)**

| ID | Precisión aprobada |
| --- | --- |
| P1 | Si una revocación de membresía o de identidad se confirma después de la validación y antes del commit de la rotación, la rotación **puede confirmarse**: el origen queda consumido y el sucesor existe, pero **inservible, no revertido**. No se bloquean las autoridades para evitarlo. Esa inutilidad depende de la comprobación en los puntos de aceptación, cuyo **alcance exacto sigue pendiente** *(nota de vigencia 2026-11-12: aprobado como diseño en D-6; sigue sin verificarse en el código)*; el bloqueo por estado ya existe hoy (`TenantGuard`) y las versiones importan tras una reactivación. No se impide el commit ni se retira una respuesta ya transmitida |
| P2 | Aplicación de **M17** cuando la revalidación tenant no autoriza: perfil desactivado o eliminado → se **rechaza** la respuesta, sin tokens, vista de usuario ni escritura o borrado de cookies (H-2); permisos reducidos con perfil activo → la sesión sigue válida y se devuelven los **permisos vigentes** (no forman parte del contenido cifrado); autoridad no disponible → se rechaza **sin revocar ni clasificar** (error operativo) y se conserva el registro idempotente. No se requiere una escritura adicional sobre el sucesor (D2-T4: marcar filas es complementario). La membresía la lee la plataforma; la revalidación tenant cubre perfil, roles y permisos |
| P3 | En la recuperación idempotente tras una revocación, **prima el estado de la sesión sobre la clasificación de replay**: se devuelve solo un rechazo de sesión no válida (sin tokens, cookies ni vista de usuario), el registro idempotente se invalida o se hace irrecuperable (bloque C), el sucesor no se entrega y queda inservible hasta su purga (M13), y no se registra una anomalía de replay ni se activa H-1 sobre una sesión ya revocada |

Estas decisiones **no** cierran K3, K8 ni D2-F1, y no cambian los estados de J-1 a J-5, H-4, H-5, J-6, J-8, J-9, M6, M7, M9 ni M11.
*(Nota de 2026-11-12: H-4 y el alcance de la validación de aceptación pasaron a aprobados como diseño en «Decisiones D-6 y D-5»; la frase anterior describe el estado en el momento de D-1/D-2.)*

**Decisiones D-6 y D-5 (alcance de la validación de aceptación; H-4) — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

Los nombres de columnas (`sid`, `gv`, `mv`, `uv`) y de roles son **conceptuales**. No existe DDL, rol ni grant, y la cobertura actual en el código **no está verificada** (hoy el `TenantGuard` compara solo estados vivos y el JWT no lleva `sid` ni versiones). H-5 **seguía no aprobada** en la fecha de este bloque; **pasó a aprobada como diseño en D-7** (ver «Decisiones D-4 y D-7»).

**D-6 — Alcance de la validación de aceptación (completa H-1 y H-3)**

| ID | Regla aprobada |
| --- | --- |
| D-6.a | Los puntos de aceptación de la cadena de autenticación del API comprueban así. **`TenantGuard` (cada petición tenant), refresh y recuperación idempotente:** estado vivo (identidad, membresía, perfil, tenant) + **`sid`** (sesión no revocada) + las **tres versiones** (`gv`, `mv`, `uv`) frente a los valores vivos. **Canje del selection token:** identidad activa + `gv` (D2-T3). **Creación de sesión** (login, selección, invitación): lee y **sella** los valores vigentes. **`/auth/me`:** hereda la validación del guard. Fuera de esta decisión: rutas de administradores de plataforma y soporte (ADR-0032), workers (D-5) y rutas públicas. La recuperación idempotente añade `uv` y `sid` a lo que el bloque C ya exige; no es una lista cerrada de todos los puntos del sistema |
| D-6.b | Los sellos se fijan **al crear la sesión** y son inmutables; el access JWT lleva solo **`sid`**; el guard lee la sesión y compara sus sellos con lo vivo. El selection token lleva `gv` (D2-T3). **La sesión es la autoridad de los tres sellos** (`gv`, `mv`, `uv`). **D2-T1 no se modifica**: cada refresh token sigue guardando `gv` al emitirse y la renovación sigue rechazando si no coincide con la versión viva; el JWT no lleva sellos. *(Corrección de 2026-11-12 por indicación del propietario: la redacción inicial de esta fila leía D2-T1 «por derivación» y negaba el sello en cada token; esa lectura se retira. Eliminar o reducir el requisito explícito de `gv` en el refresh token exigiría una **modificación expresa de D2-T1**, que no se ha aprobado ni se propone aquí. Que `gv` del token y `gv` de la sesión coincidan por construcción —los sellos de la sesión son inmutables— es una redundancia aceptada, no una razón para suprimir la regla.)* `mv` y `uv` no se exigen por token |
| D-6.c | Principio: la lectura de aceptación la realiza un **lector de aceptación** de solo lectura y por columna (estado y versión de identidad, membresía y perfil; estado del tenant; estado y sellos de la sesión), **distinto** de `app_auth` y del lector de workers de C-4. Solo se aprueba el principio; nombre y grants exactos quedan en M9. Sustituye, a nivel de diseño, el uso actual de la conexión de plataforma compartida por el guard (K9) |
| D-6.d | Un access token sin `sid` se **rechaza** desde el primer arranque con la nueva regla (fuerza una renovación; el refresh heredado sigue la regla de J-4). La regla se activa en la **fase 4** del orden de despliegue de D-4.b |

Consecuencia sobre **P1**: con D-6.a, la inutilidad del sucesor tras una revocación concurrente es una garantía **de diseño** concreta; sigue pendiente de verificación en el código y de las pruebas de M6/M7.

**D-5 — Revalidación de actores en workers (H-4)**

| ID | Regla aprobada |
| --- | --- |
| D-5.a | Un trabajo asíncrono que actúa en nombre de un actor revalida, en **cada límite de lote**, el estado vivo de **tenant, perfil, membresía e identidad**. Si el actor deja de estar autorizado, el trabajo se **pausa** en el siguiente límite: el lote en curso termina (no se aborta a mitad de transacción) y el trabajo queda reanudable. Pausar no es cancelar ni revertir. No se capturan sellos del actor al encolar (no se modifica `import_jobs` por esta decisión) |
| D-5.b | El worker revalida también que el actor conserva el **permiso que el trabajo exigió al encolarse** (p. ej. `import.inventory` además de `import.execute`) |
| D-5.c | Al pausar: el trabajo queda **pausado y reanudable**, no fallido ni cancelado; la reanudación es **automática** cuando el actor vuelve a estar autorizado (criterio de elegibilidad del reclamo por especificar en la implementación); no caduca solo, y un administrador puede **cancelarlo** (endpoint existente); si la autoridad no está disponible → **pausar y reintentar**, sin interpretarlo como autorización ni como fallo (C-4, M17); se registran eventos de pausa y reanudación |
| D-5.d | Regla general: todo trabajo asíncrono que actúe por un actor revalida en cada límite de lote. Hoy solo aplica al Import Worker; el Event Processor y el Cleanup Worker no actúan por un actor y quedan fuera |
| D-5.e | El lector de plataforma de C-4 para el Import Worker lee **solo estado** (identidad y membresía); no necesita `gv` ni `mv`; el perfil y los permisos se leen en el tenant. Columnas exactas en M9 |
| D-5.f | Principio de operaciones sensibles: en una operación sensible, la transacción de negocio bloquea con `FOR SHARE` la fila del perfil y la desactivación del perfil espera a que termine. Es una regla del lado tenant y **no contradice** el descarte de `FOR SHARE` sobre autoridades para la rotación (D-2). La **lista de operaciones sensibles** no se define aquí y se difiere a la planificación de la implementación; una revocación iniciada por SuperAdmin no cancela una operación tenant ya autorizada y en curso |

Siguen abiertos: H-5, J-6/M11, J-8, J-9, M6, M7, M9, K3 (dividido), K8 y D2-F1. Estas decisiones **no** cierran ninguno de ellos.
*(Nota de 2026-11-12: H-5, J-8 y J-9 pasaron a aprobados como diseño en «Decisiones D-4 y D-7», y J-6/M11 en «Decisión D-3».)*

**Decisiones D-4 y D-7 (J-8; J-9 / H-5) — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de estas decisiones es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

**D-4 — Versión de PostgreSQL y orden de despliegue (J-8)**

| ID | Regla aprobada |
| --- | --- |
| D-4.a | **Objetivo de diseño: PostgreSQL 16.x, parche mínimo 16.15** (referencia de ADR-0041 y de la integración continua). PostgreSQL 18.x del arnés local es solo compatibilidad futura. No se elige proveedor ni versión de producción; con un proveedor gestionado se exige 16.x con el parche que mantenga, ≥ 16.15 o validado de nuevo. M6/M7 deben probarse en 16.15 |
| D-4.b | Orden por **fases**, aplicable cuando existan **usuarios reales**; antes de eso se permite el corte directo (nuevo login para todos). Fases: (1) migraciones aditivas (sesiones, tokens, rotaciones, eventos) sin cambiar el código en uso; (2) código nuevo que escribe sesiones y emite `sid`, con el guard **tolerando** access tokens sin `sid` (**transición acotada, no regla permanente**); (3) migración de los refresh heredados verificables (J-4), el resto fuerza login; (4) el guard **exige** `sid` y las tres versiones (activa D-6.d); (5) retirada del refresh antiguo, previo punto de restauración |
| D-4.c | Requisitos para K3-A, sin evidencia: migraciones aditivas y compatibles hacia atrás en las fases 1–3; rollback de código posible hasta la fase 3; tras la fase 5 solo por restauración de copia; el rollback tras la fase 4 invalida las sesiones nuevas |

**D-7 — Coordinación entre pestañas sin Web Locks (J-9 / H-5)**

| ID | Regla aprobada |
| --- | --- |
| D-7.a | Sin Web Locks, una **pestaña designada** coordina la renovación mediante BroadcastChannel; las demás no renuevan y esperan el resultado o consultan el estado. Si tampoco hay BroadcastChannel, no se renueva en segundo plano: la renovación ocurre solo ante un 401 en la petición del usuario, con vuelo único en la pestaña. Siguen descartados `localStorage` como seguridad y una tolerancia del servidor a otro RID sobre el mismo origen (contradiría H-1/J-1). El cierre de sesión por falso positivo de replay sigue aceptado (H-1). **Pendiente de diseño:** cómo se designa la pestaña líder y cómo se resuelven las carreras entre pestañas sin Web Locks; BroadcastChannel por sí solo no ofrece exclusión ni se afirma que reduzca el riesgo, y la garantía sigue siendo la del servidor y la base de datos (bloque E, H-1). No se aprueba ningún mecanismo de designación |
| D-7.b | No se fija una matriz de navegadores; solo la degradación. No se ha verificado la disponibilidad de Web Locks/BroadcastChannel frente a navegadores soportados del proyecto |
| D-7.c | La verificación multi-pestaña requiere navegador real: es un requisito pendiente, sin evidencia |

Siguen abiertos: J-6/M11, M6, M7, M9, K3 (dividido), K8 y D2-F1 *(nota de vigencia 2026-11-12: J-6/M11 quedó aprobado como diseño en «Decisión D-3», más abajo; sus pendientes son D-3.P1 a D-3.P4 y la validación legal)*. Estas decisiones **no** cierran ninguno de ellos.

**Decisión D-8 (M9: grants de los roles de sesión y eventos de purga) — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de esta decisión es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue ni operaciones de infraestructura.**

Se aprueban **método, reglas y matriz conceptual**. **No** se fijan nombres de columnas, listas de `GRANT` ni el privilegio con el que el Cleanup Worker bloquea sesiones: el propietario aceptó expresamente que la matriz no los fije mientras no se verifique el punto 1 de D-8.f. Los nombres de roles y tablas son conceptuales.

| ID | Regla aprobada |
| --- | --- |
| D-8.a | Método: se aprueban ahora reglas de derivación, prohibiciones y una matriz conceptual de operaciones; los **grants exactos** se fijan **después** de verificar en una instancia desechable de PostgreSQL 16.15 (K3-B/M7), con autorización expresa y nunca en `saas_inventory_dev` |
| D-8.b | **R1** denegación por defecto (nada para `PUBLIC`, sin `GRANT ALL`, `TRUNCATE`, `REFERENCES` ni `TRIGGER`, sin propiedad de objetos, `BYPASSRLS` ni membresías). **R2** por columna para `UPDATE` y para la lectura de datos sensibles (precedente: `0025`). **R3** los sellos `gv`/`mv`/`uv` de la sesión son inmutables: ningún rol los actualiza tras la creación, y se hace cumplir por grants. **R4** `app_auth` nunca tiene `DELETE`; `app_auth_cleanup` nunca inserta tokens ni sesiones ni toca versiones (M8). **R5** ningún rol de mantenimiento lee identidades, membresías, perfiles, credenciales ni tokens en claro. **R6** los lectores de aceptación y de C-4 no tienen `INSERT`, `UPDATE` ni `DELETE` y no ven ciphertext. **R7** cada grant nuevo se justifica por una operación aprobada y se registra |
| D-8.c | Matriz conceptual (mínimo y límite; lo no listado está denegado): `app_auth` — sesiones (leer, crear, actualizar estado sin sellos), tokens (leer, crear, actualizar estado), rotaciones (leer, crear, invalidar ciphertext), eventos de seguridad (crear), lectura por columna de identidades y membresías para la validación de M5. `app_auth_cleanup` — sesiones (leer, bloquear, borrar), tokens (leer, borrar), rotaciones (leer, vaciar columnas de ciphertext, borrar), eventos de purga (crear), **ninguna** identidad, membresía ni versión. Lector de aceptación — estado y sellos de sesión y lectura por columna de identidad, membresía y perfil. Lector de C-4 — solo estado. El privilegio con el que el Cleanup Worker **bloquea** sesiones **no está resuelto** |
| D-8.d | **Eventos de purga: tabla dedicada**, plano de plataforma, **sin FK** a las tablas purgadas (D-1.d), escrita por el worker **en la misma transacción** que la purga. Contenido mínimo conceptual: identificador de la familia o de la sesión, conteos por tabla, motivo de elegibilidad, instante y worker; **nunca** hashes, ciphertext, tokens ni datos personales. Se descartaron: tipo de evento en la tabla de eventos de seguridad (mezcla retenciones y escritores), el registro de auditoría de plataforma (tabla compartida), `event_outbox` (eventos de dominio hacia n8n) y solo logs (no durable). Su retención sigue en M11 *(nota de vigencia 2026-11-12: la retención se fijó después en D-3 —24 meses—; quién elimina esos eventos vencidos sigue abierto, D-3.P2)* |
| D-8.e | Atomicidad: el evento y la purga confirman o fallan juntos; si el evento no puede escribirse, **no se purga**. Solo se purga lo elegible por M8/M13; las familias activas nunca se borran; la etapa 2 espera a M11 *(nota de vigencia 2026-11-12: M11 quedó aprobado como diseño en D-3, F = 90 días)*. Si los grants van en una migración privilegiada u ordinaria queda en K3-A (ADR-0041 ya exige una privilegiada para crear roles) |
| D-8.f | Verificación requerida (K3-B, sin ejecutar): (1) `FOR UPDATE SKIP LOCKED` con solo `DELETE`, con `UPDATE` por columna y con ambos, para hallar el mínimo; (2) `DELETE … WHERE` y el `SELECT` necesario sobre el filtro; (3) los sellos no son actualizables con los grants propuestos; (4) privilegios de `INSERT … ON CONFLICT DO NOTHING`; (5) el worker de purga no lee identidades, membresías, versiones ni perfiles; (6) atributos reales de cada rol, sin superusuario, `BYPASSRLS`, membresías ni privilegios heredados de `PUBLIC` o `ALTER DEFAULT PRIVILEGES`; (7) compatibilidad de bloqueos de purga frente a rotación y revocación, y comprobaciones de FK `NO ACTION` en el orden de borrado (M6/M7) |

El privilegio de bloqueo es conocimiento general no verificado aquí (`FOR UPDATE` exige `UPDATE` sobre al menos una columna). Si exigiera una columna de bloqueo, su elección es una decisión posterior, no tomada.

**Pendiente de aclaración en M9 / K3-A (2026-11-12).** Hay que precisar **dónde se leen el estado del perfil y `uv`** en los puntos de aceptación y en la validación de la rotación (D-2 M5 paso 3, D-6.a, D-6.c), y distinguir esa lectura de la **validación de los permisos del perfil en el plano tenant** (M17, P2). El texto aprobado no lo especifica, y **no se afirma** que la lectura ocurra en el plano de plataforma ni en el de tenant sin evidencia. No se introducen transacciones distribuidas ni se modifica la Arquitectura A, no se conceden permisos y **no se cierran M9 ni K3-A**.

Siguen abiertos: J-6/M11, M6, M7, **los grants exactos de M9**, K3 (dividido), K8 y D2-F1 *(nota de vigencia 2026-11-12: J-6/M11 quedó aprobado como diseño en «Decisión D-3», más abajo)*. Esta decisión **no** cierra ninguno de ellos.

**Decisión D-3 (J-6 / M11: retención forense) — `APROBADA — DISEÑO`, 2026-11-12**

> **La aprobación de esta decisión es exclusivamente de diseño. No autoriza implementación, cambios de código, DDL, SQL, roles, grants, migraciones, acceso o modificación de bases de datos, despliegue, activación del borrado real ni operaciones de infraestructura. Tampoco autoriza implementar el Cleanup Worker.**

> **Los plazos de esta decisión son decisiones de ingeniería del diseño. No son requisitos legales ni una afirmación de cumplimiento normativo.** La política requiere validación legal antes de producción.

**D-3.a — Estructura (tres niveles)**

| Nivel | Clases de dato | Ancla | Regla |
| --- | --- | --- | --- |
| 1. Operativo | Ciphertext de la respuesta idempotente | Fin de la ventana de recuperación | Se mantiene lo aprobado en J-2: ventana de recuperación de 2 minutos más margen operativo **provisional** de 5 minutos. Los 5 minutos **no** son F ni retención forense |
| 2. Forense de sesión | Hashes de tokens, linaje, sesiones y metadatos de idempotencia (sin ciphertext) | **Expiración máxima de los tokens de la familia** (expiración del último token) | No se purga antes de que expire el último token de la familia **y** transcurra F. Una familia con tokens vigentes nunca puede purgarse |
| 3. Evidencia | Eventos de seguridad y eventos de purga | Instante de creación de cada evento | Retención propia de cada evento desde su creación |

Invariantes aprobados:
- No se purgan registros del nivel 2 antes de que expire el último token de la familia y transcurra F.
- Los eventos de seguridad conservan datos suficientes para interpretarse después de purgar los registros forenses (D-1.d).
- Los eventos de purga se conservan al menos tanto como el plazo de retención de los datos que documentan.
- Los plazos son **mínimos garantizados**. El borrado automático descrito —una ejecución posterior del Cleanup Worker, cuando se cumplen todas las condiciones— aplica **únicamente a los niveles 1 y 2**. El **nivel 3** (eventos de seguridad y eventos de purga) **permanece sujeto a D-3.P1 y D-3.P2**: no se designa responsable ni mecanismo de eliminación, D-8.c no se amplía y el Cleanup Worker no recibe permisos adicionales para ello.
- Una familia revocada lógicamente sigue el mismo ancla (expiración máxima de sus tokens); la revocación no adelanta su purga.

**D-3.b — Plazos**

| Parámetro | Valor aprobado |
| --- | --- |
| F | **90 días** después de la expiración del último token de la familia |
| Eventos de seguridad | **24 meses** desde su creación |
| Eventos de purga | **24 meses** desde su creación |
| Auditoría general y de plataforma | **Fuera de D-3**; conserva su propia política (ADR-0015; la propuesta de retención de auditoría sigue sin aprobar) |

**D-3.c — IP, user-agent y excepciones**

- **No se almacenan IP ni user-agent** en los eventos de seguridad por defecto. Los eventos contienen los identificadores opacos y los datos mínimos necesarios para interpretar el incidente.
- Incorporar IP o user-agent en el futuro exige justificación expresa de finalidad, necesidad, acceso y retención, y revisión de los plazos aplicables. Los 24 meses de los eventos de seguridad corresponden al diseño **sin** IP ni user-agent.
- **Retención legal o investigación:** principio aprobado de suspender la purga mediante una decisión registrada y auditable. El mecanismo, los permisos y la liberación quedan **pendientes**.
- **Supresión de datos de titulares:** fuera del alcance de D-3; no se asume precedencia automática ni de la retención ni de la supresión.
- **Cambio de plazos:** no reduce retroactivamente la retención de datos ya conservados sin decisión expresa y evento auditable.

**D-3.d — Primera ejecución y control**

- La primera ejecución es en **modo simulación**, sin borrar registros; informa qué registros serían elegibles.
- El borrado real requiere una activación **explícita y separada**.
- Cada ejecución real registra su evento de purga (D-8.d) en la **misma transacción** que las eliminaciones; si el evento no puede escribirse, la purga no se confirma (D-8.e).

**Estados.** M11 queda **aprobado como diseño** en estructura, plazos y reglas. Siguen pendientes: grants exactos (M9); M6/M7; verificación en PostgreSQL 16.15; DDL e implementación; mecanismo técnico de retención legal; validación legal de la política antes de producción; política independiente de auditoría general y de plataforma. **K3 y K8 no se cierran.**

**Coherencia con decisiones previas y punto abierto detectado.** D-3 es coherente con J-2 (los 5 minutos no se tocan), D-1.d (eventos sin FK), D-1.e (purga de la familia completa), D-5/D-6 (no los toca) y J-1 a J-5 (no modificados). **Punto abierto, no resuelto aquí:** la matriz conceptual de D-8.c **no** da al Cleanup Worker acceso a los eventos de seguridad (ninguno) ni permite borrar los eventos de purga (solo crearlos), pero D-3 exige eliminar ambas clases pasados 24 meses. Quién los purga, con qué privilegios y con qué evento queda **pendiente en M9 / K3-A**; D-8 no se modifica por esta decisión y su matriz sigue siendo el límite aprobado hasta que se decida.

**Decisión expresa del propietario (2026-11-12): D-8.c NO se amplía y el Cleanup Worker NO recibe permisos adicionales** para eliminar eventos de seguridad ni eventos de purga. La contradicción **permanece ABIERTA**; no se designa responsable ni mecanismo. Pendientes registrados (sin resolver):

| ID | Pendiente | Estado |
| --- | --- | --- |
| D-3.P1 | ¿Quién elimina los eventos de seguridad vencidos (más de 24 meses)? | `PENDIENTE DE DECISIÓN` |
| D-3.P2 | ¿Quién elimina los eventos de purga vencidos (más de 24 meses)? | `PENDIENTE DE DECISIÓN` |
| D-3.P3 | ¿Qué permisos mínimos requiere esa operación? | `PENDIENTE DE DECISIÓN` |
| D-3.P4 | ¿Cómo se verifica su compatibilidad con M9 y con PostgreSQL 16.15? | `PENDIENTE DE PRUEBAS` |

Mientras no se resuelvan, no existe fundamento aprobado para borrar eventos vencidos: el plazo de 24 meses es un **mínimo garantizado** (D-3.a), no una orden de borrado.

### D3 — Membresías heredadas ambiguas durante la migración

**Aprobado funcionalmente.** Esta revisión aplica **únicamente** a membresías heredadas de varias
empresas cuya procedencia no pueda demostrarse y que estén dentro del alcance de la migración
(C-3, `DECIDED`). **No** se aplica a toda identidad que tenga varias empresas ni a las nuevas
vinculaciones D1.

Reglas:

- La persona confirma que reconoce su identidad y su relación laboral.
- Cada administrador decide **exclusivamente** sobre la membresía de su propia empresa; el de A no
  decide sobre la de B.
- Si el administrador aprueba, se activa **únicamente** su membresía. Si rechaza, la membresía
  permanece deshabilitada.
- Si no responde, o existe discrepancia, la membresía permanece **pendiente y sin acceso**.
- La confirmación de la persona, por sí sola, **no** activa una membresía ambigua.
- **SuperAdmin no puede** aprobar, rechazar, resolver discrepancias ni modificar decisiones sobre
  membresías de empleados. No existe vía de excepción mediante la cual lo imponga. La plataforma
  registra y aplica las decisiones, pero no las toma.
- No se fusionan identidades por coincidencia de correo, identificador, nombre o hash de contraseña.
- No se copian hashes de contraseña ni se activan automáticamente membresías dudosas.

Aclaración: la suspensión o reactivación de **una empresa** por el SuperAdmin (`tenants.status`) es
una operación sobre la empresa, preexistente, y no es una decisión de pertenencia de empleados; esta
decisión no la modifica.

El estado técnico que representa «pendiente» (`pending_review` u otro) y los criterios exactos de
«ambigua» están `TECHNICAL_REVIEW_PENDING` (ver *Observaciones técnicas pendientes*).

### D4 — Invitación del administrador inicial: entrega manual (vigente) y automatización futura

**Aprobado funcionalmente.** Decisión expresa del propietario, **2026-11-11**: la entrega de
invitaciones es **manual por ahora**. La automatización mediante n8n se **aplaza** y queda como trabajo
futuro. Esta decisión **reemplaza** el diseño de envío automatizado como requisito de la etapa actual.

Procedimiento vigente (normativo):

1. Al crear una nueva empresa, el SuperAdmin genera la invitación para su administrador inicial.
2. El SuperAdmin obtiene el enlace de invitación y lo entrega directamente al administrador por un
   medio externo a la plataforma.
3. El administrador utiliza el enlace para aceptar la invitación y completar la configuración de su
   acceso.
4. La API es responsable de generar y custodiar el token de invitación.
5. La invitación conserva las condiciones de seguridad aprobadas: vencimiento, uso único, validación y
   auditoría.
6. La entrega manual utiliza la invitación creada para esa empresa. No deben generarse invitaciones
   duplicadas por el hecho de entregar o copiar el enlace.
7. No se requiere por ahora integración de invitaciones con n8n, envío automático de correo ni eventos
   Outbox para este propósito.

La función de copiar el enlace se refiere **exclusivamente** a la invitación inicial del administrador
de empresa. No otorga al SuperAdmin autoridad sobre las membresías de empleados (D3). El flujo
comercial de Telegram permanece separado y sin cambios.

**Capacidades actualmente verificadas en código** (lectura estática, 2026-11-11; **no verificado en
runtime**). Lo anterior es la decisión funcional; esta tabla dice qué hace hoy el código:

| Regla | Situación verificada | Evidencia |
| --- | --- | --- |
| 1–2 | Crear una empresa emite la invitación **solo si la identidad del correo del administrador no está `active`**; si ya lo está, no se emite invitación y la membresía queda activa de inmediato (**brecha** frente a la regla 1). Cuando se emite, la respuesta incluye el enlace y su vencimiento y la pantalla de alta lo muestra con un botón «Copiar» (portapapeles del navegador) | `apps/api/src/administration/platform-tenants/platform-tenants.controller.ts:34`; `platform-tenant-onboarding.service.ts:60-124`; `apps/web/src/app/(superadmin)/platform/tenants/new/create-tenant-form.tsx:42-76` |
| 3 | Existe una página pública de aceptación y el endpoint `POST /auth/accept-invitation`; el invitado fija su contraseña. La aceptación no es atómica | `apps/web/src/app/(public)/accept-invitation/[token]/page.tsx`; `auth.controller.ts:95-106`; `auth.service.ts:453-478` |
| 4 | El token es aleatorio y de él solo se guarda su HMAC | `apps/api/src/auth/tokens/invitation-token.service.ts:31-39` |
| 5 | Vencimiento (7 días por defecto) y uso único (CAS) existen; la creación, el reenvío y la revocación escriben auditoría de plataforma. **No se encontró registro de la copia ni de la visualización del enlace** (la copia es una acción del navegador; búsqueda negativa) | `apps/api/src/common/config/auth-config.ts:62`; `tenant-admin-invitations.repository.ts` (`accept`); `platform-tenant-onboarding.service.ts:150,175` |
| 6 | **Brecha.** El enlace se devuelve al crear o al reenviar y no puede reobtenerse después: el estado de la invitación no incluye el enlace. Reenviar revoca la invitación anterior y crea una nueva (token nuevo) y la pantalla lo muestra «solo una vez». Hoy un enlace nuevo implica una invitación nueva; copiar el enlace en el momento de la creación no duplica la invitación | `platform-tenants.controller.ts:103-124`; `platform-tenant-onboarding.service.ts:126-139,158-180`; `apps/web/src/app/(superadmin)/platform/tenants/[id]/admin-invitation-panel.tsx:116-125`; `dto/invitation-status-response.dto.ts` |
| 7 | No existe evento de invitación, endpoint interno ni workflow de correo en el repositorio | `event-types.ts:11-28`; búsqueda de controladores y de archivos de workflow |

**Pendientes del flujo manual.** (a) Cómo el SuperAdmin reobtiene **el mismo** enlace sin crear otra
invitación (reglas 2 y 6): `TECHNICAL_REVIEW_PENDING`; este ADR no lo diseña. (b) Que se emita siempre la
invitación al crear la empresa (regla 1), también cuando la identidad ya está activa:
`IMPLEMENTATION_PENDING`. Según la lectura estática, ninguno impide la entrega inicial cuando la
identidad del administrador no está activa, que el código ya permite en el momento de crear la empresa.

#### Trabajo futuro — automatización por n8n (`FUTURE_WORK`)

**Aplazada por decisión expresa del propietario, 2026-11-11.** Queda registrado como trabajo futuro,
sin diseño ni fecha:

- envío automático de invitaciones por correo mediante n8n;
- integración de eventos Outbox para notificar la creación de invitaciones;
- comunicación autenticada entre n8n y la API;
- recuperación autorizada del enlace y determinación del destinatario;
- resolución de C-5 y C-6 y de los detalles técnicos que requiera esa integración.

Este ADR **no diseña** ese flujo ni elige sus endpoints, credenciales o contratos. La automatización
futura deberá respetar **la misma invitación** y las mismas garantías de seguridad del flujo manual, y
**no creará una invitación nueva por cada reintento**. Ya se identificó que, respecto del destinatario
del correo, deberá garantizar que:

1. el destinatario corresponda a la invitación válida y al administrador inicial autorizado;
2. la API controle qué destinatario puede utilizarse para esa invitación;
3. el correo no se incorpore al payload del Outbox;
4. no se expongan direcciones, tokens ni enlaces secretos en los logs de n8n ni de la API;
5. los reintentos de envío no creen invitaciones duplicadas ni permitan cambiar arbitrariamente el
   destinatario.

*Antecedente (no vigente como requisito):* el propietario había aprobado antes un diseño en el que n8n
envía el correo, la API custodia el secreto (`K_link`), el evento Outbox lleva solo `invitationId` y
`tenantId`, y n8n obtiene el enlace por un endpoint interno no público, por red privada y con una
credencial de servicio dedicada. Queda **aplazado**. La fila C-4 no se modifica en esta actualización
y debe leerse como referida a esa automatización futura. Esto **no** afecta a las notificaciones
comerciales de Telegram, que son independientes y no cambian.

### D5 — Identificador global

**Aprobado funcionalmente.**

1. El identificador de acceso es **globalmente único** e **inmutable** después de crearse.
2. Los identificadores existentes **se conservan**; no se obliga a los usuarios existentes a
   modificarlos.
3. Los nuevos identificadores tienen un mínimo de **cinco caracteres**. Se aceptan letras, números y
   caracteres especiales siempre que no produzcan conflictos técnicos, duplicidad o ambigüedad en la
   autenticación.
4. La persona inicia sesión con el identificador con el que fue registrada. Puede iniciar sesión
   también con un correo electrónico **únicamente cuando esté verificado**.
5. No todo identificador es un correo: puede ser un nombre, un número, una combinación u otro valor
   permitido. Ejemplos ilustrativos para cuentas nuevas: `Carlos`, `12345`, `carlos2026`,
   `carlos@empresa.com`, `Carlos_01`, `ventas-01` (deben validarse contra la regla de unicidad y la
   compatibilidad técnica).
6. **No** se exige un correo electrónico para crear la identidad de un empleado.
7. Se usan respuestas genéricas, límites de intentos y auditoría para impedir la enumeración de
   identidades.
8. La comparación de identificadores impide colisiones por diferencias de mayúsculas/minúsculas o de
   normalización.

**Regla de prevención de colisiones (`FUNCTIONAL_RULE_APPROVED` / `IMPLEMENTATION_PENDING`, C-7):**

- Un identificador global no puede coincidir con el identificador de otra identidad.
- Tampoco puede coincidir con el **correo verificado** de otra identidad.
- La **misma** identidad sí puede usar el mismo valor como identificador y como correo verificado.
- **Nunca** se promueve automáticamente un identificador a correo verificado, aunque tenga formato
  de correo.
- Ante una colisión se rechaza **sin revelar** a quién pertenece el valor.
- Nunca se fusionan ni se vinculan identidades automáticamente por coincidencia de identificador,
  correo o nombre.

## Riesgo aceptado C-1 (`ACCEPTED_RISK`)

**Riesgo.** Un administrador autorizado de una empresa puede vincular una identidad global existente
mediante D1 y después restablecer su contraseña global mediante D2, afectando el acceso de esa
identidad a otras empresas. Conoce la contraseña temporal que se le muestra, de modo que quien
inicie sesión primero con ella obtiene el acceso de la identidad en todas sus empresas.

**Estado.** El propietario aceptó expresamente este riesgo residual. Se registra como
**`ACCEPTED_RISK`**, no como resuelto ni como mitigado por completo.

**Controles compensatorios aprobados** (todos `IMPLEMENTATION_PENDING`):

- Notificar el restablecimiento al correo verificado de la identidad, si existe.
- Auditoría global del evento, visible para las empresas afectadas **sin exponer información de unas
  empresas a otras**.
- Límites de frecuencia.
- Alerta cuando un restablecimiento se produzca poco después de una vinculación reciente.
- Permiso dedicado para el restablecimiento (`core.users.reset_global_password`).
- Prohibición estructural de restablecer la propia contraseña mediante este flujo.

Estos controles reducen y hacen visible el riesgo; **no lo eliminan**.

### Trazabilidad de F19-RBAC-002 (decisión del propietario, 2026-11-11)

- **Hallazgo** (definición comunicada por el propietario, no documentada de otro modo): el
  administrador añade identidades existentes sin aceptación.
- **Clasificación:** **Cerrado como hallazgo de seguridad por comportamiento autorizado, por decisión
  expresa del propietario (2026-11-11):** D1 autoriza la vinculación unilateral de identidades
  globales existentes, por lo que ese comportamiento no constituye por sí mismo una vulnerabilidad de
  autorización. Cierre por **reclasificación**, no por corrección de código ni pruebas ejecutadas.
  **D1 permanece aprobado, sin cambios.**
- **Naturaleza del cierre:** es una **reclasificación decidida por el propietario**, no el resultado
  de una corrección de código ni de pruebas ejecutadas. El código actual sigue vinculando sin
  consentimiento, que es el comportamiento que D1 autoriza (ver la tabla de comportamiento
  actualmente implementado). Esta decisión no cambia el estado de FASE 19, que sigue sin estar
  completa, ni el de ningún otro hallazgo.
- **Alcance de la reclasificación:** el comportamiento autorizado por D1 **no constituye por sí
  mismo una vulnerabilidad de autorización**, pero **conserva riesgos que deben gestionarse**. Siguen
  abiertos y registrados:
  - **C-1** permanece como `ACCEPTED_RISK`. Sus controles compensatorios siguen siendo
    **obligaciones pendientes de implementación y verificación**; aceptar el riesgo no los elimina.
  - **C-8:** no revelar si un identificador pertenece a una identidad existente
    (`IMPLEMENTATION_PENDING`).
  - **Auditoría de la vinculación** (D1: quién vinculó qué identidad, a qué empresa y cuándo):
    pendiente de implementación y verificación.
  - **Límites de frecuencia y auditoría** de la búsqueda por identificador (D5): pendientes.
  - Hoy, al vincular una identidad existente, la contraseña enviada por el administrador se descarta
    sin aviso (verificado en código: `identity-provisioning.service.ts:42-57`,
    `identities.repository.ts:50-63`). Debe tenerse en cuenta al diseñar C-8 y el flujo de contraseña
    temporal.
- **Siguen abiertos** (esta reclasificación no los afecta): F19-RBAC-001 y F19-RBAC-003 (registro
  público); F19-RBAC-004, 005, 006 y 007; F19-MASS-001. **FASE 19 continúa NO COMPLETADA.**

## Consecuencias de seguridad y aislamiento

- **Directorio tenant-scoped.** La identidad es global, pero el directorio y la administración
  ordinaria de empleados no cruzan empresas. Una empresa no aprende a qué otras pertenece una
  persona.
- **SuperAdmin no interviene en pertenencias.** Ninguna ruta de plataforma debe aprobar, rechazar ni
  modificar membresías de empleados (D3). La copia del enlace de la invitación inicial (D4) no da
  esa autoridad. Esto deberá demostrarse con pruebas; hoy se afirma por revisión estática de los
  endpoints existentes (ADR-0036).
- **Alcance global de D2.** Un restablecimiento afecta el acceso de la persona a todas sus empresas y
  revoca sus sesiones en todas. Es la consecuencia aceptada de C-1.
- **No hay confianza en el cliente.** El `tenantId` de una sesión se deriva de la membresía
  seleccionada y se revalida en cada solicitud (`TenantGuard`).
- **Enumeración.** Respuestas genéricas, límites y auditoría en autenticación y en la búsqueda del
  identificador al vincular (C-8).
- **Invitación inicial.** Quien posee el enlace puede aceptarlo y fijar la contraseña del
  administrador. Esto ya ocurre hoy (el enlace se entrega al SuperAdmin) y se conserva con la entrega
  manual (D4); se mitiga con caducidad, un solo uso y auditoría. La auditoría de creación, reenvío y
  revocación existe; no se encontró la de la copia del enlace.
- **Telegram.** El canal comercial no cambia. El flujo de correo de invitaciones es independiente y
  Telegram no forma parte de él.

## Comportamiento actualmente implementado (verificado estáticamente)

Lectura estática de código y esquema, 2026-11-11. **No verificado en runtime.** Nada de lo decidido
arriba está implementado salvo lo que aquí se marca como ya existente.

| Área | Situación actual | Evidencia |
| --- | --- | --- |
| Identidad y credencial | `identities` con `email` `NOT NULL` y único por `lower(email)`, que hace de identificador; `password_hash`; estados `active`/`pending_credential`/`disabled`. Sin versión de sesión, sin indicador de cambio obligatorio, sin fecha de cambio de credencial | `apps/api/src/database/schema/14-identity.ts:31-71` |
| Correo verificado | No existe: no hay columna ni flujo de verificación | `14-identity.ts:31-71` |
| Normalización | Solo `trim` + `lowercase` (sin normalización Unicode) | `apps/api/src/auth/util/normalize.ts` |
| Membresías | `identity_id` `NOT NULL`; estados `active`/`disabled`; sin estado de revisión; sin columna de procedencia | `14-identity.ts:79-120` |
| Perfil tenant | `users.email` `NOT NULL`, único `(tenant_id, email)`; `users.password_hash` `NOT NULL`, heredado y sin uso en el login | `apps/api/src/database/schema/02-core.ts:26-43` |
| Aislamiento de tablas de identidad | `app_tenant` no tiene grants sobre `identities` ni `tenant_memberships`; `app_platform` lee/escribe | `14-identity.ts:11-17`; migración `0028` |
| Login y selección | Login por identificador sin `tenantSlug`; selección posterior; JWT con `sub=users.id` e `identityId` | `apps/api/src/auth/services/auth.service.ts:188-270`; `docs/architecture/security.md` |
| Vinculación D1 | `POST /users` busca o crea la identidad por identificador y crea la membresía `active` sin consentimiento; si la identidad ya existe, descarta la contraseña enviada. La respuesta es la misma para identidad nueva y existente; solo hay 409 si el identificador ya existe en la misma empresa | `apps/api/src/core/users/users.service.ts:110-195`; `identity-provisioning.service.ts:42-57`; `identities.repository.ts:50-63` |
| Registro público | `POST /auth/register` es público, crea empresa y administrador y reutiliza una identidad existente; emite sesión | `auth.controller.ts:63-77`; `auth.service.ts:146-178` |
| Restablecimiento y revocación global | No existen. Solo hay revocación por `(tenant, usuario)`; la consulta de refresh por hash no devuelve `createdAt`; no existe el permiso `core.users.reset_global_password`. Tampoco existen `session_version`, `credentials_changed_at`, `identity_id` ni versión en `auth_refresh_tokens`, ni versión en el JWT o en el token de selección, ni flujo de contraseña temporal o cambio obligatorio; la rotación del refresh no es atómica (ver «Diseño técnico de D2», D2-T1 a D2-T7 y D2-F1) | `refresh-tokens.repository.ts:52-56`; `auth.service.ts:286-288`; `refresh-tokens-platform.repository.ts`; `packages/shared/src/index.ts:140-147` |
| `JwtAuthGuard` y `purpose` | Solo reconoce `purpose === 'tenant-selection'` | `common/tokens/access-token-payload.ts:63-65` |
| Backfill `0029` | Crea identidades solo para identificadores con `@`; copia el hash sin filtrar su formato; crea membresía `active` salvo usuarios `disabled`; no registra procedencia | `database/migrations/0029_backfill_identities.sql` |
| Invitaciones | Tabla de plataforma; el enlace se devuelve al SuperAdmin al crear o reenviar; el token es aleatorio y solo se guarda su HMAC (no re-derivable hoy); aceptación y reenvío no son atómicos; sin envío por correo | `15-platform-support.ts:28-87`; `platform-tenant-onboarding.service.ts:60-139,158-180`; `invitation-token.service.ts:31-39`; `auth.service.ts:461,467` |
| Onboarding con identidad activa existente | Membresía activa de inmediato y sin invitación | `platform-tenant-onboarding.service.ts:90,103-107` |
| Eventos | Catálogo de 8 eventos `sales.*`; `AggregateType` cerrado; el dispatcher descarta como terminal todo tipo fuera del catálogo; la prueba contractual exige exactamente 8 tipos `sales.*`; el handler n8n se registra por cada tipo del catálogo | `event-types.ts:11-28`; `domain-event.contracts.ts:12`; `event-dispatcher.service.ts` (`isValidEnvelope`); `event-types.spec.ts:14-21`; `n8n-event-delivery.ts:26-31` |
| Endpoint interno para n8n | No existe | búsqueda de controladores |
| Topología | Caddy publica `/api/*` hacia la API; n8n es infraestructura separada | `infrastructure/caddy/Caddyfile`; `docs/deployment/docker.md:23-31` |
| Workflow de correo de n8n | No localizado en el repositorio (2026-11-11). La documentación n8n describe solo el flujo comercial | `docs/integrations/n8n.md` |
| Auditoría | `PlatformAuditLogService` registra siempre `actor_type = 'platform_admin'`; `audit_log` tiene RLS por empresa | `common/audit/platform-audit-log.service.ts`; `02-core.ts:110-130` |
| Cookies | `SameSite=Lax` | `auth/cookies/auth-cookies.util.ts:20` |
| Soporte | Bajo una sesión de soporte `PermissionsGuard` permite todo `GET` sin comprobar que cada ruta sea de solo lectura | `common/guards/permissions.guard.ts:31-36` |

## Observaciones técnicas pendientes

Ninguna de estas observaciones es un hecho implementado.

### C-1 a C-10

| ID | Prioridad | Observación | Decisión | Estado | Siguiente acción |
| --- | --- | --- | --- | --- | --- |
| C-1 | Alta | Toma de control de identidad global por la combinación D1 + D2 | D1, D2 | `ACCEPTED_RISK` | Implementar y probar los controles compensatorios; mantener visible el riesgo residual |
| C-2 | Alta | Permiso `core.users.reset_global_password`, Administrador exclusivo, prohibición de autorrestablecimiento | D2 | `APPROVED` / `IMPLEMENTATION_PENDING` | Alta del permiso, concesión (incluidas empresas existentes), bloqueo estructural y pruebas |
| C-3 | Media | D3 se limita a membresías heredadas ambiguas sin procedencia demostrable dentro de la migración | D3 | `DECIDED` | Definir criterios exactos de «ambigua» tras una auditoría de datos autorizada |
| C-4 | Alta | Red privada n8n–API y credencial de servicio dedicada, independiente de `N8N_EVENTS_AUTH_TOKEN` | D4 | `APPROVED` / `IMPLEMENTATION_PENDING` | Diseñar topología y despliegue; hoy Caddy publica `/api/*` y n8n es externo |
| C-5 | Alta | **Automatización futura (n8n):** enlace compartido entre SuperAdmin y n8n, custodia de `K_link`, recuperación autorizada y reobtención controlada del enlace, determinación del destinatario del correo (sin incluirlo en el Outbox), expiración y un solo uso en esa integración. **No bloquea la entrega manual** | D4 | `FUTURE_WORK` | Aplazado por decisión expresa del propietario (2026-11-11); retomar solo si se reactiva la automatización |
| C-6 | Media | **Automatización futura (n8n):** evento de invitación en el catálogo, contratos, pruebas y workflow versionado de n8n (el workflow de correo no está en el repositorio). **No bloquea la entrega manual** | D4 | `FUTURE_WORK` | Aplazado por decisión expresa del propietario (2026-11-11); retomar solo si se reactiva la automatización |
| C-7 | Alta | Colisión global entre identificador y correo verificado de otra identidad; canonicalización, índices/constraints y concurrencia | D5 | `FUNCTIONAL_RULE_APPROVED` / `IMPLEMENTATION_PENDING` | Diseñar restricción de unicidad sobre ambos valores y su concurrencia |
| C-8 | Media | Evitar diferencias de respuesta que revelen si una identidad existe, incluida el alta de identidad nueva frente a la vinculación de una existente | D1, D5 | `IMPLEMENTATION_PENDING` | Normalizar respuestas y límites; hoy la creación con contraseña enviada por el administrador ya devuelve el mismo código en ambos casos, pero la contraseña temporal generada por el servidor introduce una diferencia |
| C-9 | Media | Auditoría global del restablecimiento visible a cada empresa afectada sin conceder lectura de `tenant_memberships` de otras empresas | D2 | `IMPLEMENTATION_PENDING` | Diseñar el mecanismo; el servicio de auditoría de plataforma hoy fija el actor como administrador de plataforma. El diseño aprobado (actor administrador de empresa, registro aislado por empresa) es D2-T5; su mecanismo sigue pendiente |
| C-10 | Baja | Contradicciones y afirmaciones obsoletas entre ADR-0033, ADR-0036, ADR-0030 y `database.md`/`security.md`/`api.md` | — | `DOCUMENTATION_DRIFT` | Anotado con notas de vigencia en esta consolidación; los textos históricos no se reescribieron |

### T1 a T11

| ID | Observación | Estado |
| --- | --- | --- |
| T1 | `isKnownEventType` y el dispatcher validan el catálogo antes del handler: un contrato separado no basta. El evento nuevo debe integrarse al catálogo sin debilitar la validación ni modificar los tipos existentes. **Aplica solo a la automatización futura de D4**; la entrega manual no emite evento | `FUTURE_WORK` |
| T2 | No usar jerarquías ni comparaciones de superconjunto de permisos que contradigan ADR-0031/0034 | `DECIDED` |
| T3 | Una membresía pendiente o invitada no debe aparecer como usuario activo en el perfil tenant; falta definir la coordinación entre `users.status` y `tenant_memberships.status` | `TECHNICAL_REVIEW_PENDING` |
| T4 | No promover un identificador con formato de correo a correo verificado sin verificación | `FUNCTIONAL_RULE_APPROVED` |
| T5 | La confirmación de la persona no basta para activar una membresía heredada ambigua; se requiere la decisión del administrador de cada empresa | `DECIDED` |
| T6 | `SameSite=Lax` verificado en código (lectura estática); no es un hallazgo de runtime y no se cambian cookies | Informativo |
| T7 | Revisar en la fase de implementación la discriminación de `purpose` en `JwtAuthGuard` y la ausencia de `createdAt` en la consulta de refresh. Para D2 la versión global (D2-T1) es el mecanismo de revocación; la antigüedad por `createdAt` no lo sustituye | `IMPLEMENTATION_PENDING` |
| T8 | La migración `0029` filtraba identificadores con `@`, y 016-C permitió después identificadores sin forma de correo; se anotaron las afirmaciones obsoletas, la migración no se modifica | `DOCUMENTATION_DRIFT` |
| T9 | Los permisos existentes son `core.users.read/create/update`; el nuevo permiso exacto es `core.users.reset_global_password` | `DECIDED` |
| T10 | ADR-0012 trata Telegram como canal comercial vía n8n; el flujo de invitaciones es distinto y necesita aclaración; el workflow de correo no está construido | `DOCUMENTATION_DRIFT` (aclarado con addendum) |
| T11 | MASS-001: revisar en una fase independiente `variant.cost` (`apps/api/src/catalog/products/dto/variant-fields.dto.ts:48-52`), recibos masivos e importaciones; no resuelto aquí | `TECHNICAL_REVIEW_PENDING` |

### Otros pendientes técnicos derivados de D1–D5

- La API coordina escrituras entre la conexión de plataforma y la de tenant, que no comparten
  transacción (patrón actual: dos pasos con compensación, `users.service.ts:172-192`). No se asume
  atomicidad: hay que diseñar idempotencia, reparación/reenvío y consistencia ante fallos parciales.
  Para el evento de invitación de la automatización futura (aplazada, D4), el ADR-0010 exige «la misma
  transacción» y el evento nacería de una operación de plataforma, por lo que requeriría una excepción
  documentada; la entrega manual no emite evento.
- TTL de la contraseña temporal y almacenamiento seguro de su hash.
- Revocación global: el propietario aprobó el 2026-11-11 `identities.session_version` como fuente única
  (D2-T1 a D2-T7, ver «Diseño técnico de D2»; `APPROVED` — `IMPLEMENTATION_PENDING`). Siguen pendientes de
  diseño los detalles listados allí, entre ellos `identity_id` en el refresh y su backfill, y las
  decisiones de implementación abiertas de D2-F1 (frontera de base de datos del registro idempotente, KMS
  y otras). El diseño de la rotación atómica e idempotente está aprobado (D2-T6, D2-T7, D2-F1); es
  prerrequisito, y el doble uso concurrente actual del refresh (D2-F1) sigue abierto.
- Visibilidad de la auditoría global para cada empresa afectada (C-9).
- Canonicalización, manejo de mayúsculas y caracteres permitidos del identificador global, sin cambiar
  las reglas funcionales aprobadas.
- Revisar `identities.email` como identificador, la necesidad de separar `login_identifier` de
  `verified_email`, y `users.email NOT NULL`; el mecanismo de verificación del correo no está definido.
- Backfill histórico `0029`: no copiar hashes ni fusionar identidades automáticamente; tratamiento de
  `unset:*`, identidades sin correo y membresías ambiguas.
- Estado técnico `pending_review` (o equivalente) sin acceso; qué permiso, si lo hay, usa el
  administrador para aprobar o rechazar; este ADR no aprueba un código de permiso para ello.
- **Registro público de empresas (F19-RBAC-001/003, según las definiciones comunicadas por el
  propietario, no documentadas de otro modo):** el registro público contradice el diseño aprobado de
  que solo SuperAdmin crea empresas y de que el administrador inicial entra por invitación. No se
  resuelve en código aquí; siguen abiertos. **F19-RBAC-002** se trata aparte: ver
  [Trazabilidad de F19-RBAC-002](#trazabilidad-de-f19-rbac-002-decisión-del-propietario-2026-11-11).
  Ningún otro hallazgo F19 se cierra por este documento.
  *(Nota de vigencia 2026-11-12: el propietario aprobó, como decisión de diseño, la retirada definitiva de `POST /auth/register` y
  la invariante de aprovisionamiento; ver los addenda de la misma fecha en [ADR-0030](0030-authentication-foundation.md) y
  [ADR-0036](0036-tenant-onboarding-and-support.md). La implementación sigue pendiente y F19-RBAC-001/003 siguen abiertos.)*
- Verificar que todas las rutas `GET` permitidas bajo una sesión de soporte sean realmente de solo
  lectura (F19-RBAC-007); no se asume.
- Un **código interno de empleado por empresa** es una idea no aprobada.

## Relación con ADR anteriores

| ADR | Relación |
| --- | --- |
| [0033](0033-global-identity-tenant-memberships.md) | **Enmendado.** Se mantiene el modelo (identidad, membresía, perfil). D5 precisa que el identificador no es necesariamente un correo; D1–D3 añaden reglas de vinculación, restablecimiento y revisión. Los textos obsoletos del propio ADR (Decisión 6, «nada lee `identities`») quedan señalados en su addendum |
| [0036](0036-tenant-onboarding-and-support.md) | **Enmendado.** La invitación del administrador inicial es obligatoria y se acepta; la entrega vigente es manual por el SuperAdmin (D4). Sobre «una sola vez, no re-derivable»: sigue siendo el comportamiento actual del código; reobtener el mismo enlace está `TECHNICAL_REVIEW_PENDING`. Límites de autoridad del SuperAdmin (D3, D4). El soporte no cambia |
| [0011](0011-n8n-external-automation.md) | **Enmendado (aplazado).** El callback de n8n a la API por red privada pertenece a la automatización futura de D4 (`FUTURE_WORK`, 2026-11-11); su addendum describe ese diseño aplazado |
| [0010](0010-outbox-pattern.md) | **Aclarado (aplazado).** La excepción de «misma transacción» para el evento de invitación solo aplica si se retoma la automatización; la entrega manual no emite evento |
| [0012](0012-telegram-through-n8n.md) | **Aclarado.** El flujo de invitaciones por correo es distinto del canal comercial Telegram; la decisión de ADR-0012 no cambia |
| [0030](0030-authentication-foundation.md) | **Aclarado.** El login con `tenantSlug` sigue superado por ADR-0033 |
| [0031](0031-role-assignment-escalation-prevention.md) | **Compatible.** Autorización plana sin jerarquía; el autorrestablecimiento se prohíbe con el mismo criterio estructural que ADR-0031 §2 aplica a rol y estado propios |
| [0034](0034-role-permission-self-escalation-prevention.md) | **Compatible.** Sin cambios |
| [0032](0032-platform-admin-authentication.md), [0041](0041-migration-identity-and-history-integrity.md) | Sin cambios. Toda migración que requiera privilegios debe declararse según ADR-0041 |

## Alternativas descartadas

- **Credenciales independientes por empresa, `users` como cuenta autenticable y login con
  `tenantSlug`.** Descartadas por el propietario: contradicen ADR-0033 y la cuenta personal global.
- **Invitación y aceptación para la vinculación ordinaria de empleados.** Descartadas por D1 (la
  vinculación es unilateral).
- **Limitar el restablecimiento global por cantidad de empresas.** Descartado por el propietario
  (D2).
- **SuperAdmin como árbitro de membresías de empleados o con vía de excepción.** Descartado por D3.
- **Correo electrónico como identificador obligatorio.** Descartado por D5.
- **Microservicios o un nuevo broker** para este flujo: sin evidencia que lo justifique (ADR-0001).

## Criterios de aceptación (futuros; ninguno verificado hoy)

| Decisión | Criterio |
| --- | --- |
| D1 | Vincular una identidad existente deja la membresía `active` sin crear una segunda identidad; hay un registro de auditoría con actor, identidad y empresa; un administrador solo ve y administra a las personas de su empresa |
| D2 | El restablecimiento nunca devuelve la contraseña anterior; la temporal se muestra una vez; los tokens previos de la identidad quedan rechazados en todas las empresas; el siguiente login obliga a cambiar; el autorrestablecimiento se rechaza; solo el rol Administrador tiene el permiso |
| D3 | Una membresía pendiente no concede acceso; la decisión de una empresa no cambia la de otra; la confirmación de la persona sola no la activa; ninguna ruta de plataforma decide membresías de empleados |
| D4 | La invitación se crea al crear la empresa; el SuperAdmin obtiene el enlace y lo entrega por un medio externo; el administrador lo acepta una sola vez antes de que venza; entregar o copiar el enlace no crea invitaciones duplicadas; la creación, el reenvío, la revocación y la aceptación se auditan; los eventos comerciales de Telegram no cambian. Los criterios de la automatización (payload del Outbox, endpoint interno, credencial) quedan para el trabajo futuro |
| D5 | Un duplicado por mayúsculas o normalización se rechaza; un identificador no puede coincidir con el correo verificado de otra identidad; los identificadores existentes siguen funcionando; las respuestas de autenticación son genéricas |

## Fuera de alcance

- Un código interno de empleado por empresa (idea futura **no aprobada**).
- Cualquier cambio de código, esquema, migración, despliegue o workflow ejecutable: este ADR es
  documental.
- Cambios al canal comercial de Telegram.
- La automatización de invitaciones por correo mediante n8n (aplazada por decisión expresa del
  propietario, 2026-11-11; ver D4, «Trabajo futuro»).

## Nota (2026-12-16) — D2-F1: corrección provisional de la rotación; D2, D3 y D4 fuera de FASE 19 — `APROBADO` `[C]`

Paquete de decisiones de cierre de FASE 19 aprobado por el propietario el 2026-12-16 `[C]`:

- **D2-F1 / D2-T7 — corrección provisional `IMPLEMENTADO` · `VERIFICADO` (límites en el registro).** La reclamación del refresh
  token del tenant es **atómica y condicional**: `UPDATE … SET revoked_at = now() WHERE tenant_id = ? AND id = ? AND revoked_at IS
  NULL AND expires_at > now() RETURNING id` (`RefreshTokensRepository.claimForRotation`). La base de datos decide el único ganador.
  La perdedora (solicitud concurrente o replay posterior) recibe el 401 genérico, y se revocan todas las sesiones del usuario
  (diseño D / H-1, «replay ambiguo → rechazo y revocación»), igual que el plano de plataforma. Prueba de integración con 4
  refrescos simultáneos en 5 rondas: exactamente una sesión emitida por ronda.
- **Lo que no se implementó** (sigue `APPROVED` — `IMPLEMENTATION_PENDING`): la arquitectura A completa, es decir, el plano de
  plataforma, el registro idempotente cifrado (B, F), la recuperación idempotente que distinguiría dos pestañas legítimas de un
  replay (D2-T6), la coordinación entre pestañas (E) y la auditoría G. **Riesgo residual:** dos pestañas que refrescan en el
  mismo instante cierran la sesión del usuario (fallo seguro). El cliente web ya hace un único refresco por pestaña. La
  corrección provisional no impide la arquitectura A.
- **D2 (restablecimiento global), D3 y D4 salen de FASE 19** y pasan a FASE 20 o posterior, con su estado actual. D2 sigue
  bloqueado por la arquitectura A de D2-F1. RP-1.d queda satisfecho en sus condiciones (a) y (b), porque `POST /auth/register` está
  retirado y verificado; eso no desbloquea D2 por sí solo.
