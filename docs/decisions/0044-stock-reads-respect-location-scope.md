# ADR-0044: Stock Reads Respect the User's Authorized Location Scope; Inventory Truth Is Tenant-Wide, Visibility Is Not

## Estado

**Accepted — policy approved; implementation pending.**

**La política está aprobada, pero el código todavía no la implementa.** Hoy las lecturas de existencias
siguen siendo tenant-wide para cualquier titular de `inventory.view`. Este ADR es **documental**: no describe
código escrito para estas decisiones, no autoriza código, DDL, migraciones ni despliegue, y nada de lo que
contiene se ha ejecutado ni verificado en ejecución.

Este ADR:

- **Aclara** [ADR-0040](0040-seller-scope-for-order-derived-operations.md) (su afirmación «stock is tenant-wide inventory
  truth»), sin editarlo. ADR-0040 conserva su texto.
- **Completa** la semántica de *lectura* que [ADR-0024](0024-location-scoped-authorization.md) no definió (ADR-0024 definió el
  guardián para acciones). El comportamiento por defecto sin asignaciones es el de
  [ADR-0035](0035-location-scope-deny-by-default.md) (cero filas = denegar, con la excepción del Administrador fundador).
  Ninguno de los dos se edita.

### Convenciones de estado usadas en este documento

| Etiqueta | Significado |
| --- | --- |
| `APROBADO` | Decisión expresa del propietario. No se reabre aquí. |
| `PENDIENTE` | Cuestión abierta. **No** es una decisión; ningún valor sugerido en este documento la resuelve. |
| `ACCEPTED_RISK` | Riesgo conocido, aceptado expresamente por el propietario. No significa resuelto ni mitigado. |
| `IMPLEMENTADO` / `VERIFICADO` | **Ninguna** decisión de este ADR tiene hoy ese estado. |
| Observación técnica del REVIEW | Lectura estática del código o la documentación durante el REVIEW. **No** es evidencia ejecutada ni decisión. |

