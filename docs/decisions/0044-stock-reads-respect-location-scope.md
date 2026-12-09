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
- No se emite ningún 409 que revele estado interno antes de la autorización pertinente. Para `approve` y `cancel`,
  cuya operación hoy no exige directamente acceso de ubicación (`approve` puede heredar la comprobación de acceso al
  origen cuando deriva en `prepare` mediante `doPrepare`), el residual que esto deja se trata en **P-D** y no se
  resuelve aquí.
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
| **P-C** | Tratamiento de las filas heredadas de `transfer.receive` durante el TTL de 48 horas. Dos riesgos **inferidos por lectura estática, no reproducidos mediante pruebas y no confirmados en ejecución**: (i) un reintento legítimo podría recibir un 409 por usar un hash distinto del almacenado; (ii) si no se distinguiera el formato, podría reproducirse un cuerpo antiguo completo. No son decisiones aprobadas ni comportamientos confirmados. El REVIEW evaluó varias opciones; **ninguna está aprobada**. Observaciones de lectura estática: el repositorio de claves no compara `expiresAt` al buscar; no se localizó ningún proceso de purga de claves expiradas (búsqueda por patrones en `*.ts`, `*.sql`, `*.sh`, `*.yml`, `*.json` y `*.mjs` del repositorio, incluidos `apps/api`, `tools` y `database`, con exclusión de dependencias y artefactos generados; los patrones de planificación se buscaron solo en `apps/api/src` y `tools`; la búsqueda **no descarta** mecanismos externos al repositorio, como infraestructura o servicios externos); y la ruta de transferencias no toma ningún bloqueo de la clave en `receive`, a diferencia de `bulk-receipts`. Ambos puntos deben evaluarse al diseñar la implementación. | `PENDIENTE` |
| **P-D** | Aceptación del residual de `approve` y `cancel`, que son permiso-only: quien los tenga y no vea ningún extremo podría inferir existencia o estado por 200, 404 o 409, y `cancel` en `preparing` libera reservas de un origen que el llamante no ve. No puede cerrarse sin cambiar permisos. | `PENDIENTE` |
| **P-E** | `GET /cart` (`availableAtLocation`) y los demás canales de D2. | `PENDIENTE` |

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
- **Verificación — `VERIFICADO`** (ejecución local contra PostgreSQL 16.15 desechable; pruebas en el commit `0bdd6931b7e69853b11e2cd8c0592d7c922a25fc`): cifras, cobertura y
  ubicación de la evidencia solo en el [registro de pendientes](../roadmap/pending-register.md), entrada `WSR-H6-LOCATION-SCOPE`. La evidencia no está publicada ni proviene de CI.
- **Límites:** se ejecutaron nueve archivos de integración, una sola vez (no la suite completa ni CI); la lectura de soporte sin filtro incluye hoy el stock de ubicaciones
  eliminadas (cambiarlo requiere una decisión de producto; no es una regla de este ADR); no se cubrió un tenant suspendido durante soporte.
- **No cambia:** las demás superficies de `WSR-H6-D1`, la extensión 7b, `WSR-H6-D2` y P-A–P-E quedan fuera de U-R2. No se cierran `WSR-H6`, `GAP-INV-LOCATION-SCOPE` ni FASE 19,
  y el apartado «Estado» de este ADR no se edita.