**Nomenclatura.** `P1`–`P5` son las decisiones de política. `D1` y `D2` son las **entregas** de implementación,
identificadas como `WSR-H6-D1` y `WSR-H6-D2`; **no** guardan relación con las decisiones D1–D5 de
[ADR-0043](0043-global-identity-and-tenant-memberships.md). `P-A`–`P-E` son las cuestiones pendientes de la sección
[Decisiones pendientes](#decisiones-pendientes-p-ap-e). El hallazgo de origen es `WSR-H6`
(`docs/roadmap/pending-register.md`).

## Contexto

Las rutas de lectura de existencias exigen únicamente el permiso `inventory.view`. Según la lectura estática del
REVIEW, ninguna de ellas llama a `LocationAuthorizationService.resolveReadScope` ni a `canAccess`: un usuario cuyo
alcance de ubicación está restringido puede leer saldos, movimientos, kardex, transferencias y agregados de
ubicaciones que no tiene asignadas. Es una exposición **intra-tenant**; el aislamiento entre tenants (RLS y
`tenantId` del contexto autenticado) es un control distinto y no se examina aquí.

Según la lectura estática del REVIEW anterior (no una auditoría exhaustiva), las lecturas de órdenes, devoluciones,
pagos y reportes de ventas ya estrechan su resultado por las ubicaciones asignadas. El inventario es la excepción: ADR-0024 definió el guardián solo para acciones (escrituras), y ADR-0040
describe el stock como verdad tenant-wide del inventario. Esa frase es correcta para la **verdad** del inventario
(la cantidad física existe con independencia de quién la ve) pero no establece qué debe **ver** cada usuario.

`GAP-INV-LOCATION-SCOPE` (`docs/architecture/frontend/f17-gaps.md`) dejaba la decisión abierta («should reads be
assignment-scoped?»). El propietario la ha decidido en los términos siguientes.

## Decisión

### P1 a P5 — política `APROBADO`

- **P1.** Las lecturas de existencias con `inventory.view` respetan el alcance de ubicación del usuario. Tener
  `inventory.view` no concede visibilidad tenant-wide a un usuario restringido.
- **P2.** Los agregados se calculan **después** de aplicar el alcance autorizado, dentro de cada subconsulta por
  variante (si no, `outOfStockCount` y `missingCostCount` filtrarían información). `outOfStockCount` pasa a
  significar «sin existencias dentro del alcance». Un agregado de almacén parcialmente autorizado refleja solo la
  parte visible; el contrato debe decirlo.
- **P3.** La primera entrega (`WSR-H6-D1`) adelanta los canales laterales que permitirían reconstruir datos de
  ubicaciones no autorizadas (exportaciones, resúmenes, filtros de catálogo, `stockByLocation`, etiquetas de
  movimientos, `warehouseId`, transferencias y sus respuestas de escritura).
- **P4.** Semántica de **cero asignaciones** (usuario restringido sin ninguna ubicación asignada):
  - Listas sin ubicación explícita: **200**, lista vacía y totales en cero.
  - Ubicación explícita no autorizada: **403** uniforme (la misma respuesta para ubicación inexistente, de otro
    tenant o no asignada).
  - Balance por id fuera del alcance: **404**.
  - `products-in-stock`, que exige ubicación: **403**.
  - **Excepción del catálogo:** `GET /reports/product-catalog` conserva los productos permitidos por
    `products.view` con `availableQuantity = 0`. El catálogo no se vacía.
- **P5.** ADR-0040 permanece intacto. ADR-0044 aclara que *la verdad del inventario es tenant-wide; la visibilidad
  no lo es*. Los ejes son distintos: ADR-0040 trata el alcance del vendedor sobre operaciones derivadas de órdenes;
  este ADR trata el alcance de ubicación sobre las lecturas de existencias. Para lectores restringidos por ubicación,
  P1 y E2 establecen aquí qué filas y etiquetas de existencias son visibles. Esto no altera las reglas de alcance del
  vendedor de ADR-0040 §5. Si se considera que esta política modifica la visibilidad de filas descrita en ADR-0040 §5,
  deberá decidirse por separado si corresponde anotar ese ADR en una unidad documental posterior.

### Alcance global y convención `locationIds: []` — `APROBADO`

- Solo el **Administrador fundador** obtiene alcance global: `roles.name = 'Administrador' AND is_system_default = true`,
  que la implementación deberá comprobar en cada petición, como hace hoy `LocationAuthorizationService` según la
  lectura estática del REVIEW (no verificado en ejecución); es la excepción de ADR-0035.
  Un rol personalizado llamado «Administrador» **sigue restringido**.
- `locationIds: []` significa «nada es visible», **nunca** «sin filtro». Se comprueba la **presencia** del parámetro,
  no su longitud. El array vacío se traduce a un predicado SQL falso.
- En SQL crudo la condición se aplica **dentro de las subconsultas pertinentes**, no solo en el `WHERE` exterior.
- No se depende del comportamiento no verificado de `inArray(col, [])`.

> **Nota (2026-12-08):** la frase «solo el Administrador fundador obtiene alcance global» se refiere a los **usuarios del tenant**. Las
> sesiones de soporte de [ADR-0036](0036-tenant-onboarding-and-support.md) tienen una excepción propia, separada de esta: véase el
> addendum de 2026-12-08 al final de este documento («Excepción de alcance propio de las sesiones de soporte»). Texto histórico sin cambios.

### Entrega `WSR-H6-D1` — once superficies más la extensión 7b — `APROBADO`

| # | Superficie |
| --- | --- |
| 1 | `GET /inventory/balances` y `GET /inventory/balances/:id` |
| 2 | `GET /inventory/products-in-stock` y `/variants` |
| 3 | `GET /inventory/movements` |
| 4 | `GET /reports/kardex` y su exportación, incluido `stockByLocation` |
| 5 | `GET /reports/inventory-summary` |
| 6 | `GET /reports/movements-summary` |
| 7 | `GET /inventory/transfers` y `GET /inventory/transfers/:id` |
| 8 | `GET /reports/product-catalog` |
| 9 | `GET /inventory/transfers/export` |
| 10 | `GET /reports/product-catalog/export` |
| 11 | `GET /reports/transfers-summary` |
| **7b** | Respuestas de escritura de transferencias (`create`, `approve`, `prepare`, `dispatch`, `receive`, `cancel`) y replay idempotente de `receive` |

Los permisos de **operación** no cambian por esta decisión: la autorización para leer y la autorización para
operar siguen siendo conceptos separados.

### Visibilidad de transferencias (V-B) — `APROBADO`

- Acceso a **un** extremo (origen o destino): la transferencia es visible desde ese extremo, con la contraparte
  enmascarada.
- Acceso a **ambos** extremos: documento completo.
- Acceso a **ninguno**: detalle 404 y ausencia en las listas.
- La política se aplica a DTO, listas, detalle, exportaciones y respuestas de escritura. Ningún campo alternativo
  debe revelar indirectamente la contraparte.
- **Lector de solo destino:** `notes = null`, `requestedBy = null`, `dispatchedBy = null`, `approvedBy = null`;
  `quantityRequested` se conserva. Solo cuentan los campos de actor que existen en el contrato actual
  (`requestedBy`, `approvedBy`, `dispatchedBy`); no hay `receivedBy` ni `cancelledBy`.
- Los campos de estado y cantidades que el receptor necesita para gestionar la recepción siguen disponibles sin
  revelar datos de la contraparte.
- Los filtros, la paginación y los conteos no deben permitir inferir transferencias o extremos no visibles.

### Etiquetas de movimientos y kardex (E2) — `APROBADO`

- Cuando el **origen no es visible**: `code = null` y `referenceLabel = "Transferencia"`. Cuando es visible se
  conservan el código y la referencia completa.
- La visibilidad depende del `sourceLocationId` de la **transferencia referenciada**, no de la ubicación de la fila
  del ledger.
- El alcance se resuelve **una vez por petición**; no se llama a `canAccess` por fila y se evita el N+1.
- En el kardex se conservan los sufijos `(salida)` y `(entrada)` sobre la etiqueta enmascarada, sin revelar el
  código ni la ubicación contraparte.
- Se aplica a movimientos, kardex, DTO de transferencias, exportaciones, respuestas de escritura y cualquier
  presentación derivada.

*Observación técnica del REVIEW (no es decisión):* hoy el kardex ya compone «Transferencia (salida)» /
«Transferencia (entrada)» cuando no resuelve el código, y el sufijo se deriva del tipo de movimiento. En movimientos
el campo se omite cuando no hay código, de modo que `referenceLabel = "Transferencia"` supone un cambio de contrato.
Un consumidor no podrá distinguir «enmascarado» de «no resuelto» salvo que el contrato lo prevea.

### Respuestas de escritura de transferencias (extensión 7b) — `APROBADO`

- Las respuestas de `create`, `approve`, `prepare`, `dispatch`, `receive` y `cancel` se construyen aplicando el
  alcance **actual** del lector (V-B y E2 de forma uniforme).
- No devuelven el documento completo por el mero hecho de ser una escritura y no dependen de que el llamante sea el
  creador.
- Los permisos de operación no cambian. **`create` no gana ninguna regla de autorización sobre el destino**; añadirla
  sería un cambio de permisos y requeriría su propio ADR.
- *Consecuencia funcional:* un usuario con acceso solo al origen puede elegir un destino al crear (el flujo actual lo
  permite) pero **no lo verá** en la respuesta ni en las lecturas posteriores, porque queda enmascarado.
- **Regla de diseño:** no se emite ningún 409 que revele estado interno antes de la autorización pertinente. **Estado actual (lectura de código, no una prueba):** la regla no se cumple hoy en todas las operaciones. En `approve` y `cancel` el `409` incluye el estado actual de la transferencia en el mensaje y, además, permiten inferir existencia o estado por la diferencia entre `200`, `404` y `409` (lectura estática, no reproducido); ambas cosas se interpretan dentro del aspecto de exposición de **P-D** y siguen abiertas. En `prepare`, `dispatch` y `receive` el `409` con el estado actual se lanza antes de la comprobación de acceso de ubicación (`assertAccess`); esa observación **queda fuera de P-D y de las aceptaciones de 2026-12-10, no está resuelta aquí y requiere una decisión expresa del propietario**. Para `approve` y `cancel`,
  cuya operación hoy no exige directamente acceso de ubicación (`approve` hereda la comprobación de acceso al
  origen mediante `doPrepare` **solo cuando el flujo del tenant omite el paso «Preparar»**; si el tenant lo exige,
  `approve` no tiene comprobación de ubicación; y `cancel` en estado `preparing` libera las reservas del origen sin
  comprobarla), el residual que esto deja se trata en **P-D** y no se resuelve aquí.
- Si el llamante no ve ninguno de los extremos, la respuesta es **mínima**, sin datos de la contraparte ni estado
  interno.
- La decisión no cambia automáticamente quién puede ejecutar `approve` ni `cancel` (véase P-D).

### Idempotencia de `receive` (opción A) — `APROBADO`

- Se almacena un **resultado canónico mínimo** (por ejemplo `transferId` y `receiptId`) más la información necesaria
  para validar la repetición.
- El **id de la transferencia entra en el hash** de idempotencia.
- Se comprueba el **acceso al destino antes** de devolver un replay.
- La respuesta se **reconstruye con el alcance actual del lector**. Nunca se reproduce un cuerpo completo
  almacenado con la visibilidad del primer usuario, y enmascarar al guardar no sustituye a reconstruir.
- Una clave usada por otro usuario no puede servir para recuperar la respuesta de una transferencia no autorizada.
- El resultado original y el replay deben ser coherentes.

*Evaluación técnica del REVIEW (no es evidencia de implementación):* según la lectura estática de
`idempotency_keys` (`requestHash` texto, `responseBody` jsonb sin forma fija, `responseStatus` entero, sin CHECK
sobre el cuerpo), el diseño parece caber en las columnas actuales **sin migración**; bastaría un cambio de aplicación
en `TransfersService.receive`. Según la migración 0011, `app_tenant` recibe SELECT, INSERT y DELETE, pero no UPDATE;
no se han revisado aquí todas las migraciones posteriores para confirmar el estado efectivo actual. Otros
servicios (`bulk-receipts`, `orders.create`, `sales_return.*`) comparten la tabla y, según una observación heredada
del REVIEW que no se ha releído en esta pasada, dependen de que su cuerpo almacenado sea la respuesta completa; no
deben verse afectados. Si la implementación acabase necesitando una
migración, deberá declararse y tramitarse como trabajo aparte, nunca como parte de un APPLY documental.

**El tratamiento de las filas heredadas durante el TTL de 48 horas está `PENDIENTE` (P-C).** Este ADR no lo decide.

### `warehouseId` en `inventory-summary` — `APROBADO`

- Se intersecta con el alcance autorizado y la respuesta es siempre 200 con ceros cuando no hay intersección.
- Almacén sin ubicaciones autorizadas: totales en cero y `buckets: []`.
- Almacén parcialmente autorizado: suman solo las ubicaciones autorizadas; los totales reflejan únicamente la parte
  visible.
- Almacén inexistente o de otro tenant: respuesta indistinguible (200 con ceros).
- `locationId` explícito no autorizado: 403 uniforme.
- Administrador fundador: alcance global.
- No se introduce ninguna consulta de membresía del almacén que convierta el filtro en un oráculo de existencia.

### `transfers-summary` con `groupBy=destination` — `APROBADO`

- Se agregan las transferencias visibles según V-B.
- Los destinos fuera de alcance se colapsan en **un único bucket** `Destino no visible`, sin nombres ni ids de los
  destinos ocultos.
- `totals` coincide con la suma de los buckets.
- Filtros, paginación y conteos no pueden actuar como oráculo.

## Riesgo aceptado: metadatos estructurales (`ACCEPTED_RISK`)

El propietario acepta expresamente que, en esta fase:

- `GET /locations` y `GET /warehouses` **quedan sin alcance**: un usuario restringido puede enumerar nombres, códigos
  y estructura de ubicaciones y almacenes que no tiene asignados. Es metadato estructural fuera de P1.
- El campo `address` de los almacenes se limitará a usuarios con `warehouses.manage` (requisito de la política,
  **pendiente de implementar**; no se ha verificado el comportamiento actual).
- Esta aceptación **no concede** visibilidad de cantidades, movimientos, transferencias ni existencias.
- `GET /qr-codes/resolve/:code` y la plantilla de importación **permanecen en D2**. Este ADR **no** afirma que sean
  seguros ni que hayan sido auditados.

`ACCEPTED_RISK` no significa resuelto ni mitigado por completo.

## Entrega `WSR-H6-D2` — abierta, no exhaustiva

D2 recoge lo que D1 no cubre. **Sigue abierta** y la lista siguiente no es exhaustiva. Mientras D2 siga abierta,
`WSR-H6` no se cierra.

- `GET /cart` y `availableAtLocation` tras revocar asignaciones.
- Mensajes 409 que revelan stock físico tenant-wide.
- `GET /qr-codes/resolve/:code`.
- Plantilla y endpoints de importación.
- Servicios y repositorios no auditados: customers, users, roles, categories, attributes, product-images,
  platform-tenants y tenant-settings.
- Consultas de sales, returns y approvals no revisadas una a una.
- RLS de las tablas de inventario, no inspeccionada.
- Otros canales laterales identificados, por ejemplo los ids de ubicación contenidos en el estado posterior del
  registro de auditoría de transferencias (observación del REVIEW, sin evaluar).

## Decisiones pendientes (P-A–P-E)

Ninguna de estas cuestiones es una decisión del propietario. Los valores que el REVIEW sugirió (por ejemplo `null`
para los ids de ubicación o 404 para el extremo equivocado) son **propuestas no aprobadas**. No bloquean la
redacción de este ADR, pero sí su implementación.

| Id | Cuestión | Estado |
| --- | --- | --- |
| **P-A** | Valor de enmascaramiento de `sourceLocationId` y `destinationLocationId` y contenido de `items[]` para lectores de un solo extremo. | `PENDIENTE` |
| **P-B** | Respuesta 404 o 403 cuando el lector ve el extremo equivocado en `prepare`, `dispatch` y `receive`. | `PENDIENTE` |
| **P-C** | Tratamiento de las filas heredadas de `transfer.receive` durante el TTL de 48 horas. Dos riesgos **inferidos por lectura estática, no reproducidos mediante pruebas y no confirmados en ejecución**: (i) un reintento legítimo podría recibir un 409 por usar un hash distinto del almacenado; (ii) si no se distinguiera el formato, podría reproducirse un cuerpo antiguo completo. No son decisiones aprobadas ni comportamientos confirmados. El REVIEW evaluó varias opciones; **ninguna está aprobada**. Observaciones de lectura estática: el repositorio de claves no compara `expiresAt` al buscar; no se localizó ningún proceso de purga de claves expiradas (búsqueda por patrones en `*.ts`, `*.sql`, `*.sh`, `*.yml`, `*.json` y `*.mjs` del repositorio, incluidos `apps/api`, `tools` y `database`, con exclusión de dependencias y artefactos generados; los patrones de planificación se buscaron solo en `apps/api/src` y `tools`; la búsqueda **no descarta** mecanismos externos al repositorio, como infraestructura o servicios externos); y la ruta de transferencias no toma ningún bloqueo de la clave en `receive`, a diferencia de `bulk-receipts`. Ambos puntos deben evaluarse al diseñar la implementación. La conducta actual afecta además a **todas las claves de `transfer.receive`, no solo a las filas heredadas**, porque lo aprobado en «Idempotencia de `receive` (opción A)» aún no está implementado (lectura estática). **Incluye un subhallazgo vinculado: el replay previo a la autorización** (véase la nota de 2026-12-11 bajo esta tabla), **que no está cubierto por el `ACCEPTED_RISK` de esta fila** (precisión añadida el 2026-12-11): sigue abierto, sin aceptación de riesgo propia y se resuelve dentro de la corrección de P-C. `ACCEPTED_RISK` **solo para publicación** (nota de 2026-12-10 bajo esta tabla). | `PENDIENTE` (abierto) |
| **P-D** (integridad) | Residual de autorización por ubicación en `approve` y `cancel`: **riesgo de integridad** por operaciones sobre transferencias de ubicaciones ajenas. `approve` hereda el control de acceso al origen mediante `doPrepare` **solo cuando el flujo del tenant omite el paso «Preparar»**; `cancel` en estado `preparing` libera las reservas del origen (lectura de código, no una prueba). No puede cerrarse sin cambiar permisos. `ACCEPTED_RISK` **solo para publicación** (nota de 2026-12-10 bajo esta tabla). | `PENDIENTE` (abierto) |
| **P-D** (exposición de información) | Aspecto de exposición de información del mismo residual: `approve` y `cancel` son permiso-only; quien los tenga y no vea ningún extremo podría inferir existencia o estado por 200, 404 o 409, y `cancel` en `preparing` libera reservas de un origen que el llamante no ve. No puede cerrarse sin cambiar permisos. `ACCEPTED_RISK` **solo para publicación** (nota de 2026-12-10 bajo esta tabla). | `PENDIENTE` (abierto) |
| **P-E** | `GET /cart` (`availableAtLocation`) y los demás canales de D2. | `PENDIENTE` |

*Nota (2026-12-10) — aceptación de riesgo de P-C y de los dos aspectos de P-D `[C]`* (comunicada por el propietario el 2026-12-10, sin evidencia primaria preservada). Actualiza, sin editarla, la frase «Ninguna de estas cuestiones es una
decisión del propietario» solo en cuanto a lo siguiente:

El propietario acepta cada uno de estos tres riesgos (`ACCEPTED_RISK`) **exclusivamente para publicación**:

- **P-C:** abierto y sin corregir. Su corrección es **obligatoria antes de cualquier despliegue real, incluidos staging y piloto**. **Precisión añadida el 2026-12-11 (la aceptación del 2026-12-10 no cambia): esta aceptación no se extiende al subhallazgo de idempotencia de P-C** (replay de una clave coincidente antes de la autorización; nota de 2026-12-11 más abajo): el subhallazgo no tiene aceptación de riesgo propia.
- **P-D, riesgo de integridad:** abierto y sin corregir. Su corrección es **obligatoria antes de cualquier despliegue real, incluidos staging y piloto**.
- **P-D, exposición de información:** abierto y sin corregir. Su **corrección o resolución** es **obligatoria antes de cualquier despliegue real, incluidos staging y piloto**. La aceptación comprende únicamente la publicación de la historia reconstruida y sus documentos.

Alcance de estas aceptaciones:

- **No son una corrección** ni evidencia de corrección técnica, y las cuestiones de diseño de la tabla siguen sin decidirse.
- No se extienden a otros riesgos, endpoints, operaciones o comportamientos.
- No autorizan **ningún despliegue** ni modifican la restricción de publicación de [ADR-0036](0036-tenant-onboarding-and-support.md), que sigue vigente.
- Estos tres riesgos, junto con U-R2, están enlazados desde `PREDEPLOY-01` del [registro de pendientes](../roadmap/pending-register.md) (sección K). El enlace no cambia ningún estado, no amplía las aceptaciones y no cierra nada.

*Nota (2026-12-11) — `prepare`, `dispatch` y `receive` fuera de P-D `[C]`* (decisión comunicada por el propietario; sin evidencia primaria preservada). El `409` con el estado actual que `prepare`, `dispatch` y `receive` emiten antes de `assertAccess` (observación de lectura estática, mencionada en la regla de diseño de más arriba) **queda fuera del alcance de P-D**. Se registra como un pendiente independiente y abierto, con la referencia provisional `[pendiente independiente: 409 antes de autorización]` (no es un identificador formal aprobado), en el [registro de pendientes](../roadmap/pending-register.md). Su evaluación independiente está pendiente y **no existe aceptación de riesgo** para ese comportamiento: no lo cubren las aceptaciones de 2026-12-10 ni su corrección está resuelta. No cambia P-C, P-D (en ninguno de sus dos aspectos), la descripción de `approve` y `cancel` ni la restricción de publicación de [ADR-0036](0036-tenant-onboarding-and-support.md).

*Nota (2026-12-11) — subhallazgo de P-C: replay de una clave coincidente antes de la autorización `[C]`* (ratificado y precisado por el propietario; la fecha exacta de ratificación no está establecida y 2026-12-11 es solo la fecha de registro; sin evidencia primaria preservada). Es un subhallazgo **vinculado a P-C**, no un pendiente independiente; no tiene ID formal ni severidad asignada. Su ubicación dentro de la documentación de P-C es solo de trazabilidad y **no implica aceptación alguna**. Es distinto del tratamiento de las filas heredadas durante el TTL de 48 horas, que describe la fila P-C, y complementa la inferencia (b) de P-C del registro (misma clave y cuerpo para otra transferencia; no se compara ni transferencia ni actor) con el ángulo del orden respecto a la autorización, sin repetirla ni sustituirla. Se vincula a «Idempotencia de `receive` (opción A)», una decisión de diseño `APROBADO` documentada en este ADR, **no** evidencia de implementación y sin cambios, que exige comprobar el acceso al destino **antes** de devolver un replay. Trazabilidad: el [registro de pendientes](../roadmap/pending-register.md) lo recoge en la entrada `WSR-H6-LOCATION-SCOPE` (sección A), en su bloque de P-C.

- **Lectura de código (2026-12-11; no es una prueba; nada se ejecutó):** los guards globales se registran en este orden: autenticación, validación del tenant, CSRF y permiso de ruta (`apps/api/src/common/common.module.ts:42-45`; el permiso `inventory.transfers.receive` está en `transfers.controller.ts:114`), de modo que se ejecutan **antes** de llegar a `TransfersService.receive`. En el servicio, la consulta de idempotencia por tenant, scope y clave (`transfers.service.ts:414`) va **antes** de `lockById` (`:422`) y de `assertAccess` sobre el destino (`:430`). Una clave coincidente con el mismo hash devuelve el `responseBody` almacenado (`:419`); con otro hash lanza un `409` (`:416-417`). La tabla `idempotency_keys` no tiene columna de actor ni de identificador de transferencia (no hay campos de titularidad); su `responseBody` sí contiene la respuesta de la primera recepción y un replay coincidente puede devolverla (`apps/api/src/database/schema/11-idempotency.ts:10-19`). El hash es `sha256(JSON.stringify(dto))` sobre el cuerpo de la solicitud (`transfers.service.ts:33-35`, `:413`), no sobre la transferencia de la URL, según la implementación inspeccionada. Por lectura, una clave coincidente puede devolver la respuesta almacenada antes de comprobar el acceso al destino, antes de resolver la transferencia solicitada y sin comparar el actor.
- **Precondiciones del comportamiento descrito, según la lectura (no reproducidas):** (1) la solicitud se procesa en el contexto del tenant (`withTenantTransaction(tenantId, …)` y la consulta filtra también por `tenantId`: `transfers.service.ts:409`, `idempotency-keys.repository.ts:30`); (2) la solicitud ya superó los guards globales y el permiso de ruta; (3) el solicitante envía una `Idempotency-Key` ya almacenada para el scope `transfer.receive` **y** un cuerpo con hash idéntico, lo que presupone conocer la clave y el contenido de la primera solicitud; el código no compara quién creó la clave; (4) la consulta precede a `lockById` y a `assertAccess`. Un replay con el **mismo** hash devuelve la respuesta almacenada; con hash **distinto** devuelve un `409` y ninguna respuesta almacenada.
- **Alcance declarado de aislamiento por tenant de la tabla (lectura del esquema y lectura estática de las migraciones `0011_idempotency.sql` y `0012_fix_tenant_isolation_nullif.sql` y de `11-idempotency.ts` y `_policies.ts`; no se inspeccionó ninguna base de datos real; `[NV]` = no verificado, `NO VERIFICADO` en la leyenda de etiquetas de evidencia de [docs/roadmap/pending-register.md](../roadmap/pending-register.md)):** `idempotency_keys` tiene RLS declarado como habilitado en el esquema (estado efectivo en la base de datos `[NV]`) y una política permisiva `FOR ALL` para el rol de la aplicación, con `USING` y `WITH CHECK` de `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` (la expresión está en `apps/api/src/database/schema/_policies.ts:29-30`, dentro del helper `tenantIsolationPolicy` de `_policies.ts:24-31`; `apps/api/src/database/schema/11-idempotency.ts:24` solo invoca ese helper y `:25` llama a `.enableRLS()`, que declara RLS como habilitado en el esquema y no es evidencia de FORCE RLS). Por lectura, el alcance declarado de esa política es aislar filas **solo por tenant**; que las aísle efectivamente en una base real depende del estado efectivo del RLS, que es `[NV]`, de modo que no se afirma aislamiento efectivo demostrado. El alcance declarado (la política), la configuración de RLS declarada en el esquema y en las migraciones, y el comportamiento efectivo en una base real son tres cosas distintas. No decide por ubicación de destino ni por actor, de modo que no sustituye a `assertAccess`, y no se afirma ninguna otra garantía. **Declaración estática de FORCE RLS (precisión añadida el 2026-12-11):** `database/migrations/0011_idempotency.sql:20` declara `ALTER TABLE "idempotency_keys" FORCE ROW LEVEL SECURITY`; es una declaración en un archivo de migración, leída estáticamente, y no demuestra que la migración se aplicara en ninguna base concreta. Si FORCE RLS está efectivamente en vigor en una base real es `[NV]`. **Otras declaraciones estáticas del nivel (1), leídas directamente en el mismo archivo (precisión añadida el 2026-12-14):** `0011_idempotency.sql:15` declara `ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY`; `0011_idempotency.sql:24` declara `GRANT SELECT, INSERT, DELETE ON idempotency_keys TO app_tenant` y `:26` declara `GRANT SELECT ON idempotency_keys TO app_platform`. Son declaraciones en un archivo de migración: no demuestran que la migración se aplicara, no dicen nada sobre los atributos reales de ninguno de los dos roles, y un `GRANT` no es evidencia de que el RLS esté activo. Los privilegios declarados para los dos roles son distintos (`app_tenant`: SELECT, INSERT, DELETE; `app_platform`: solo SELECT). La única política que declara `0011_idempotency.sql` (`:17`) es `TO "app_tenant"`; una lectura completa de ese archivo no muestra ninguna política declarada en él para `app_platform`. La política de aislamiento no debe atribuirse automáticamente a `app_platform`, y la ausencia de una política para él en esta migración no demuestra por sí sola cómo se comporta ese rol: su acceso efectivo, atributos, membresías y comportamiento frente al RLS son `[NV]`. **Declaración estática del atributo del rol (precisión añadida el 2026-12-14):** `database/migrations/0000_extensions_and_roles.sql:42` declara `CREATE ROLE app_platform WITH LOGIN BYPASSRLS` (leída directamente). Es una declaración del nivel (1) en un archivo de migración y nada más: no demuestra que la migración se aplicara, que el rol exista con esos atributos en alguna base real, que la aplicación use ese rol, ni que haya ocurrido ninguna lectura entre tenants. **Alcance de la declaración de creación (precisión añadida el 2026-12-14):** esa sentencia está dentro de un bloque `DO` (`0000_extensions_and_roles.sql:39-45`) que crea `app_platform` con `LOGIN BYPASSRLS` solo si todavía no existe un rol con ese nombre. Si el rol ya existe, la guarda `IF NOT EXISTS` no ejecuta ninguna modificación de sus atributos: el bloque no tiene rama `ELSE` ni un `ALTER ROLE` que normalice un rol preexistente. Por tanto, la declaración de creación no demuestra ni impone los atributos, membresías, propiedad o privilegios efectivos de un rol preexistente, y el estado efectivo debe comprobarse en el clúster (instancia) PostgreSQL destino para los atributos y las membresías de los roles, que son objetos del clúster, y en la base de datos destino para las ACL y la propiedad de las tablas y otros objetos. Ninguna de estas comprobaciones se ha realizado para esta entrada. Siguen `[NV]`: `rolbypassrls`, `rolcanlogin`, `rolsuper` y demás atributos efectivos; las membresías; la propiedad de los objetos; las ACL de tablas y columnas; y el rol con el que autentica realmente la credencial de plataforma. No se afirma aquí que `app_platform` tenga ahora `BYPASSRLS` ni que carezca de él. **Consecuencia condicional (no es un hallazgo de exposición):** *si* el atributo `BYPASSRLS` está efectivamente activo para ese rol, PostgreSQL permite que un rol con ese atributo omita las políticas RLS que de otro modo le serían aplicables; combinado con el privilegio declarado `GRANT SELECT ON idempotency_keys TO app_platform` (`0011_idempotency.sql:26`), eso sería un riesgo potencial de lectura de filas de `idempotency_keys` de distintos tenants, sujeto a las condiciones reales de acceso y al uso real del rol. Se mantienen separadas cinco cosas: (i) el privilegio declarado (`0011_idempotency.sql:26`), (ii) el atributo declarado (`0000_extensions_and_roles.sql:42`), (iii) el comportamiento condicional de PostgreSQL, (iv) el estado efectivo del rol y (v) su uso real; (iv) y (v) son `[NV]` cada uno. No se ha demostrado ninguna exposición efectiva, explotación, acceso real ni incidente, y aquí no se propone ni se realiza ningún cambio de código, roles, privilegios, políticas o migraciones. Una búsqueda de texto en las migraciones, limitada a líneas sueltas que nombran `idempotency_keys` junto con `GRANT` o `REVOKE`, encontró dos sentencias `GRANT` explícitas que nombran la tabla (`0011_idempotency.sql:24` y `:26`). Esa búsqueda y la lectura directa posterior también encontraron líneas de comentario en otras dos migraciones, `0026_sales_permissions.sql:13-14` y `0027_sales_returns_permissions.sql:18-20` (todas esas líneas leídas directamente), que hacen referencia a privilegios establecidos antes. En cada rango, la primera línea (`0026:13`, `0027:18`) dice, como comentario, que allí no se añade ningún `GRANT` nuevo, y la última (`0026:14`, `0027:20`) menciona, como comentario, `idempotency_keys` junto a la migración 0011 en una frase sobre privilegios establecidos antes. Esa redacción menciona `idempotency_keys` junto a la migración 0011 dentro de una lista de privilegios establecidos antes. Por separado, el contenido de `0011_idempotency.sql` sí declara privilegios sobre ella (`:24` y `:26`), pero una declaración en un archivo de migración no demuestra que esas sentencias se ejecutaran en ninguna base concreta, y los privilegios efectivos siguen `[NV]`. Los comentarios de `0026` y `0027` contienen una afirmación textual sobre privilegios establecidos antes, en la que se menciona `idempotency_keys`; esa afirmación no es prueba de que la migración se ejecutara, no es una identificación inequívoca del rol que tiene esos privilegios y no es una comprobación de privilegios efectivos en ninguna base concreta: la existencia de privilegios y la identificación de su titular son cosas distintas. Esos comentarios son elípticos: la expresión «idempotency_keys from migration 0011» (`0026:14`, `0027:20`) sigue a una lista que incluye el «app_tenant GRANT set». En `0026:13-14` las palabras «app_tenant GRANT set» cruzan un salto de línea («app_tenant» termina la línea 13 y «GRANT set» empieza la línea 14), de modo que no son una cita contenida en una sola línea. En `0027:19` «app_tenant GRANT set» aparece completo en una sola línea, y «idempotency_keys from migration 0011» está en la línea 20. En ambos casos, la gramática de la lista podría leerse como una atribución a `idempotency_keys` del conjunto de privilegios de `app_tenant`. Este ADR no toma esa lectura como una atribución inequívoca: los comentarios no dicen de forma inequívoca qué rol tiene qué privilegios sobre `idempotency_keys`, y no bastan para atribuirle el conjunto de privilegios de `app_tenant`. Los privilegios que `0011_idempotency.sql:24` declara para `app_tenant` sobre esa tabla (`SELECT, INSERT, DELETE`) provienen de esa sentencia, leída directamente, y no de esos comentarios. El privilegio declarado para `app_platform` sobre esa tabla es otro hecho aparte, `GRANT SELECT ON idempotency_keys TO app_platform` en `0011_idempotency.sql:26`, que esos comentarios no mencionan. Son comentarios, no sentencias `GRANT`, y no muestran ni la presencia ni la ausencia de ningún privilegio en vigor. Esa búsqueda, limitada a líneas que nombran la tabla junto con `GRANT` o `REVOKE`, no descarta `GRANT ... ON ALL TABLES`, `ALTER DEFAULT PRIVILEGES`, membresías de roles, sentencias partidas en varias líneas ni otras formas de concesión indirecta de privilegios; no es una auditoría de privilegios, no es una lectura íntegra de las migraciones 0013-0051 y no demuestra que no exista otro privilegio o vía de acceso `[NV]`. **Texto de la política entre migraciones (precisión añadida el 2026-12-11; ampliado el 2026-12-14):** la política declarada en `0011_idempotency.sql:17` no tiene `nullif` (`tenant_id = current_setting('app.tenant_id', true)::uuid`); `database/migrations/0012_fix_tenant_isolation_nullif.sql:50` emite un `ALTER POLICY` sobre ella que añade `nullif`, la forma que también tiene `_policies.ts`. Esa sentencia de `0012` es una declaración estática en un archivo de migración (nivel 1) y la expresión `USING` / `WITH CHECK` de `_policies.ts:29-30` es configuración del esquema (nivel 2); coinciden en el texto, pero ninguna demuestra que la migración se aplicara a alguna base ni que la política en una base real coincida con el código `[NV]`. Leídos íntegramente (precisión añadida el 2026-12-11) `0012_fix_tenant_isolation_nullif.sql` (50 líneas: 9 de comentario y 41 sentencias, todas `ALTER POLICY` a la forma con `nullif`; la línea 50 es la única que nombra `idempotency_keys`) y `0011_idempotency.sql`, ninguna sentencia de 0012 toca FORCE, ENABLE ni DISABLE de la seguridad por filas, de modo que, dentro de esos dos archivos, 0012 no altera la declaración FORCE RLS de `0011_idempotency.sql:20`. Esta afirmación cubre solo esos dos archivos; las migraciones posteriores no se leyeron íntegramente para ella `[NV]`. Esta diferencia entre declaraciones estáticas no demuestra un cambio en el estado efectivo del RLS ni que ninguna migración se aplicara en una base real. Se mantienen separados tres niveles: (1) declaraciones estáticas de las migraciones, (2) configuración del esquema, (3) estado efectivo en una base real, todavía `[NV]`. **Clasificación (precisión añadida el 2026-12-11; ampliado el 2026-12-14):** la expresión de la política (`_policies.ts:29-30`), el helper (`_policies.ts:24-31`), su invocación (`11-idempotency.ts:24`) y `.enableRLS()` (`11-idempotency.ts:25`) son todos elementos del nivel (2), la configuración declarada en el esquema; se describen por separado por trazabilidad y no son niveles adicionales. FORCE RLS declarado en `0011_idempotency.sql:20` pertenece al nivel (1) y se documenta aparte, como también `:15` (ENABLE), las declaraciones de política de `0011_idempotency.sql:17` y `0012_fix_tenant_isolation_nullif.sql:50`, las líneas `GRANT` `0011_idempotency.sql:24` y `:26`, y la declaración del rol `0000_extensions_and_roles.sql:42` (`app_platform` con `BYPASSRLS`, un atributo declarado cuyo estado efectivo es `[NV]`); `.enableRLS()` no demuestra FORCE. El estado efectivo del RLS, la propiedad de la tabla y los atributos del rol real siguen `[NV]`.
- **Evidencia de pruebas existente (lectura de 2026-12-11; no se ejecutó ninguna prueba en este paso y no hay evidencia de ejecución atribuida `[NV]`):** *Prueba unitaria con mocks:* `transfers.service.spec.ts:402-415` simula la consulta de la clave (`find`, `:406`) y comprueba el resultado y que no se llame a `lockById`; **no** comprueba que `assertAccess` rechace antes de devolver la respuesta almacenada. `:417-423` cubre el `409` por hash distinto, también con la consulta simulada. *Pruebas de integración:* `apps/api/test/inventory/inventory-transfers.integration.test.ts:368` reintenta la misma clave y cuerpo y devuelve el resultado en caché, sin acceso denegado; la prueba de autorización en el destino (`:412`) usa una clave **nueva** (`forbidden-attempt`), así que no ejerce un replay. **Alcance de la afirmación negativa:** no se encontró ninguna prueba que combine replay y acceso denegado en esos dos archivos; una búsqueda de texto sin distinguir mayúsculas de `idempotency-key` sobre los `*test.ts` y `*spec.ts` de `apps/api` coincidió en 38 archivos, de los cuales solo se leyeron para este fin la prueba unitaria y la de integración de transferencias citadas; `transfers-summary.integration.test.ts` e `isolation-reports-and-transfer-notes.integration.test.ts` **no** se abrieron `[NV]`, ni tampoco el resto de coincidencias (ventas, devoluciones, pedidos, recepciones masivas, informes, eventos). La ausencia en esa inspección no demuestra que no exista tal prueba en el repositorio. **Prueba combinada (precisión añadida el 2026-12-11):** en los archivos revisados (`transfers.service.spec.ts` e `inventory-transfers.integration.test.ts`, los únicos dos archivos leídos para este fin según el «Alcance de la afirmación negativa» anterior; el resto de coincidencias no se abrió `[NV]`) no se encontró ninguna prueba que combine las cuatro condiciones siguientes: (1) replay de una solicitud de recepción con clave de idempotencia; (2) solicitante del mismo tenant sin alcance autorizado sobre el destino; (3) denegación producida por `assertAccess`; (4) confirmación de que la respuesta almacenada no se devuelve a ese solicitante. Es una carencia de evidencia hallada en esa revisión limitada, no una conclusión sobre todo el repositorio; no afirma que el comportamiento se reprodujera en esta entrada, y no se ejecutó nada. Los controles siguen siendo distintos: el RLS es aislamiento por tenant, `assertAccess` es autorización por ubicación y los guards globales son autorización de ruta.
- **Inferencia `[INF]`, no reproducida:** llegar al replay exige una clave ya usada y un cuerpo con hash idéntico; el replay no escribe nada. Es una lectura del código, **no** un impacto demostrado ni una afirmación de explotabilidad universal.
- **Los dos comportamientos `409` son distintos y no se fusionan:** el `409` por hash distinto bajo la misma clave («Idempotency-Key was already used for a different request body») es un conflicto de reutilización de clave, pertenece al análisis de idempotencia de **P-C** y debe evaluarse **dentro de la corrección de P-C**; no se traslada al pendiente independiente. Este ADR recoge una regla de diseño general (más arriba, sección «Regla de diseño», línea 158 el 2026-12-11; el número de línea puede cambiar, el nombre de la sección es la referencia estable: no se emite ningún 409 que revele estado interno antes de la autorización pertinente). Si esa regla se aplica a este `409` (una clave reutilizada con hash distinto), y cómo, **no se resuelve aquí**: debe evaluarse dentro de la corrección de P-C, ninguna interpretación se presenta como ratificada por el propietario, y esta nota no amplía la opción A ni impone una nueva solución técnica (precisión añadida el 2026-12-11). El `409` por estado de la transferencia antes de la comprobación de autorización en `prepare`, `dispatch` y `receive` pertenece al pendiente independiente [pendiente independiente: 409 antes de autorización], sigue fuera de P-D y no se traslada a P-C ni a P-D.
- **Aceptación, despliegue y cierre:** el `ACCEPTED_RISK` de P-C (solo publicación, según lo aceptado antes) **no se extiende** a este subhallazgo, que **no tiene aceptación de riesgo propia**. P-C sigue abierto y sin corregir. La corrección de este subhallazgo es **obligatoria antes de cualquier despliegue real, incluidos staging y piloto**; esa obligación no cambia la aceptación de P-C limitada a publicación, **no** es una aceptación de riesgo del subhallazgo para publicación y **no** es una nueva decisión general de publicación. **Nomenclatura (precisión añadida el 2026-12-11):** `[C] restricción de publicación de ADR-0036` es la referencia del propietario a la restricción de publicar o desplegar `develop` documentada en [ADR-0036](0036-tenant-onboarding-and-support.md) («No se publica ni despliega `develop`» hasta una decisión expresa posterior); **no** es el nombre formal de una decisión D4 dentro de ADR-0036, no cambia y sigue vigente. No debe confundirse con el D4 de ADR-0043 (entrega de la invitación inicial de la empresa), que es otro asunto. **Efecto sobre la publicación (precisión añadida el 2026-12-11; no es una nueva decisión de publicación):** esa restricción ya impide publicar o desplegar `develop`, de modo que este subhallazgo no crea un bloqueo general adicional de publicación; no tiene aceptación de riesgo propia y la aceptación de P-C no se extiende a él; su corrección sigue siendo obligatoria antes de cualquier despliegue real, incluidos staging y piloto; si la restricción de ADR-0036 se modificara o levantara, el subhallazgo deberá revisarse expresamente antes de decidir sobre la publicación, y levantar o modificar esa restricción no elimina la obligación de corregirlo antes de cualquier despliegue real (precisión añadida el 2026-12-11; reconciliada el 2026-12-11). Bajo la política vigente, el subhallazgo se considera resuelto solo mediante una corrección verificada; el verbo «resolver» se reserva aquí para esa corrección verificada. El levantamiento de la restricción y la aceptación de P-C no son una corrección, ni una resolución, ni una aceptación del riesgo de este subhallazgo, y una aceptación de riesgo no sería una corrección ni permitiría declarar el subhallazgo resuelto. Cualquier cambio futuro de esta política exigiría una decisión expresa, separada y documentada del propietario, que esta entrada ni anticipa ni aplica. **Referencia rastreable `[C]` (precisión añadida el 2026-12-11):** esta política (resolución solo mediante corrección verificada; la aceptación de riesgo no es corrección; la aceptación de P-C sigue limitada a publicación y no se extiende al subhallazgo; corrección obligatoria antes de cualquier despliegue real, incluidos staging y piloto; levantar o modificar ADR-0036 no elimina esa obligación; cualquier cambio futuro exige una decisión expresa y documentada del propietario) es una **decisión del propietario** comunicada en la sesión de trabajo, sin evidencia primaria conservada `[C]`. Su fecha exacta de ratificación **no está establecida** por la evidencia disponible y no se sustituye por la fecha de esta entrada, que es la fecha de registro. No es una conclusión de los revisores especialistas. El silencio **no** es autorización de publicar. **No se crea un criterio de cierre independiente:** se resuelve dentro de la corrección de P-C, con evidencia verificable; no se declara nada resuelto, corregido ni cerrado. **Evidencia mínima exigida dentro de esa corrección** (decisión del propietario `[C]`; no implementada ni ejecutada; el nivel esperado de la prueba es una decisión separada del propietario, más abajo): (i) una prueba que combine un replay de idempotencia con **acceso denegado al destino** y demuestre que la respuesta almacenada **no** se devuelve (la denegación debe provenir de `assertAccess`, con un solicitante del mismo tenant que carece de alcance autorizado sobre el destino; esta autorización por ubicación es independiente del aislamiento por tenant que proporciona el RLS; esta redacción no demuestra que la prueba esté implementada ni que se haya ejecutado); (ii) un **control positivo** que demuestre que el replay permitido sigue funcionando para un solicitante autorizado. Esta evidencia es **necesaria pero no suficiente**: por sí sola no permite declarar corregido P-C, no sustituye los demás requisitos aprobados en la opción A y no es un criterio de cierre propio; forma parte de la resolución de P-C. No cambia la opción A, P-D, P-B, `PREDEPLOY-01` ni la restricción de [ADR-0036](0036-tenant-onboarding-and-support.md).
- **Nivel esperado de la prueba — decisión del propietario `[C]` (especificada por el propietario; la fecha de ratificación de esta decisión no está establecida, y 2026-12-11 es solo la fecha bajo la que esta entrada la registra, no una fecha de ratificación; no implementada ni ejecutada):** una prueba de integración contra PostgreSQL; el RLS del tenant debe aplicarse efectivamente durante la prueba; el rol de aplicación que use la prueba no debe tener `BYPASSRLS`; las pruebas unitarias con mocks pueden complementar esta evidencia de integración pero no sustituirla. Una base de pruebas no es producción. **Precisión añadida el 2026-12-11 (reconciliada el 2026-12-11; ampliada el 2026-12-14):** se mantienen separados tres niveles, numerados (1), (2) y (3) como en el punto de `idempotency_keys` anterior (las etiquetas (a), (b) y (c) que usaba este párrafo antes del 2026-12-14 nombran esos mismos tres niveles, no niveles adicionales). (1) *Declaraciones estáticas (migraciones):* `database/migrations/0011_idempotency.sql` declara, para `idempotency_keys`, ENABLE ROW LEVEL SECURITY (`:15`), la política sin `nullif` (`:17`), FORCE ROW LEVEL SECURITY (`:20`) y las líneas `GRANT` (`:24`, `:26`); `database/migrations/0012_fix_tenant_isolation_nullif.sql:50` declara la política con `nullif`; `database/migrations/0000_extensions_and_roles.sql:42` declara el rol `app_platform` con `BYPASSRLS` (un atributo declarado: no demuestra que el rol lo tenga en alguna base real, ni que la aplicación use ese rol; véanse los párrafos «Declaración estática del atributo del rol», «Alcance de la declaración de creación» y «Consecuencia condicional» en el punto «Alcance declarado de aislamiento por tenant de la tabla», unas líneas más arriba en este mismo bloque, línea 276 del ADR al escribir esto). (2) *Configuración del esquema:* en `apps/api/src/database/schema`, `11-idempotency.ts:24` invoca el helper de la política y `:25` llama a `.enableRLS()`, que declara RLS como habilitado en el esquema y no demuestra FORCE RLS; `_policies.ts:24-31` es el helper y `_policies.ts:29-30` la expresión de la política; todo ello pertenece a este nivel, no son niveles adicionales. (3) *Estado efectivo en una base real:* si FORCE RLS está en vigor allí, los atributos del rol de aplicación y la propiedad de la tabla **no están verificados** (`[NV]`); que la migración lo declare no demuestra que se aplicara en ninguna base concreta. Un rol sin `BYPASSRLS` **no** basta, por sí solo, para acreditar que el RLS se aplica efectivamente: si FORCE RLS no está efectivamente en vigor, la propiedad de la tabla puede afectar a esa conclusión. Un rol con el atributo `SUPERUSER` también evita el RLS incluso cuando FORCE RLS está en vigor. Son advertencias generales de PostgreSQL, no evidencia de que ninguna configuración esté activa o inactiva. Aquí no se afirma cuáles son los atributos ni la propiedad del rol real (incluido si es `SUPERUSER`, propietario o tiene `BYPASSRLS`). Quién es un solicitante autorizado **no se define aquí**: se rige por los permisos y el alcance de destino aprobados en la opción A.
- **Diseño de la prueba — distinciones ratificadas por el propietario `[C]` (precisión añadida el 2026-12-11; no se añade ningún requisito):** no deben confundirse tres controles: (1) el aislamiento por tenant, comprobado mediante el RLS efectivo; (2) la autorización por ubicación, donde la prueba debe verificar el comportamiento de autorización de `assertAccess` y ese control **no** se atribuye al RLS (precisión añadida el 2026-12-11: para el criterio (i) de la evidencia mínima, véase la precisión colocada junto a él más arriba; precisa cómo se lee el criterio y no demuestra que esa prueba exista ni que se haya ejecutado); (3) la autorización de ruta, que corresponde a los guards globales y al permiso de ruta. Un caso con un solicitante de otro tenant puede añadirse como control adicional, pero **no** forma parte de la evidencia mínima obligatoria ratificada. El `409` por hash distinto con destino denegado debe evaluarse dentro de la corrección de P-C, considerando la regla general de ADR-0044 (sección «Regla de diseño»); aquí no se impone ningún orden de autorización ni ninguna solución técnica no ratificada.

## Alternativas descartadas

- **Mantener las lecturas tenant-wide** y tratarlo como «por diseño»: descartada; la política aprobada es la
  contraria.
- **Visibilidad de transferencias V-A y V-C** (opciones del análisis previo): descartadas en favor de V-B.
- **Variantes de enmascaramiento de código distintas de E2:** descartadas en favor de E2.
- **Enmascarar la respuesta al guardarla en la idempotencia** y reproducirla: descartada; se reconstruye con el
  alcance actual.
- **Dejar los canales laterales para una entrega posterior:** descartada; entran en D1 (opción A).

## Consecuencias

*Cambios de contrato previstos (no implementados):*

- Campos del DTO de transferencias que pasan a poder ser nulos (`code`, `requestedBy`, `notes`, `approvedBy`,
  `dispatchedBy` y, según P-A, los ids de ubicación): afecta a OpenAPI, a los tipos y a las pantallas de `apps/web`
  (por ejemplo la ficha de detalle de transferencias, que hoy resuelve `requestedBy` sin condición).
- `referenceLabel` de movimientos pasa de omitido a presente cuando el origen no es visible.
- `outOfStockCount` y los totales de almacén cambian de significado (dentro del alcance).
- Consecuencia técnica propuesta (no decisión): las rutas de escritura tendrían que comprobar la autorización antes
  que el estado para no filtrarlo.
- La web decide hoy «Recibir» por permiso y estado, no por ubicación; la respuesta a un lector que ve el extremo
  equivocado está `PENDIENTE` (P-B: 404 o 403). Si el contrato debe exponer capacidades por llamante es una decisión
  de implementación.

*Pruebas existentes a revisar al implementar (no se modifican ahora):*
`apps/api/test/inventory/inventory-stock.integration.test.ts` (una Bodega sin asignar obtiene 200 en balances),
`apps/api/test/security/isolation-inventory-catalog-transfer-cancel.integration.test.ts` (`ISO-LED-19`, fija el
comportamiento tenant-wide) y `ISO-LED-13`–`ISO-LED-18`, y
`apps/api/test/security/isolation-ledger-operational-references.integration.test.ts` (afirma que el código del
ledger coincide con el de `GET /inventory/transfers`).

*Evidencia futura exigida (propuesta, **NO VERIFICADO**):*

- Pruebas unitarias del cálculo de alcance (`[]` → predicado falso; Administrador fundador frente a rol homónimo;
  mapa de visibilidad V-B/E2 resuelto una vez por petición).
- Pruebas HTTP de aislamiento por ubicación para las once superficies y la extensión 7b (cero asignaciones, 403
  uniforme, 404 por id, agregados dentro de subconsultas, `stockByLocation`, exportaciones, `warehouseId`,
  `transfers-summary`, replay de `receive`).
- Las pruebas de integración y de RLS requieren una instancia de PostgreSQL **desechable** y no protegida,
  autorizada expresamente para esa ejecución.
- Las cifras, ejecuciones y su procedencia se registran únicamente en `docs/roadmap/pending-register.md`; este ADR
  no las duplica.

*Estado:* la política está aprobada y la implementación está pendiente. Ningún comportamiento descrito aquí está
`IMPLEMENTADO` ni `VERIFICADO`. Las observaciones técnicas del REVIEW son lecturas estáticas, no ejecuciones.

## Relación con ADR anteriores

- [ADR-0024](0024-location-scoped-authorization.md): define el mecanismo y el guardián de acciones; este ADR añade
  la semántica de lectura de existencias. No se edita.
- [ADR-0035](0035-location-scope-deny-by-default.md): fija cero filas = denegar y la excepción del Administrador
  fundador, que este ADR reutiliza para las lecturas. No se edita.
- [ADR-0040](0040-seller-scope-for-order-derived-operations.md): su frase «stock is tenant-wide inventory truth»
  describe la verdad del inventario, no la visibilidad. No se edita.
- [ADR-0043](0043-global-identity-and-tenant-memberships.md): usa D1–D5 con otro significado; las entregas de este
  ADR se identifican siempre como `WSR-H6-D1` y `WSR-H6-D2`.
- [ADR-0036](0036-tenant-onboarding-and-support.md): sesiones de soporte, solo lectura y sin suplantación. No define el alcance por
  ubicación; el addendum de 2026-12-08 de este ADR y el de la misma fecha en ADR-0036 fijan la excepción de soporte. No se edita su
  texto histórico.

## Fuera de alcance

- Cualquier cambio de código, esquema, migraciones, tests o contratos.
- Cambiar los permisos de operación de las transferencias.
- Las unidades documentales posteriores (registro, arquitectura, frontend, matriz de seguridad), que requieren
  autorización independiente.

## Addendum (2026-12-08) — Decisiones del propietario tras la revisión U3b de reporting

Decisiones de diseño confirmadas por el propietario el 2026-12-08 tras la revisión U3b de las superficies de reporting.
Están marcadas `[C]`: comunicadas por el propietario, **sin evidencia primaria preservada**. Son decisiones de diseño,
**no** evidencia de implementación ni de verificación: ninguna está `IMPLEMENTADO` ni `VERIFICADO`. Este addendum no
autoriza código, pruebas ni cambios de contrato; no modifica P1–P5, V-B, E2, P4, el reparto entre `WSR-H6-D1` y
`WSR-H6-D2` ni las cuestiones P-A–P-E, y **no queda sujeto a la sección «Fuera de alcance»** de este ADR.

### D-U3B-1 — Catálogo sin `inventory.view` — `APROBADO` `[C]`

- `GET /reports/product-catalog` y su exportación siguen accesibles con `products.view`, aunque el usuario no tenga
  `inventory.view`.
- Aplica a todos los usuarios sin `inventory.view`, con o sin asignaciones de ubicación.
- Para esos usuarios, `availableQuantity` es `0`.
- Los filtros `with`, `available` y `without` operan sobre esa cantidad ya reducida: `with` y `available` no devuelven
  productos; `without` puede devolverlos.
- La cantidad mostrada, los filtros, `meta.total`, la paginación y la exportación deben derivarse coherentemente de la
  cantidad reducida. Ninguno puede permitir inferir existencias ocultas.
- `meta.total` se calcula sobre los productos permitidos por los permisos y los filtros propios del catálogo, nunca por
  existencias visibles u ocultas.
- Un `locationId` explícito para un usuario sin `inventory.view` produce un `403` uniforme.
- Esta decisión complementa P4 y no sustituye P1/P4 para los usuarios que sí tienen `inventory.view`.
- No concede acceso a saldos ni a información de inventario restringida.

### D-U3B-2 — `GET /reports/transfers-summary` con `groupBy=status` — `APROBADO` `[C]`

- Se conserva la semántica actual.
- Los buckets cuentan las transferencias visibles según V-B, agrupadas por todos sus estados.
- `totals` cuenta únicamente las transferencias abiertas o en tránsito: `dispatched` y `partially_received`.
- Ambos cálculos parten del mismo conjunto de transferencias visibles.
- No se exige que la suma de los buckets por estado coincida con `totals`.
- La regla de igualdad entre `totals` y la suma de los buckets para `groupBy=destination` permanece vigente y sin
  cambios.

### D-U3B-3 — Filtros explícitos de extremo fuera del alcance — `APROBADO` `[C]`

- En `GET /inventory/transfers` y en su exportación, un `sourceLocationId` o un `destinationLocationId` explícito fuera
  de las ubicaciones asignadas al usuario produce un `403` uniforme.
- La respuesta debe ser idéntica para una ubicación inexistente, de otro tenant o no asignada.
- La decisión se basa en las asignaciones de ubicación, no en la visibilidad V-B de una transferencia.
- Aplica a la lista y a la exportación.
- El Administrador fundador con alcance global queda exceptuado.
- El orden de evaluación es: autenticación y permiso, validación de formato (`400`) y después comprobación de alcance
  (`403`).
- No resuelve P-B.

### D-U3B-4 — `groupBy=variant` para lectores de un solo extremo — `DIFERIDO a P-A` `[C]`

- No se decide ni se infiere ninguna política de visibilidad de `items[]`, identificadores de variante, cantidades ni
  agrupaciones por variante para esos lectores.
- P-A permanece `PENDIENTE`.
- Su ámbito incluye `transfers-summary groupBy=variant`.
- No se aprueba el comportamiento tenant-wide actual para lectores restringidos.
- La superficie 11 de D1 no puede considerarse completa para `groupBy=variant` hasta que se resuelva P-A.

## Addendum (2026-12-08) — Excepción de alcance propio de las sesiones de soporte (ADR-0036)

**`APROBADO` `[C]`** por el propietario el 2026-12-08: comunicado por el propietario, **sin evidencia primaria preservada** (un `[C]` no es
una prueba reproducible). Es una decisión de diseño, **no** evidencia de implementación ni de verificación: salvo la condición previa de U1 (véase «Actualización U1e»), ninguna parte está `IMPLEMENTADO` ni `VERIFICADO`. Este addendum no autoriza código, pruebas, migraciones ni cambios de contrato; no modifica P1–P5, V-B, E2,
P4, D-U3B-1 a D-U3B-4, el reparto entre `WSR-H6-D1` y `WSR-H6-D2` ni las cuestiones P-A–P-E, y **no queda sujeto a la sección «Fuera de
alcance»** de este ADR (esa sección no excluye este addendum; tampoco levanta ninguna de las exclusiones de «Aún `PENDIENTE`»). Complementa
el addendum de la misma fecha en [ADR-0036](0036-tenant-onboarding-and-support.md) («Alcance de
lectura de stock bajo sesión de soporte»); ambos se leen juntos.

### Laguna que cubre

Este ADR no menciona las sesiones de soporte, y ADR-0036 define el soporte como lectura «como un usuario interno» sin tratar el alcance por
ubicación. Observación técnica del REVIEW (lectura estática del 2026-12-08, **sin ejecución**): las superficies de stock que ya consumen el
resolutor de alcance recibirían, para una sesión de soporte, el `adminId` del administrador de plataforma, que no es un `users.id`; el
resolutor lo trataría como un usuario sin asignaciones y soporte vería un resultado vacío (o `403` con una ubicación explícita). Ni este ADR
ni ADR-0036 lo aprobaron como comportamiento. No se constató fuga entre tenants.

### Decisión — `APROBADO` `[C]`

- Una sesión de soporte **válida** (ADR-0036) puede leer el inventario completo **de su tenant**, solo mediante `GET`. Para las lecturas de
  existencias de `WSR-H6` que adopten esta excepción (véase «Aún `PENDIENTE`») su alcance es `all` (en el sentido de `StockScope { kind: 'all' }`) **limitado al tenant fijado por la sesión**.
  No hay selección de subconjuntos de ubicaciones al abrir la sesión.
- Es una **excepción propia, explícita y separada** de la regla del Administrador fundador. No la amplía: sigue siendo
  `roles.name = 'Administrador' AND is_system_default = true`, `isFoundingAdministrador` no cambia y un rol personalizado llamado
  «Administrador» **sigue restringido**. La sección «Alcance global y convención `locationIds: []`» se refiere a los usuarios del tenant.
- La excepción depende de una **señal explícita de sesión de soporte validada**. **Nunca** de que el usuario no tenga asignaciones: P4
  («cero asignaciones = vacío») sigue rigiendo para los usuarios del tenant, y un administrador de plataforma sin sesión válida no recibe
  ningún alcance.
- **No hay identidad delegada ni suplantación.** No se usa la identidad del usuario asistido y `platformPrincipal.adminId` no se interpreta
  como `users.id`.
- **Tenant y escritura.** El tenant no puede cambiarse mediante parámetros, identificadores, filtros ni datos del cliente, y la excepción no
  concede permisos de escritura (la extensión 7b y toda operación de escritura siguen fuera del alcance de soporte).

### Condición previa y auditoría — condición previa `IMPLEMENTADO` en U1 (`NO VERIFICADO`); auditoría `PENDIENTE`

- **Administrador de plataforma habilitado, condición previa de seguridad.** Antes de habilitar este alcance debe comprobarse el estado
  vigente del administrador en cada petición de soporte, fallando cerrado y rechazando o invalidando la sesión activa por el mecanismo de
  sesiones existente. Detalle y observación técnica en el addendum de ADR-0036. **Implementada en U1** (`IMPLEMENTADO`, `NO VERIFICADO`: ver «Actualización U1e»); esto **no** implementa el alcance `all` de soporte, que sigue pendiente.
- **Auditoría.** `support.tenant_read` debe distinguir la lectura bajo soporte y registrar el alcance aplicado, sin confundir el `all` de
  soporte con el del Administrador fundador, conservando al administrador de plataforma como actor y sin guardar valores de query. Se
  implementará en una unidad posterior.

### Aún `PENDIENTE` — no se extiende por inferencia

La excepción **no se aplica automáticamente** a superficies o aspectos que requieren decisión propia del propietario:

- Referencias comerciales de vendedores en movimientos y kardex (E2 y el filtro de vendedor de ADR-0040).
- Visibilidad de `notes` y de los actores de las transferencias (V-B).
- Exportaciones durante soporte (kardex, transferencias, catálogo).
- Semántica de soporte para `product-catalog` y su relación con D-U3B-1.
- `GET /inventory/location-scope`.
- `transfers-summary` con `groupBy=variant`, bloqueado por P-A.
- Cualquier superficie de `WSR-H6-D1` que no tenga decisión explícita (por ejemplo, si la ubicación obligatoria de P4 en
  `products-in-stock` rige para soporte). Qué superficies adoptan la excepción lo fija el propietario antes de cada unidad de implementación.
- Mientras no se decida, **ninguna superficie pendiente cambia su comportamiento actual** (no verificado en ejecución).

### Actualización U1e (2026-12-08) — política aprobada frente a código implementado

Se distinguen cuatro planos; la redacción anterior de este addendum se conserva como histórico del estado previo a U1.

- **Política aprobada — `APROBADO` `[C]`** (sin evidencia primaria preservada): el **Administrador fundador conserva su excepción independiente**; una sesión de soporte
  válida tiene alcance `all` **solo dentro del tenant de la sesión** (no entre tenants, no un subconjunto configurable), solo por `GET`; la identidad de soporte
  **no** se resuelve mediante `users.id` ni asignaciones de usuario (`platformPrincipal.adminId` identifica una fila de `platform_admins`); la excepción no amplía
  el acceso a otros tenants ni modifica `isFoundingAdministrador`.
- **Código — `IMPLEMENTADO`:** únicamente la **condición previa** de seguridad (comprobación, en cada petición asociada a una sesión de soporte, de que
  `platform_admins.status` es `active`, fallando cerrado), en los commits `b4a0738`, `69f9b42` y `d0be0a8`. Detalle en la «Actualización U1e» del addendum de
  [ADR-0036](0036-tenant-onboarding-and-support.md).
- **Evidencia y verificación — `NO VERIFICADO`:** pruebas unitarias con mocks y `tsc --noEmit`; sin verificación HTTP, de inyección real, PostgreSQL ni RLS.
- **Todavía `PENDIENTE` (infraestructura del lector):** `@CurrentStockReader()`, la rama explícita de soporte en `resolveStockScope` que concede `all` y el marcador
  de alcance en `support.tenant_read`; ninguna superficie de stock concede hoy `all` a soporte, y las ya adaptadas al resolutor siguen sin migrarse a ese lector.
  La política «`all` para soporte» **no está, por tanto, implementada**.

### Qué no cambia

P1–P5, V-B, E2, la convención `locationIds: []`, las decisiones D-U3B-1 a D-U3B-4 y P-A–P-E. ADR-0035, ADR-0040 y ADR-0043 no se editan.
Tampoco se actualiza el apartado «Estado» de este ADR: el estado de implementación vigente se registra en el registro de pendientes.

### Actualización U-R2 Unidad A (2026-12-09) — la excepción de soporte, `IMPLEMENTADO` · `NO VERIFICADO` en dos superficies

Se conserva el texto anterior como histórico (incluida la lista «Todavía `PENDIENTE`» de la actualización U1e, que describe el estado previo). En el commit local
`4f04e83fca6834e7010fad95ed5c4bc707051da9` (`feat(inventory): resolve tenant-wide support stock reads`; 16 archivos; sin publicar) la excepción aprobada para soporte
se aplica **solo** a `GET /inventory/balances`, `GET /inventory/balances/:id` y `GET /reports/movements-summary`:

- Sin `locationId`: `all` limitado al tenant de la sesión. Con `locationId`: una consulta en la misma transacción por `tenant_id`, `id` y `deleted_at IS NULL`; ubicación
  ajena, inexistente o eliminada → el mismo `403` (no se revela su existencia); una ubicación `inactive` no eliminada se acepta (lecturas históricas).
- El lector `platform-support` no usa `users`, `user_roles` ni asignaciones; el `adminId` no es un `users.id`; el fundador y los lectores `tenant-user` no cambian.
- `support.tenant_read` registra el alcance aplicado: `scope`/`locationFiltered` = `all`/`false`, `location`/`true` o `unresolved`/`null`, sin identificadores de ubicación ni
  valores de query. Las rutas de soporte que no usan el resolutor quedan `unresolved`.
- El aislamiento tenant-wide efectivo depende también de los filtros `tenant_id` de los repositorios y de la RLS; **no está demostrado por ejecución**.

Evidencia: unitaria con mocks, heredada del APPLY (162/162 pruebas, ESLint y ambos `tsc` en verde); la integración `ISO-SUP-18` corregida no se ejecutó. `NO VERIFICADO`: PostgreSQL/RLS,
aislamiento entre tenants, integración HTTP/DI. **Sigue `PENDIENTE`:** el resto de las superficies de `WSR-H6-D1` (kardex, `products-in-stock`, exportaciones, transferencias, catálogo
y las demás, con sus decisiones propias), la verificación de integración, y las decisiones P-A–P-E. El ADR no cambia de estado: U-R2 no está completa.

### Actualización U-R2 (2026-12-09) — criterio de cierre técnico cumplido

Sustituye, como histórico (no se edita), el «U-R2 no está completa» y el «`NO VERIFICADO`» de la actualización anterior, **solo para las tres rutas y los casos ejecutados**.

- **Decisión del propietario — `APROBADO` `[C]`** (sin evidencia primaria preservada): U-R2 se cierra técnicamente con (1) la lectura tenant-wide de soporte en `GET /inventory/balances`
  (lista y detalle) y `GET /reports/movements-summary`, y (2) la verificación de integración satisfactoria de: aislamiento entre tenants; autorización por ubicación; ubicaciones
  inactivas, eliminadas y de otro tenant; auditoría y continuidad del colector; flujo HTTP/DI con proveedores reales.
- **Implementación — `IMPLEMENTADO`:** commit `4f04e83fca6834e7010fad95ed5c4bc707051da9`.
- **Verificación — `VERIFICADO`** (ejecución local contra PostgreSQL 16.15 desechable; las pruebas se ejecutaron sobre `f429142` más los dos archivos de pruebas, sin commitear y con el mismo contenido que el commit `0bdd6931b7e69853b11e2cd8c0592d7c922a25fc` que los añadió después; ese commit no es en sí una verificación): cifras, cobertura y
  ubicación de la evidencia solo en el [registro de pendientes](../roadmap/pending-register.md), entrada `WSR-H6-LOCATION-SCOPE`. La evidencia no está publicada ni proviene de CI.
- **Límites:** se ejecutaron nueve archivos de integración, una sola vez (no la suite completa ni CI); la lectura de soporte sin filtro incluye hoy el stock de ubicaciones
  eliminadas (cambiarlo requiere una decisión de producto; no es una regla de este ADR); no se cubrió un tenant suspendido durante soporte. La ejecución documentada **no cubrió** `6b82ba2`, `b34bec3` ni `b0f7a3e` (posteriores al árbol probado) y **no valida** esos commits.
- **No cambia:** las demás superficies de `WSR-H6-D1`, la extensión 7b, `WSR-H6-D2` y P-A–P-E quedan fuera de U-R2. No se cierran `WSR-H6`, `GAP-INV-LOCATION-SCOPE` ni FASE 19,
  y el apartado «Estado» de este ADR no se edita.

## Nota de redacción (2026-12-10)

El 2026-12-10 se registró la aceptación de riesgo de P-C y de los dos aspectos de P-D, solo para publicación; para ello se reformularon las filas P-C y P-D de la tabla de cuestiones pendientes (P-D se dividió en dos filas) y se añadió una nota fechada. El resto del texto de este ADR se conserva sin editar.

**Secuencia local ya realizada** (leída del registro local de Git `[V]`; solo en local, sin publicar; no se hizo `fetch`): el 2026-12-09 la rama local `develop` se renombró a una referencia local que no se publica; se creó una nueva `develop` local en `b6d63c5`; se aplicó a ella un único cherry-pick, cuyo resultado es `6b82ba2`; y después se añadieron `b34bec3` y `b0f7a3e` (2026-12-10). **La reconstrucción definitiva del rango no publicado** (commits posteriores a `e059f7d`, con commits nuevos) **sigue pendiente y no se ha ejecutado:** esos commits conservan sus hashes originales. Cuando se ejecute, **solo los hashes de ese rango** se resolverán con el [mapa de la reescritura](../security/history-rewrite-map-2026-12-10.md); la actualización integral de ese mapa se difiere hasta entonces.

## Addendum (2026-12-16) — Decisiones P-A…P-D y superficies `WSR-H6-D1` — `APROBADO` `[C]` · `IMPLEMENTADO` · `VERIFICADO` (límites abajo)

**Origen.** Paquete de decisiones para cerrar FASE 19, aprobado por el propietario el 2026-12-16 en la sesión de trabajo `[C]`
(sin evidencia primaria preservada de la aprobación; la implementación y las pruebas sí tienen evidencia, véase el
[registro de pendientes](../roadmap/pending-register.md), sección «Cierre técnico de FASE 19 (2026-12-16)»). Este addendum
**sustituye** el estado `PENDIENTE` de P-A, P-B, P-C y P-D de la tabla de cuestiones pendientes (que se conserva como historia).
P-E y `WSR-H6-D2` **quedan fuera** de FASE 19 y conservan su estado.

### Decisiones

| ID | Decisión |
| --- | --- |
| **P-A** | Un lector que solo ve un extremo de una transferencia recibe `null` en el id del extremo que no ve. `items[]` se conserva. El código de la transferencia, los actores (`requestedBy`, `approvedBy`, `dispatchedBy`) y las notas solo se devuelven cuando el **origen** es visible (E2). |
| **P-B** | `prepare`, `dispatch` (origen) y `receive` (destino): un llamante que no ve el extremo que la operación exige recibe **404**, igual que una transferencia inexistente. La autorización se decide **antes** de cualquier comprobación de estado, así que no hay `409` previo a la autorización. |
| **P-C** | Idempotencia de `receive`, opción A: el hash incluye el id de la transferencia, el actor y el cuerpo (formato `receive.v2`). El replay solo ocurre **después** de la autorización (con un destino denegado, 404 sin cuerpo almacenado), y la respuesta se **reconstruye** con el alcance actual del llamante en lugar de repetirse. Otro actor u otra transferencia con la misma clave reciben 409. Una fila heredada (formato anterior) **nunca** se reproduce: recibe 409 hasta que caduque (48 h). Una clave caducada se ignora y se procesa como nueva. |
| **P-D** | `approve` y `cancel` exigen acceso a la ubicación **origen**; sin él, 404 antes de cualquier estado. Cierra el aspecto de integridad (una cancelación ajena ya no libera reservas) y el de exposición (200/404/409). |

Las aceptaciones de riesgo de P-C y P-D del 2026-12-10 (solo para publicación) **pierden objeto**: los riesgos están corregidos.
`create` mantiene `assertAccess` (403) sobre ambos extremos, sin cambios.

### Superficies `WSR-H6-D1` resueltas (inventario de B7)

| Superficie | Ruta(s) | Regla aplicada |
| --- | --- | --- |
| 1 | `GET /inventory/transfers` (lista, detalle, export) | V-B: solo transferencias con un extremo visible, P-A en la respuesta; un filtro explícito de extremo fuera del alcance da 403 (P4) |
| 2 | `GET /inventory/products-in-stock`, búsqueda de variantes | alcance del lector; `locationId` fuera del alcance → 403 |
| 3 | `GET /inventory/movements` | ledger restringido a las ubicaciones del lector; etiqueta E2 de las transferencias |
| 4 | `GET /reports/kardex` y su export | `locationId` fuera del alcance → 403; `stockByLocation` solo con ubicaciones visibles; código de transferencia según el **alcance completo** del lector, no el filtro de la consulta |
| 5 | `GET /reports/inventory-summary` | agregado restringido al alcance (sustituye el «tenant-wide» de ADR-0024 para lectores restringidos) |
| 8 y 10 | `GET /reports/product-catalog` y su export | columna de stock según el alcance; sin `inventory.view`, alcance vacío y `locationId` → 403 (D-U3B-1) |
| 11 | `GET /reports/transfers-summary` | solo transferencias con un extremo visible; los destinos ocultos se agrupan como «Destino no visible» |

Semántica P4 en todas: una ubicación explícita fuera del alcance (o inexistente, o de otro tenant) da un 403 uniforme; cero
asignaciones dan un resultado vacío o ceros. El administrador (sin restricción) y la sesión de soporte (excepción del addendum
del 2026-12-08) conservan su alcance `all`.

### Límites

- `WSR-H6-D2` y P-E (`GET /cart`, `availableAtLocation`) **no** se tocan.
- La interfaz web muestra «No visible» para los ids enmascarados y «Transferencia» cuando falta el código. No se probó en un navegador.
- La evidencia es una ejecución local sobre PostgreSQL 16.15 desechable (no CI); cifras y archivos de salida solo en el registro.
