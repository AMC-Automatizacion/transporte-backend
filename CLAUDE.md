# CLAUDE.md — Transporte Backend

Microservicio backend del **Módulo Transportes / Cuadro de Colores Operativo** de la
Agencia Metropolitana de Control (AMC), Quito.

> Este repositorio contiene **un solo módulo**. Los módulos del sistema de Instrucción fueron
> retirados: no hay TypeORM, no hay funciones almacenadas `fu_*`, no hay carpeta `db/`.
> Si encuentras referencias a ellos, son residuos que deben eliminarse.

---

## 1. Qué hace este sistema

El Cuadro de Colores es el **compilado diario** de los operativos que la AMC ejecutará al día
siguiente. No es una herramienta de planificación: cada dirección planifica en sus propios
instrumentos y aquí se consolida qué personal se moviliza, a qué punto y con qué vehículo.

El proyecto nació de dos problemas concretos:

1. Una sola persona consolidaba todo a mano y **renunció durante el levantamiento**, sin traspaso.
2. El cuadro circulaba por WhatsApp y los intervenidos se anticipaban al operativo.

De ahí sus dos entregables: **nueve formularios independientes** que reparten la carga entre
departamentos, y **órdenes de servicio individuales** que entregan a cada funcionario solo su
propia asignación.

---

## 2. Stack

| Capa | Tecnología |
|---|---|
| Framework | NestJS 11 + TypeScript estricto |
| Acceso a datos | **Prisma ORM** |
| Base de datos | PostgreSQL 18, base `transportedb` |
| Validación | `class-validator` + `class-transformer` |
| Contenedor | Docker, construcción multietapa |
| Puerto | **3003** |
| Zona horaria | `America/Guayaquil` — las ventanas de carga dependen de ella |

**Prohibido:** `typeorm`, `@nestjs/typeorm`, `dataSource.query`, funciones `fu_*`,
`$queryRawUnsafe`, y cualquier dependencia fuera del stack sin autorización previa.

**Autorizado:** `exceljs` (2026-10-05), **solo** para exportar la cobertura por turnos de
Instrucción a `.xlsx` (`talento-operativo/application/cobertura-exportador.ts`). No es una
licencia general para generar hojas de cálculo en otros módulos: cada uso nuevo se autoriza. Ampliado el 2026-10-06 a la matriz de **turnos de conductores** de la DAF
(`transporte/application/turnos-conductores-exportador.ts`), que reutiliza el mismo formato. Ampliado
el 2026-10-06 a **LEER** `.xlsx` para importar el HORARIO de turnos de conductores de la DAF
(`transporte/application/turnos-conductores-importador.ts`), autorizado por el usuario. Ampliado el 2026-11-09 a **ESCRIBIR** las tablas de los reportes (`reportes`, fase de exportaciones), autorizado por el usuario. Ampliado
el 2026-10-07 a **LEER** `.xlsx` en la **carga inicial** del administrador (conductores, vehículos,
garajes y turnos; `transporte/application/carga-inicial.service.ts`, que reutiliza el mismo lector
`leerHojaHorario`). Desde esa fecha la importación del HORARIO ya no se ofrece en la pantalla de
turnos: su endpoint de vista previa sigue y lo usa solo la carga inicial.

---

## 3. Cómo ejecutar

```bash
npm install
npx prisma generate
npx prisma migrate dev          # desarrollo
# La semilla se retiro el 2026-08-19: los catalogos institucionales viven ahora en la
# migracion 20260819210000, asi que `migrate deploy` los aplica sin ningun paso extra.
npm run start:dev               # http://localhost:3003

npm run build                   # debe salir con código 0
npm run lint                    # debe salir con código 0

npm test                        # unitarias: no necesitan base de datos
npm run test:integracion        # EXIGE la base levantada (test/jest-integracion.json)
npm run prisma:verificar        # 53 tablas, 21 enums, 44 restricciones, 14 índices parciales
```

### Zonales por formulario (2026-10-13)

**Cada formulario tiene su configuración propia e independiente.** Áreas, puntos, tipos de control e instituciones ya eran de un formulario. Desde el 2026-10-13 también lo son las **zonales**: `t_zonal_formulario`, con estado propio. Desde el 2026-11-05 **no tienen nombre propio**: el nombre es el de la zona (ver «Zonales del formulario sin nombre propio»).

**`t_zonal` queda como la ZONA DE LA CIUDAD**, sin cambios. La usan la ficha de personal, la flota, los tramos, la matriz de traslados y Transporte, que comparan `zona_id` entre formularios. No se administra desde P-08: ahí solo se agregan zonas al formulario. Desde el 2026-11-05 se administra en «Zonas de la ciudad» (ver abajo). Los puntos y `t_operativo_zonal` siguen guardando `zona_id`.

**Las rutas de administración cuelgan del formulario**: `/administracion/catalogos/:codigo/…`. Un valor de otro formulario responde **404**. Las copias entre formularios se retiraron.

Contrato en `docs/CONTRATO-zonal-por-formulario.md`.

**Migración `20261013120000_zonal_por_formulario`** (aditiva e idempotente, se aplica con `migrate deploy`):
- crea la tabla;
- borra las cuatro «zonales» que eran puntos, solo si nunca se usaron;
- crea una zonal de formulario por cada par (formulario, zona) en uso;
- agrega la FK compuesta punto → zonal de su formulario.

Mis operativos, la matriz, la jornada y la orden de servicio siempre mostraron el nombre de la zona; desde el 2026-11-05 Catálogos y el registro también.

### Zonas de la ciudad administrables (2026-11-05)

**`t_zonal` es la tabla maestra de las zonales y vuelve a administrarse desde la aplicación** (decisión del negocio). Del 2026-09-04 al 2026-10-13 se creaba desde Catálogos; con la zonal por formulario quedó cerrada y una zona nueva («Matriz») exigía una migración.

| Pieza | Qué fija |
|---|---|
| **Rutas** | `GET/POST /administracion/zonas`, `PUT /administracion/zonas/:id`, `DELETE /administracion/zonas/:id` (baja lógica), `POST /administracion/zonas/:id/reactivar` y `DELETE /administracion/zonas/:id/permanente`. Permiso `catalogos:administrar`. `GET /zonales` no cambia |
| **Piezas** | `ZonasCiudadController` / `ZonasCiudadService` / `ZonasCiudadRepository` en `configuracion`; reglas puras en `application/politicas/zona-ciudad.ts` |
| **Alta** | Nombre en formato título (`aFormatoTitulo`), único sin tildes ni mayúsculas (409 `CATALOGO_DUPLICADO`); sector obligatorio; código derivado del nombre (`codigoDeZona`, con sufijo `_2` si ya existe) y fijo; orden = último + 1 si no viene; `esDmq` siempre falso |
| **Desactivar** | 409 `CATALOGO_EN_USO` mientras un formulario tenga activa su zonal de esa zona («La usan los formularios 1, 4…»). Fichas y garajes la conservan |
| **Eliminar** | Solo sin uso: operativos, tramos y registros por zonas, zonales de formulario, puntos, fichas, garajes y talleres. Los pares de la matriz de traslados se van con ella (cascada) |
| **DMQ** | No se edita, no se desactiva ni se elimina (400) |
| **Lista** | Cada zona con `uso`, `formulariosActivos`, `paresSinTiempo` (pares de la matriz que siguen con la regla general; el frontend avisa al cambiar el sector) y los veredictos `puedeDesactivar` / `puedeEliminar` con su motivo, la misma regla que el 409 |
| **Migración `20261105090000_zona_ciudad_nombre_unico`** | Índice único `uq_zonal_nombre` sobre `lower(btrim(zona_nombre))`. Se detiene con mensaje si ya hubiera nombres repetidos. Las tildes las compara el servicio (no hay `unaccent`) |

Una zona nueva aparece sola en personal, flota y la matriz de traslados; en cada formulario se agrega en Catálogos. Contrato: `docs/CONTRATO-zonas-ciudad.md`.

### Zonales del formulario sin nombre propio (2026-11-05)

**«Zonas de la ciudad» (`t_zonal`) es la ÚNICA fuente del nombre de una zonal.** Un formulario no crea zonales: AGREGA zonas del maestro. `zofo_nombre` duplicaba el nombre y se desfasaba al renombrar: Catálogos y el registro mostraban el viejo; Mis operativos, la matriz y las órdenes, el nuevo.

| Pieza | Qué fija |
|---|---|
| **`POST /administracion/catalogos/:codigo/zonales`** | `{ zonaIds: number[] }` (1 a 50, sin repetidas): todas o ninguna, en una transacción, con una traza CREAR por zona. Responde `ZonalAdminResponseDto[]`. Zona inexistente o inactiva: 400. Ya agregada: 409 `CATALOGO_DUPLICADO` («Este formulario ya tiene la zonal …»). `{ zonaId }` suelto sigue valiendo como lote de una. `nombre` ya no se acepta (400) |
| **`PUT …/zonales/:zonaId`** | Solo `{ activo }`. El nombre se cambia en «Zonas de la ciudad» |
| **Lecturas** | `comoZonal` y `zonalNombre` del punto toman `t_zonal.zona_nombre`. `ZonalResponseDto` suma `sector` (lo usa el cajón «Agregar zonales») |
| **Migración `20261105120000_zonal_formulario_sin_nombre`** | Borra `uq_zonal_formulario_nombre` y `zofo_nombre`. **Se detiene y lista** las zonales cuyo nombre difiere del de su zona: no se pierde nada sin visto bueno. Idempotente |
| **Reporte previo** | `node dist/scripts/reporte-nombres-zonales.js` (`npm run reporte:nombres-zonales`): las mismas diferencias, solo lectura. Correrlo en QA y producción **antes** de instalar |
| **Limpieza** | La parte d) de `limpieza-catalogos` (formato título de `zofo_nombre`) se retiró |

Al renombrar una zona, «Zonas de la ciudad» avisa en cuántos formularios se verá el nombre nuevo.

### Eliminar una ficha de personal sin relaciones (2026-11-06)

**Una ficha de personal solo se BORRA si no tiene ninguna relación con otros registros**; con alguna, se desactiva como siempre (`DELETE /administracion/personal/:id`, que no cambia, igual que `POST …/:id/reactivar`). Es para el alta equivocada que nunca se usó.

| Pieza | Qué fija |
|---|---|
| **Regla única** | `motivoNoEliminable(relaciones)` (`talento-operativo/application/politicas/eliminacion-personal.policy.ts`, pura): `null` o el motivo nombrando lo que tiene, «Tiene 12 operativos, 3 órdenes de servicio y 5 jornadas en el historial. Desactívelo en su lugar.». La usan el listado y el 409 |
| **Qué cuenta** | Asignaciones a operativos (cualquier fecha y estado, también retirados), órdenes de servicio, historial de jornada, turnos de cobertura y cuenta de usuario vinculada (`t_usuario.func_id`). **Las ausencias propias no impiden**: se borran con la ficha |
| **Listado** | `GET /administracion/personal` suma `puedeEliminar` y `motivoNoEliminable` por fila (`FuncionarioDelMaestroResponseDto`). Salen de UNA consulta para todo el listado (`FuncionariosRepository.relacionesDe`, `$queryRaw` etiquetado con conteos agrupados), sin N+1. `GET /:id` no los lleva |
| **`DELETE /administracion/personal/:id/permanente`** | Mismo permiso `personal:administrar` y mismo alcance (`exigirEnSuAlcance`, 403). En una transacción: `SELECT … FOR UPDATE` sobre la ficha (choca con el `FOR KEY SHARE` de quien inserta una fila hija), vuelve a contar, borra ausencias y ficha, y deja la traza `ELIMINAR` con los datos de la ficha (cédula, teléfono y correos como `[dato personal]`, `ausencias_borradas` sin motivo). Con relaciones: **409 `PERSONAL_CON_REGISTROS`** con el motivo y `detalles: { funcionarioId, operativos, ordenes, historial, coberturas, cuenta }` |
| **Estado de la ficha** | Se elimina activa o inactiva: solo cuentan las relaciones |

Pruebas: `test/personal-eliminar.integracion-spec.ts` (recién creada se borra con sus ausencias; un operativo retirado da 409; la cuenta, 409; el Administrador DMIT sobre personal DMIP, 403; 33 personas, una sola consulta). Contrato: `docs/CONTRATO-personal-rediseno.md` §9 y §10.

### Limpieza de datos de los catálogos (2026-10-13)

`src/scripts/limpieza-catalogos.ts` corrige datos heredados de los catálogos del cuadro:
- zonales que en realidad son puntos de encuentro;
- tipos de control que no están en MAYÚSCULAS;
- instituciones, con el mapa aprobado por negocio: la denominación completa donde todavía repite la sigla (`DENOMINACIONES`) y la sigla corta `SS`, `CBQ` o `FF.AA.` donde la sigla es el nombre entero (`SIGLAS_CORTAS`);
- ~~zonales de cada formulario en formato título~~: retirada el 2026-11-05, la zonal ya no tiene nombre propio.

Se compila con `src/`, así que en producción corre sin `ts-node`. **Sin `--aplicar`, solo reporta y no escribe nada.**

```bash
docker exec transporte-app node dist/scripts/limpieza-catalogos.js                     # reporte
docker exec transporte-app node dist/scripts/limpieza-catalogos.js --incluir-zonales   # reporte, con las zonales
docker exec transporte-app node dist/scripts/limpieza-catalogos.js --aplicar --usuario=<usua_id>
docker exec transporte-app node dist/scripts/limpieza-catalogos.js --aplicar --incluir-zonales --usuario=<usua_id>
```

- **Una sola transacción.** Cada cambio deja su traza en `t_auditoria` con el rol `ADMINISTRADOR` y la correlación `limpieza-catalogos-2026-10-13`. `--usuario` es quien firma la traza y es obligatorio para aplicar.
- **Las zonales se aplican solo con `--incluir-zonales`.** La parte a) borra o fusiona **zonas de la ciudad**, junto con sus zonales de formulario. Con ese flag:
  - la zonal que nunca se usó se elimina con sus puntos;
  - la que tiene uso y destino en `DESTINOS_DE_FUSION` se fusiona con el punto equivalente de Zonal Eugenio Espejo, en el mismo formulario;
  - la que tiene uso y no tiene destino se reporta como «requiere decisión» y no se toca.
- **Idempotente.** La segunda corrida reporta 0 cambios. Un cambio que chocaría con un índice único se reporta y se salta.
- **Antes de aplicarlo en producción**, hacer `pg_dump` y revisar el reporte con negocio.

### Ocupación por tramos y horas libres (Transporte DAF, 2026-10-14)

**La ocupación de un conductor o un vehículo sale SOLO de `t_tramo_transporte`.** Un operativo «dejar y retirar» ocupa al conductor en sus dos tramos y deja libre el intervalo medio. `t_operativo.cond_id/vehi_id` queda como **reflejo de solo lectura** del primer tramo asignado, para la orden de servicio, la matriz y `ck_operativo_transporte`: nadie lo lee para decidir si alguien está ocupado.

- **`PATCH /transporte/operativos/:id` delega en la asignación por tramos** (`asignarBloque`): mismas reglas que «Planificar el día». `ActualizarTransporteDto` sigue con dos campos (regla 3). `/desasignar` vacía los tramos del operativo.
- **El macrooperativo (vehículo exclusivo) solo existe en `COMPLETO` (2026-10-19).** `macroSegunTipo` lo deja en `false` con cualquier otro tipo, en el alta, la edición y la herencia del adicional, sin error (como ya hacía con `PROPIOS_MEDIOS`). No se migraron datos: rige al crear y al editar.
- **RN-44 (patrulla consecutiva) y RN-25 (tope de salidas pesadas) siguen en `talento-operativo`** y llegan a la política de tramos como veredictos (`ElegibilidadService.evaluadorDeConduccion`, por lote). El solapamiento, la jornada laboral (antes el nombramiento), la ausencia y la jornada (lapso del primer al último tramo, D8) los mide la política de tramos (`transporte/application/politicas/asignacion-conductor.policy.ts`), con traslados.
- **El adicional hereda conductor y vehículo del original POR TRAMOS**: después de confirmar el alta, `transporte` crea sus tramos ya asignados (el conductor del tramo del original del mismo tipo, o su reflejo), validados con las mismas reglas que `asignarBloque` y sin mirar la ventana (regla 9). Si no es viable, nace PENDIENTE con el motivo en la traza. `operativos` lo pide por el puerto `RegistroHerenciaTransporte`, en el que `transporte` se inscribe al iniciar, sin dependencia circular.
- **Cambiar el horario o la zonal** de un operativo con transporte asignado exige `confirmarLiberacion` (409 `CAMBIO_CON_TRANSPORTE`; si solo cambia el tipo, sigue `CAMBIO_TIPO_CON_TRANSPORTE`). Sus tramos se borran y transporte los regenera.
- **Horas libres**: `GET /transporte/huecos/:fecha` y `GET /transporte/conductores/:id/huecos-libres` (`politicas/huecos-libres.ts`, no se guardan). Parámetro `DAF_HUECO_MINIMO_MIN`.
- **Duración del tramo por tipo**: `DAF_DURACION_DEJAR_MIN` y `DAF_DURACION_RETIRAR_MIN` (si faltan, `DAF_DURACION_TRAMO_MIN`). **No** se calcula con la matriz de traslados.
- **La confirmación del optimizador** deja una fila de `t_auditoria` por tramo asignado, compartido o libre activado, más un resumen con la estrategia y las omitidas, con una correlación propia que devuelve.
- **Compartir unidad (2026-10-19).** `POST /transporte/tramos/compartir` lleva al invitado en el conductor y la placa de un anfitrión ya asignado (regla única `politicas/compartir-tramo.ts`, con asientos); `GET /transporte/tramos/:operativoId/compartibles` lista con quién, el pedido de quien registró primero. Para la política, anfitrión e invitados son UN intervalo (`agendaPorUnidad` / `conSuUnidad`). Quitar o reasignar un anfitrión suelta a sus invitados y lo avisa (`liberados`, `aviso`; el `DELETE …/asignacion` responde 200 con cuerpo). El optimizador prioriza el pedido y su confirmación revalida cada compartido. **«La misma unidad»**: se comparte el conductor con su vehículo, así que basta UN traslado en común (un «dejar y retirar» comparte el dejar con un «solo dejar»); los traslados sin pareja los hace la misma unidad si la política completa lo permite y, si no, quedan pendientes con su motivo (`tramosPropios`, `aviso`). «Asignar conductor» sobre un operativo con algo compartido y algo pendiente completa solo lo pendiente (`porAsignar`). **Tres clases** (2026-10-19): COMPARTIDO, SECUENCIAL (no se cruza: la misma unidad lo hace después) y CONFLICTO; la unidad es la del GRUPO (A+B dejan juntos, B+C retiran juntos). **«Completo» comparte unidad (2026-10-20)**: cuarta clase CONTENIDO —un traslado DENTRO de un «completo» de la unidad, o un «completo» que ABARCA sus traslados— en el mismo sitio (misma zonal y, si ambos lo tienen, mismo punto); otro punto, solape parcial o exclusivo siguen siendo CONFLICTO. Asientos por momento (ver 2026-10-21); con ABARCA los tramos cubiertos se re-enraízan a la raíz (un grupo, un intervalo); el registro suma `contiene` / `contenidoEn` y `compartibles` suma `completo` y `personasConInvitado`. Lo que el conductor de la unidad hace FUERA del grupo también cuenta: `compartibles` y `compartir` evalúan los traslados compartidos con la política completa de ese conductor (`choqueFueraDelGrupo`), así que un «completo» no va en la unidad de quien a media mañana está en otro punto; `comparte` lista solo lo del mismo tipo y lo que va dentro de un «completo» va en `contiene`. **El «completo» es la raíz y lo hace también el automático (2026-10-21)**: una regla única pura, `encajarEnUnidad`, decide para la DAF a mano (`emparejar`), «Asignar» con varios operativos que se cruzan (`agruparEnElBloque`: los agrupa o 409, nunca dos traslados que se pisan sin marca), el optimizador (`contener`: con «compartir carro», un bloque de dejar/retirar dentro de un «completo» del MISMO punto conocido va primero en esa unidad, con los asientos de cada momento y la política fuera del grupo) y su confirmación (`compatibleAlConfirmar`). Cuando un «completo» abarca la unidad pasa a ser la RAÍZ y se re-enraízan a él los dejar/retirar que contiene, también los que entraron «con la misma unidad» sin marca, así que el orden en que se asignan no importa. La contención es solo de dejar y retirar (otro «completo» no se contiene). En los candidatos, quien está ocupado solo por esa unidad sale como `COMPARTE` («Comparte unidad con X», `compartirCon`). **Los asientos se cuentan POR MOMENTO (2026-10-21, decisión del negocio, definitiva)**: en cada momento en que viaja el que se suma (el inicio de cada traslado de la unidad mientras va a bordo), las personas DISTINTAS a bordo —el «completo» todo su horario (±`COMPARTIR_VENTANA_MIN`), cada dejar y cada retirar solo durante su traslado, y él— no pasan de los asientos de la placa (`personasPorMomento` / `maximoAbordo`, puras). Caso 21-OCT con la PMA-3370 en 3 asientos: a las 08:00 van el «completo» y los dos dejar (3), a las 16:00 el «completo» y los dos retirar (3): caben los cuatro; con 2, 409 «No caben a las 08:00: la unidad llevaría 3 personas y el vehículo tiene 2 asientos.». Lo mismo en `compartibles` (`asientosLibres` del momento más lleno, `personasConInvitado`, `asientosPorMomento: { tipo, hora, ocupados }[]`), «Asignar» con varios, el optimizador (`compartir` y `contener`) y su confirmación. Por unas horas del mismo día rigió «todo el grupo aunque no viaje a la misma hora»; se revirtió. Contrato: `docs/CONTRATO-compartir-unidad.md`.

Contratos en `docs/CONTRATO-ocupacion-por-tramos.md` y `docs/CONTRATO-huecos-libres.md`. Migración `20261014090000_daf_huecos_y_duracion_por_tipo` (solo parámetros).

### Ausencias de conductores (Flota y garajes, 2026-10-16)

La ausencia del conductor ya la leía toda la planificación (`t_disponibilidad.cond_id`); desde hoy se REGISTRA desde Flota: `AusenciasConductorController` / `AusenciasConductorService` / `AusenciasConductorRepository` en `transporte`, permiso `flota:ausencias` (migración de datos `20261016120000`). Mismas reglas puras que el personal, que salieron a `common/ausencias/reglas-ausencia.ts` (`reglas-personal.ts` las reexporta). Sin alcance por dirección ni autoría: la flota tiene un solo dueño, como el mantenimiento. Contrato: `docs/CONTRATO-ausencias-conductor.md`.

### Mantenimiento en Vehículos y baja con fecha (Flota y garajes, 2026-10-20)

**La página «Mantenimiento de vehículos» se retiró del frontend.** La parada se programa desde la pestaña Vehículos de Flota y sigue con el permiso `flota:mantenimiento`.

- **Disponibilidad:** `GET /administracion/flota/vehiculos/disponibilidad?fecha=` devuelve cada vehículo DISPONIBLE / EN_TALLER / DE_BAJA en la fecha, con sus paradas de la semana. Son dos consultas y usa el permiso `flota:administrar`; la pura es `disponibilidadDeFlota`.
- **Resumen:** `flota/resumen` suma `vehiculos.enTallerHoy`.
- **Aviso al programar:** `GET /transporte/vehiculos/:id/mantenimiento/impacto` lista los traslados ya asignados en el rango, para avisar antes de guardar. La parada no los retira.
- **Baja con fecha y autor** (D1, migración `20261020150000_baja_flota_con_fecha`, aditiva e idempotente, con relleno desde `t_auditoria`):
  - `*_baja_en` y `*_baja_por` en `t_vehiculo`, `t_conductor` y `t_ubicacion_flota`;
  - «de baja» sigue siendo `activo = false`, y las respuestas suman `estado`, `bajaEn` y `bajaPorNombre`;
  - la baja y la reactivación escriben solo eso, sin pasar por la edición completa: un conductor con un acta heredada incoherente ya no recibe 400 al darlo de baja.
- **Qué impide la baja** (D2, `politicas/baja-flota.ts`, la misma regla en `impacto-baja`, que devuelve `motivo`, y en el 409 `RECURSO_CON_ASIGNACION`):
  - traslados que aún no terminan; ya no cuentan los de hoy que terminaron ni el reflejo sin tramos;
  - un mantenimiento abierto del vehículo;
  - las TAREAS del conductor;
  - vehículos que duermen en el garaje desde hoy;
  - un cuadro CERRADO futuro **sí** bloquea: no se podría liberar.
- **Corrección:** una cita LISTO ya no detiene al vehículo en la ruta clásica (`ausenciasDeVehiculos`).

Contrato: `docs/CONTRATO-flota-y-garajes.md` §9.

### Traslados entre zonales (2026-10-20)

**Una sola regla, pura:** `politicas/traslados.ts` (`minutosTraslado`). El orden es el par explícito de `t_traslado_zonal`, luego misma zonal (`TRASLADO_MISMA_ZONA_MIN`), mismo sector (`TRASLADO_MISMO_SECTOR_MIN`) y otro sector (`TRASLADO_OTRO_SECTOR_MIN`). La matriz es **dirigida**, Chocó Andino = 90 es dato y un lugar desconocido vale 0.

- **NO_LLEGA:** `noLlega(hueco, traslado)` y `mensajeNoLlega` viven en `asignacion-conductor.policy.ts`. Con hueco igual al traslado **sí llega**. El motivo trae `detalles { desde, hacia, huecoMin, necesarioMin, faltanMin }` y «(faltan X)».
- **Costo:** un par que se pisa ya no suma traslado al costo; lo rechaza SOLAPAMIENTO.
- **La Jornada evalúa los avisos del carril POR BLOQUE** (`agruparCadenas`), como la asignación. Antes, tramo a tramo, marcaba un «no llega» entre el dejar y el retirar de un mismo operativo.
- **Antes de guardar la matriz:** `POST /administracion/traslados/verificar-impacto` (mismo cuerpo que el PUT, `flota:administrar`, no escribe). Dice qué asignaciones, desde hoy y por 60 días, dejarían de llegar con los pares propuestos.
  - Pura: `politicas/impacto-traslados.ts`.
  - Datos: una consulta, `tramosAsignadosEnRango`.
  - Guardar no retira nada.
- **Auditoría:** el PUT guarda `valorAnterior` por par.
- **Matriz validada del DMQ (2026-10-21):** migración de datos `20261021090000_matriz_traslados_dmq`. Carga como valor propio los 90 pares (simétricos, sin diagonal) que entregó la DAF, por `zona_codigo`. Inserta lo que falta y actualiza solo los pares de Chocó Andino que siguen en el 90 de la siembra; lo editado a mano no se toca. Deja una fila resumen en `t_auditoria` (`carga_matriz_dmq`, usuario 0, rol `DAF`). Revisión previa de solo lectura en `COMANDOS-PREPRODUCCION.md`.

Límites conocidos (I6–I9) y consumidores en el contrato: `docs/CONTRATO-traslados.md`.

### Jornada laboral (2026-10-23)

El **tipo de contrato** (Nombramiento / Ocasional) **se dio de baja** y lo reemplaza la **jornada laboral**, que deciden personal y conductores por igual (RN-26, RN-33).

| Pieza | Qué fija |
|---|---|
| **Catálogo** | `t_jornada_laboral`: nombre único, `jorl_dias` (1 = lunes … 7 = domingo) y una ventana `jorl_hora_inicio`/`fin` **opcional** (sin ella, cualquier hora de esos días). Se administra en «Ventanas y parámetros › Jornadas laborales» (`/administracion/jornadas-laborales`: leer pide sesión; escribir, `jornadas:administrar`, de ADMINISTRADOR y ADMINISTRADOR_DMIP). No se borra: se desactiva y quien la tiene la conserva |
| **Siembra** | Migración `20261023100000`: «Lunes a Viernes 8 horas» (1–5, 08:00–16:00) y «Lunes a Domingo 24/7» (1–7, sin horario). **Nadie queda con jornada**: el administrador la asigna a cada uno |
| **Sin jornada no se convoca** | Personal: `JORNADA_NO_ADMITE_TURNO` («no tiene jornada laboral asignada…»). Conductor: duro `SIN_JORNADA` |
| **Una sola regla** | `admiteJornada` (`talento-operativo/domain/jornada-laboral.ts`, pura): día fuera → `DIA_FUERA_DE_JORNADA`; horario fuera de la ventana → `FUERA_DE_HORARIO`. La usan `reglaJornadaLaboral` (personal, con la excepción de Instrucción con turno de cobertura) y `asignacion-conductor.policy.ts` (`JORNADA_FUERA_DE_HORARIO`) |
| **Conductor** | Su ventana lleva `MINUTOS_TOLERANCIA_FIN_CONDUCTOR` (30): la L-V le llega hasta las 16:30, como el nombramiento de antes (`politicas/jornada-conductor.ts`) |
| **Lo demás no cambia** | La 24/7 sigue sujeta a ausencias, cruce de horario y reglas de descanso (RN-24, RN-25, jornada máxima) |
| **Se retiró** | `e_tipo_contrato`, `func_tipo_contrato`, `cond_tipo_contrato`, `HORA_NOMBRAMIENTO_INICIO/FIN` y `HORA_NOMBRAMIENTO_CONDUCTOR_FIN`. La migración es irreversible: respaldar antes |
| **Pruebas de integración** | Las fichas toman la jornada con `test/jornadas-de-prueba.ts` (`cargarJornadas` en `beforeAll`; `JORNADAS.lv` = lo que era nombramiento, `JORNADAS.total` = ocasional) |

### Ventanas y parámetros: guardado único y valor de siembra (2026-10-24)

La pantalla pasó a pestañas y guarda los parámetros **todos juntos**.

| Pieza | Qué fija |
|---|---|
| **`PUT /parametros`** | Cuerpo `{ cambios: [{ clave, valor }] }` (1 a 60), mismo permiso `parametros:administrar` y `exigirAlcance` por clave (403). `ParametroPoliticaService.actualizarVarios` valida TODOS antes de escribir: clave inexistente → 404; repetida o no admisible → 400 `VALIDACION` con `detalles.errores: [{ clave, motivo }]` y **no guarda ninguno**. Si pasan, una transacción con su traza por clave; lo que no cambia no se escribe. `PUT /parametros/:clave` sigue, con la misma validación |
| **Respuesta** | Suma `valorSiembra`, `opciones` (listas: períodos y SI/NO/SIN_CONFIGURAR, de `opcionesDe` en `reglas-parametro.ts`) y `modificadoPorNombre` (una consulta con `autoresPorIds`) |
| **Migración `20261024090000`** | Aditiva e idempotente: `para_valor_siembra` con el valor de la migración que creó cada clave (NULL si no se conoce), y los mensajes de ventana con una hora escrita a mano pasan al sugerido con `{apertura}`/`{cierre}` (traza en `t_auditoria`, usuario 0, correlación `migracion-20261024090000`) |
| **Corrección** | `PERIODO_EQUIDAD` aceptaba cualquier texto: ahora SEMANAL, QUINCENAL o MENSUAL |
| **Un parámetro nuevo** | Su INSERT trae `para_valor_siembra`; sin entrada en el catálogo del frontend cae en «Otros» |

### Vehículo de otra institución (2026-10-23)

Sexta opción de «Transporte requerido»: el personal va en el vehículo de otra institución (por ejemplo GIR) y **la DAF no asigna vehículo**. Es **solo el tipo**, como «Propios medios»: no se guarda cuál institución lo presta (se decidió que era redundante con «Instituciones»; si hace falta, va en las observaciones).

| Pieza | Qué fija |
|---|---|
| **Enumerado** | `OTRA_INSTITUCION` en `e_tipo_transporte` (migración `20261023090000`, sin transacción) |
| **Una sola regla** | `pideVehiculoDaf` / `TIPOS_SIN_VEHICULO_DAF` (`operativos/domain/tipo-transporte.ts`). Tramos, alertas ALV-02/03/04, Jornada DAF (cuenta aparte en `otraInstitucion`), coincidencias, compartir y demanda de flota preguntan ahí. **No vuelva a comparar con `'PROPIOS_MEDIOS'` suelto**: el `switch` de `plan-tramos.ts` cae en COMPLETO por omisión y un tipo olvidado generaría tramos |
| **Estado** | `estadoTransporte` sigue PENDIENTE, como con el tipo PROPIOS_MEDIOS. Matriz, Jornada y PDF dicen «Otra institución» en el conductor y «No se activa» en la placa (`documentos/application/transporte-otra-institucion.ts`), y la Jornada y la Matriz llevan `tipoTransporte` para el distintivo |
| **Bandeja clásica** | `listarPendientesDeTransporte` excluye solo `OTRA_INSTITUCION`; con PROPIOS_MEDIOS sigue como antes |

### Reportes de solo lectura (2026-11-09)

Submódulo **`reportes`** (séptimo de negocio): Operativos, Personal y carga, Transporte y Zonas, con un generador (columnas, plantillas, PDF/Excel/CSV, segundo plano y centro de descargas), sin escribir nada en el cuadro. Las cinco fases están construidas (A a E).

| Pieza | Qué fija |
|---|---|
| **Permisos** | **Reportes — solo Dirección por ahora (2026-11-09).** `reportes:operativos`, `reportes:personal`, `reportes:transporte` y `reportes:zonas`, solo `DIRECTOR`. La migración `20261109150000_reportes_permisos_y_rango` los creó para la Dirección, los departamentales y la DAF; la `20261109180000_reportes_solo_direccion` (idempotente) los retira de DMIP_OPERATIVOS, DMIP_INSPECCIONES, DMIT_INSTRUCTOR y DAF. Sin el permiso, el reporte y sus exportaciones → 403. En `SEMILLA_ROL_PERMISO` y en el espejo del frontend. **Desde el 2026-11-10 también por ROL:** hace falta `DIRECTOR` además del permiso (`politicas/acceso-reportes.ts`, `ROLES_DE_REPORTES`, en `AlgunReporteGuard` de los dos controladores y en `tienePermiso`); sin él, 403 `ROL_NO_AUTORIZADO` «Por ahora los reportes son solo de la Dirección.» aunque «Permisos por rol» conceda el permiso |
| **Alcance (RN-48)** | Lo decide el servidor (`alcance-reporte.ts`, pura): la Dirección, **toda la AMC** aunque tenga además un rol departamental, con filtro por departamento, formulario y zonal. **Preparado sin uso hoy:** si se concede a la DAF, toda la AMC solo en transporte; a un departamental, los formularios que ESCRIBE o APORTA (`obtenerPermitidos`). Un `formularioId` ajeno o un `departamento` pedido por quien no es Dirección → 403 |
| **Periodo** | `desde`/`hasta` AAAA-MM-DD; más de `REPORTES_RANGO_MAX_DIAS` (siembra 92) → 400 |
| **Conteo** | Un operativo es un REGISTRO (`esLoteDeRegistro`): la patrulla 5/6 y el registro por zonas del 8 cuentan 1. El departamento es el rol que registró el código más antiguo; si no es departamental, el dueño del formulario |
| **Datos** | Repositorio propio de solo lectura (`$queryRaw` etiquetado, una consulta por periodo, sin N+1, índices existentes). Importa `configuracion` por servicio publicado y reutiliza funciones puras de `operativos/domain` |
| **Personal** | La carga compara el PROMEDIO SEMANAL (operativos ÷ semanas, mínimo 1) con `CARGA_OP_MEDIA`/`CARGA_OP_ALTA` (`nivelPorOperativos`). Las horas son la unión de las ventanas efectivas por registro. «En el maestro» de un departamental: las fichas activas de las áreas de sus formularios; de la Dirección, todo el maestro. Nombre, cargo y área: **nunca cédula, teléfono ni correo** |
| **Transporte** | Una solicitud por registro (como «Planificar el día»). Una fila por placa: traslados del alcance, la jornada más larga de un día (D8, todos los tramos de la placa) contra `DAF_MAX_JORNADA_HORAS` y «hojas X de Y emitidas» (por conductor y día, con la huella) |
| **Zonas** | Nombre del maestro `t_zonal`; un registro cuenta en cada zona que atiende; `zonasSinOperativos` |
| **Exportaciones** | `GET /reportes/:tipo/{pdf|xlsx|csv}` con `columnas` en orden: «Descargar ahora», hasta 31 días. Una tabla por reporte (`tabla-principal.ts`, grano: registro, persona, placa, zonal) con columnas de un catálogo cerrado (`catalogo-reporte.ts`, sin cédula). PDF con pdfkit y el membrete de la Matriz; Excel con `exceljs.stream.xlsx.WorkbookWriter`; CSV con escape de fórmulas. Cada archivo deja `EMITIR` sobre la entidad `reporte` (reporte, formato, filtros, alcance, columnas, ejecución) |
| **Generador y centro de descargas (2026-11-10)** | `GeneradorController`: configuración, estimación, ejecuciones (`t_reporte_ejecucion`) y plantillas (`t_reporte_plantilla`), migración `20261110120000`. Abre con cualquiera de los cuatro permisos (`AlgunReporteGuard`); lo ajeno es 404. La cola es la tabla (`FOR UPDATE SKIP LOCKED`, `TrabajadorReportesService` cada 5 s, sin Redis; `REPORTES_TRABAJADOR=false` lo apaga); la caducidad, una tarea diaria a las 02:00 (7 días). Archivos **cifrados** AES-256-GCM con `REPORTES_CLAVE_CIFRADO` en el volumen `reportes-generados` (nunca estático). Descargar desde el centro deja `DESCARGAR`. Ver §11 del contrato |
| **Título y duplicados (2026-11-10)** | Migración `20261110180000`: `reej_titulo` (el nombre de la plantilla, o «Operativos · <zonal / departamento / Todas las zonas>»), `reej_plantilla_id` y `reej_huella` (SHA-256 de tipo, fechas, departamento, zonal, formulario, columnas en orden y formato; `politicas/huella-reporte.ts`). Los dos modos aceptan `plantillaId` y `repetir`; con uno igual LISTO y sin caducar, **409 `REPORTE_YA_LISTO`** con `detalles.ejecucion`. Ver §12 del contrato |
| **ADMINISTRADOR** | No tiene los permisos |

Contrato: `docs/CONTRATO-reportes.md`. Integración: `test/reportes.integracion-spec.ts`.

### Transporte requerido: los seis tipos en todos los formularios (2026-11-10)

El 2026-11-09 restringimos los formularios `NO_APLICA` (1 FIJOS, 3 LIMPIA, 9 CBQ) a Propios medios u Otra institución, con 400 en el servidor. **El 2026-11-10 el negocio pidió retirarlo**: el registro, la edición, el registro por zonas, el adicional y «Formularios del cuadro» vuelven a ofrecer los seis tipos en todos los formularios y el servidor no valida el tipo contra la política. Lo que sigue igual: la DAF no asigna conductor en un formulario `NO_APLICA` (INV-13, `exigirVehiculoHabilitado`) y esos formularios no emiten alertas de transporte.

La migración `20261109120000_transporte_segun_politica_formulario` ya estaba aplicada en desarrollo y se conserva para no descuadrar el historial de Prisma: pasó a Propios medios el defecto del 9 y los operativos activos de esos formularios que pedían vehículo. `npm run reporte:transporte-sin-vehiculo` sigue listando, solo lectura, los operativos de esos formularios que piden vehículo.

### Órdenes firmadas con la firma electrónica del Director (2026-11-10)

**Cada orden la firma el Director con SU .p12 de Auth central** (variante A del plan): Transporte no guarda ningún `.p12` ni su clave. Se retiró el `.p12` del servidor (`FIRMA_URL`, `FIRMA_P12_PATH`, `FIRMA_P12_CLAVE`, `FIRMA_TOKEN`, `FIRMA_PAGINA`).

| Pieza | Qué fija |
|---|---|
| **Rutas** | `GET /ordenes-servicio/firma/estado` (`{ habilitada, motivo }`, según `signature.enabled` de Auth) y `POST /ordenes-servicio/firmar` (`{ codigos, contrasena }` → `{ firmadas, fallidas }`). Solo la Dirección |
| **Qué se firma** | Vigentes, completas (sin faltantes y con número), generadas por quien firma y sin firmar. Lo demás vuelve en `fallidas` con su motivo |
| **Cliente** | `documentos/infrastructure/firma-digital.client.ts`: pide el `.p12` con `GET /users/:id/signature/file` usando el `userId` DEL TOKEN de la sesión (una vez por lote) y firma con `POST /firmas/sign-pdf/upload`. El `.p12` y la clave viven en memoria; la clave viaja en `contrasena`, que la bitácora suprime. Un rechazo del token es 409, nunca 401 |
| **Sello** | `exportarOrdenMemorandoConFirma` lee con `pageBreakBefore` dónde quedó la línea de firma; el sello de Auth (210 × 62 pt) va centrado encima. El cierre (Atentamente, hueco, línea y firmante) no se parte: si no cabe, `pageBreakBefore` lo pasa entero a la página siguiente. No usar `unbreakable`: dentro de él pdfmake informa posiciones provisionales y el sello cae fuera de la línea |
| **Guardado** | `t_orden_firma` (migración `20261110200000`): el PDF firmado CIFRADO (`common/cifrado/cifrado-archivos.ts`, misma clave que los reportes), el titular del certificado, quién y cuándo. `…/memorando` entrega ese PDF tal cual. Traza `FIRMAR` |
| **Editar** | Guardar los editables de una orden firmada borra su firma (traza `ACTUALIZAR`): vuelve a «Pendiente de firma» |

**Firma en lote (2026-11-11).** `GET /ordenes-servicio/firma/pendientes?fecha=`, `POST /ordenes-servicio/firmar-lote` (202 `{ loteId, total }`) y `GET /ordenes-servicio/firmar-lote/:loteId` (avance; lote ajeno → 404). `application/firma-lote.service.ts` firma en segundo plano, una por una con `OrdenServicioService.firmarUna`, cada una en su transacción; la clave vive solo en memoria mientras dura el lote; una ya firmada queda `YA_FIRMADA`; al arrancar, lo interrumpido pasa a `FALLIDA` («Se interrumpió: vuelva a intentar.»). Un lote por firmante (409 `FIRMA_LOTE_EN_CURSO`), una sola instancia del backend. Tablas `t_orden_firma_lote` / `t_orden_firma_lote_item` y `t_orden_firma.orfl_id` (migración `20261111120000`). La traza `FIRMAR` lleva `lote`.

**Envío por correo (2026-11-12).** `GET /ordenes-servicio/correo/estado`, `GET /ordenes-servicio/correo/firmadas?fecha=` y `POST /ordenes-servicio/correo/enviar` (`{ envios: [{ ordenId, correos }] }`, 1 a 20). Solo vigentes y firmadas, con el PDF firmado; solo a los correos de la ficha del funcionario (el servidor rechaza otros, RN-49). Servicio Notificaciones de la AMC v1.2.1 (`documentos/infrastructure/correo-notificaciones.client.ts`): responde 201 `{ id, status: "QUEUED" }` (en cola); se autentica con un JWT `service` de 30 s firmado con `AUTH_JWT_SECRET` en cada envío (`service: "transporte"`, que Notificaciones debe tener en `NOTIFICATIONS_ALLOWED_SERVICES`), con `X-Idempotency-Key`; `NOTIFICACIONES_SERVICE_URL` (pruebas `https://usit-notificaciones.quito.gob.ec/api`, producción `https://notificaciones-sigoc.quito.gob.ec/api`) y `EMAIL_SERVICE_MOCK` (simulado por omisión fuera de producción). Historial `t_orden_envio_correo` (migración `20261112090000`) y traza `ENVIAR_CORREO` sin las direcciones. Si el servicio no responde, el lote se detiene. Contrato: `docs/CONTRATO-envio-correo-ordenes.md`.

Contrato: `docs/CONTRATO-firma-electronica.md`. Pendiente en Auth: la variante B (firmar sin que el `.p12` salga de Auth) y restringir `GET /users/:id/signature/file` al propio usuario.

### Plantilla de la orden configurable (2026-11-11)

**El encabezado (PARA y ASUNTO), la tabla de control, las columnas del Apartado Cuarto y la columna IDS de la tabla inferior se configuran por VERSIÓN de plantilla** (`plor_configuracion` / `plov_configuracion`), con la regla única `documentos/domain/configuracion-plantilla.ts`.

| Pieza | Qué fija |
|---|---|
| **Nula = el PDF de antes** | Una versión sin configuración es `legada`: valores por omisión y los anchos de columna de siempre. Una vigente con la Versión 1 se ve igual |
| **Columnas** | IDs, Fecha, Zonal, Control, Punto, Funcionario, Teléfono, Conductor, Placa, Institución, en orden fijo, al menos una; anchos relativos normalizados al 100 %; más de 7 → 7,5 pt. Conductor y Placa sin DAF: «Por asignar» |
| **`{{funcionarios}}`** | El funcionario de la orden (el de PARA): RN-49 intacta. Nunca faltante |
| **Foto** | `oser_operativos_foto`: desde el 2026-11-11 se toma AL FIRMAR (`firmarUna`), con el conductor y la placa de ese momento, y se guarda con la firma. Pendiente de firma, la orden se imprime en vivo |
| **Tabla de control oculta** | «Elaborado por» y siglas se guardan pero no se exigen (`tablaControlOculta`) salvo que el cuerpo los use |
| **Migración `20261111090000`** | Columnas nuevas y la versión siguiente de los tres formatos (encabezado y tabla de control apagados, Fecha/Zonal/Institución, «Funcionarios responsables: {{funcionarios}}»); solo los borradores pasan a ella |

Contrato: `docs/CONTRATO-plantilla-orden-configurable.md`.

### Órdenes de servicio: solo la Dirección y un formato por departamento (2026-10-27)

| Pieza | Qué fija |
|---|---|
| **Quién emite** | `ROLES_QUE_EMITEN_ORDENES` (`documentos/domain/formato-orden.ts`), hoy solo `DIRECTOR`. Lo leen `DirectorGuard` y `emitir`. En las rutas de la Dirección `DirectorGuard` va ANTES que `PermisosGuard`: todo otro rol recibe 403 `ROL_NO_AUTORIZADO` «Solo la Dirección emite órdenes de servicio.». `mias` y `documento` solo exigen sesión |
| **Una orden por persona** | Una por cada `t_asignacion_personal` del operativo (ya era así; la patrulla tiene un operativo por persona) |
| **Formato por área** | `formatoDelArea` (`ROL_DEL_AREA`): INSTRUCCION → DMIT_INSTRUCTOR, OPERATIVOS → DMIP_OPERATIVOS, GENERAL/TECNICO → DMIP_INSPECCIONES. Se elige por el área de la persona, no por el formulario. Sin formato, la persona no recibe orden y va en `sinFormato` con «No hay formato de orden para <departamento>. Configúrelo en Editar plantilla.»; las demás se emiten |
| **Contrato** | `POST /operativos/:id/ordenes-servicio` → `{ ordenes, sinFormato }`. Cada orden suma `formato: { departamento, nombre } | null`. Plantillas: `GET /plantillas-orden` (los tres) y `GET`/`PUT /plantilla-orden/:departamento`, `POST /plantilla-orden/:departamento/previsualizar` (`DepartamentoFormatoPipe`: otro valor → 400). Se retiraron `GET`/`PUT /plantilla-orden` sin departamento |
| **Plantillas** | `t_plantilla_orden.plor_departamento` (único parcial `uq_plantilla_departamento`). Guardar un formato sube SU versión y regenera SUS borradores (de cualquier Director); los otros dos y las vigentes no cambian. El primer «Guardar» de un formato sin configurar lo crea en la versión 1. Las plantillas por Director y la base quedan sin uso |
| **Migración `20261027120000`** | Idempotente. Crea los tres formatos copiando la plantilla actual (la de Director más reciente; si no, la base) y pasa los BORRADORES al formato de su área. Las vigentes no se tocan |

### Personal por lote (2026-10-28)

**`PUT /operativos/:id/personal/lote`** (`OperativosService.guardarPersonal`) recibe el **conjunto final** de personas con su turno. Aplica altas, bajas y cambios de horario en **una transacción: todo o nada**.

| Pieza | Qué fija |
|---|---|
| **Validaciones** | Las de asignar, retirar y cambiar turno, todas antes de escribir: participación, cuadro escribible, RF-063 (el compartido solo toca lo suyo), composición de cada alta sobre lo que queda tras las bajas, elegibilidad de cada alta y cada cambio, y 409 `CAMBIO_CON_TRANSPORTE` sin `confirmarLiberacion`. La ventana la pone `VentanaCargaGuard` |
| **Rechazo** | El primero detiene el lote con `detalles.funcionarioId` y no se escribe nada |
| **Ventana (RN-66)** | Se re-deriva si un turno cambia o un alta no cabe; quitar a alguien no la encoge |
| **Quién lo usa** | El cajón de aporte (Mis operativos, Registro) y el de la Jornada, con «Guardar cambios», en todas sus variantes |
| **Patrulla 5/6 (2026-10-29)** | Con `variosPorPersona` sin `cantidadPorPersona`, el conjunto es el de TODO el registro (`guardarPersonalDePatrulla`): una persona nueva crea su código por prefijo de área (`crearAporteEn`, en la misma transacción), una quitada retira su código con la regla de «Eliminar» (borrado, o baja lógica con órdenes) y un turno cambiado ajusta la ventana de su código. La respuesta suma `identificadoresDelRegistro`. Integración: `test/aporte-patrulla-lote.integracion-spec.ts`. **Reemplazo (2026-10-31):** una persona con `reemplazaA` (el `funcionarioId` de quien sale) toma su código, que se CONSERVA —misma área, composición y elegibilidad, como `reemplazarPersonal`—, en la misma transacción; un `reemplazaA` que no sale del registro es 400. Lo usa «Editar patrulla» (`CajonEditarPatrulla`) |

Los tres endpoints de una persona siguen. Contrato: `docs/CONTRATO-personal-por-lote.md`.

### Una persona y un tipo de personal por operativo (2026-10-28)

El formulario 8 lleva **una sola persona** y **un solo tipo de personal** (Inspector General o Técnico). No es un `if` con el número: son dos columnas de `t_formulario`, que se editan en la administración de formularios (migración `20261028120000_una_persona_y_un_tipo_por_operativo`).

| Pieza | Qué fija |
|---|---|
| **`form_max_personas`** | Tope por operativo; `NULL` = sin tope. El 8 lleva 1 (`ck_formulario_max_personas`: ≥ 1) |
| **`form_elegir_una_area`** | Todas las personas del operativo, de una misma área. Solo el 8 |
| **Validación** | `motivoTopeDePersonas` y `motivoAreasMezcladas` (`politicas/composicion-personal.ts`) → **400** `ValidacionError` antes de escribir: «El formulario 8 admite una sola persona por operativo.» / «… un solo tipo de personal por operativo.». En el registro, el adicional, `asignarPersonal` y el lote. `reemplazarPersonal` ya exige la misma área |
| **Composición** | Con `elegirUnaArea`, una persona de cualquiera de las áreas deja el registro **completo** (`estadoDeComposicion`): ni la nota «falta…», ni la Jornada, ni el cierre del cuadro reclaman el otro tipo |
| **Catálogos** | `GET /formularios/:codigo/catalogos` suma `maxPersonas`, `elegirUnaArea` y `prefijosPorArea` (el prefijo ordinario de cada área, IG/IT). Desde el 2026-11-04 suma también `areasAdmitidas` (`t_formulario_area`) y `esPatrulla`: con General y Técnico admitidos, el frontend elige el personal por área, sin «Todas», y en la patrulla nombra el área que falta sin bloquear (PV-29) |

El prefijo IG/IT sigue saliendo del área de la persona.

### Registro por zonas del formulario 8 (2026-10-28)

Un registro del 8 es **un solo operativo lógico**: una persona de un tipo (IG o IT) que atiende una o más zonales en el mismo horario. Cada zona lleva su zonal, su punto, sus instituciones, su tipo de control y su **cantidad** de identificadores. Persona, horario, transporte y observaciones son comunes. Todos los identificadores comparten `oper_grupo_registro`.

| Pieza | Qué fija |
|---|---|
| **Configuración** | `form_cantidad_por_zona` (solo el 8), junto a `form_max_personas` y `form_elegir_una_area`. Llega en catálogos y en la administración de formularios |
| **Migración `20261028150000_registro_por_zonas`** | La columna y `t_registro_operativo` (`rope_grupo_registro` PK, zona y punto principales). Rellena los registros del 8 que ya existían con la zonal de orden 1 y el punto del primer identificador. Idempotente |
| **Alta** | `POST /operativos/por-zonas` (`RegistrarPorZonasDto`, mismas guardas que el registro). Más de una persona da 400 «El formulario 8 admite una sola persona por operativo.». Cada zona se valida con `exigirCatalogosDelFormulario`. La numeración es correlativa zona por zona, en la serie común IG/IT del formulario |
| **Zona principal** | `indiceZonaPrincipal` (`operativos/domain/registro-por-zonas.ts`): la zonal del Maestro si está entre las elegidas y, si no, la Zona 1. Se guarda en `t_registro_operativo` |
| **Concurrencia** | `bloquearSerie` (`pg_advisory_xact_lock(cuadro, formulario)`, plantilla etiquetada) antes de leer el máximo secuencial, en TODOS los registros. Dos registros simultáneos no duplican números; el reintento por P2002 sigue como red |
| **Edición** | `PUT /operativos/registro/:grupoRegistro/zonas` con el estado final. Si sube la cantidad, los identificadores nuevos toman el siguiente número del día; si baja, se retiran los números más altos de esa zona; una zona quitada retira los suyos. Cambiar la principal con transporte asignado pide `confirmarLiberacion` y libera el registro. `editarPatrulla` rechaza un registro por zonas (400) |
| **Vista previa** | `GET /operativos/proximo-identificador?fecha&formulario&area`: prefijo y siguiente número, sin reservar |
| **Cruce de horario** | `ElegibilidadRepository.asignacionesDelDia` excluye el registro entero del operativo que se edita. `unaVezPorRegistro` cuenta el registro una vez para el cruce, la jornada máxima y la carga. Contra otros formularios, y entre dos registros distintos del 8 de la misma persona, el cruce se mantiene |
| **DAF** | Es un **registro agrupado**, como la patrulla 5/6 desde el 2026-11-04 (ver «Registro agrupado para la DAF»). «Propios medios» y su reversión alcanzan al registro (`otrosDelRegistroPorZonas`). El resumen, el plan y la hoja de ruta llevan los identificadores y «También atiende» |
| **Listados** | Las filas llevan `esZonaPrincipal` (`domain/zona-principal.ts`). El PDF de la Matriz ordena por persona, con la zona principal primero y, desde el 2026-10-30, en dos niveles: lo del operativo una vez, zonal/punto/tipo/instituciones por zona con su rango y «Zona principal», «Z1 ·» en cada código y un filete entre zonas (`documentos/application/bloques-de-zona.ts`). Desde el 2026-11-06 un registro de UNA zona y varios códigos también va por zonas: la zona una vez con su rango y «N controles · 1 zona», sin «Z1 ·», «Zona principal» ni «Prioridad» (`tieneVariasZonas`); uno de un solo código se imprime como fila normal. La Matriz suma `cargo` en `personal` |
| **Retiro del registro completo (2026-10-31)** | `DELETE /operativos/registro/:grupoRegistro` (`retirarRegistro`, permiso `operativos:retirar`): el operativo es UNO aunque tenga varios códigos. Retira TODOS en una transacción, todo o nada, con PV-10 por código (sin órdenes ni adicionales se borra; si no, baja lógica). Solo el rol que lo registró (403), cuadro abierto, ventana por `VentanaCargaGuard`; un código con adicional vigente detiene el retiro entero (409 `OPERATIVO_CON_ADICIONALES`). Responde `{ retirados, eliminados, desactivados, identificadores, identificadoresDesactivados }`. **Desde el mismo día también la patrulla 5/6** (es UN operativo): la retira el rol dueño del formulario, que la registró, con los códigos que aportó el DMIT incluidos; el DMIT recibe 403 |
| **Adicional** | Nace de UN código (el primero de la zona principal) y es un operativo normal de una sola zona, con prefijo IGA/ITA por área: hereda la persona y la zona principal, editables. No es un registro por zonas |
| **Datos heredados** | El script de los registros agrupados (ver abajo) |

`ActualizarTransporteDto` no cambió: la DAF sigue escribiendo dos campos. Pruebas: `test/registro-por-zonas.integracion-spec.ts` (14 correlativos, concurrencia, una sola solicitud en la DAF, dos personas rechazadas).

### Registro agrupado para la DAF (2026-11-04)

**Todo registro agrupado es UNA solicitud para la DAF, con UN conductor y UN vehículo**: la patrulla 5/6 (IGECU, ITECU y el INECU que aporta el DMIT) y el registro por zonas del 8. Qué es un registro agrupado lo dice `esLoteDeRegistro` (formularios `variosPorPersona`, sin el adicional), la misma regla del cuadro. No hay ramas por número de formulario.

| Pieza | Qué fija |
|---|---|
| **Agrupación** | `agruparRegistros` (`transporte/application/politicas/registro-agrupado.ts`) agrupa por `grupoRegistro` con `esRegistroAgrupadoParaDaf`. `operativosDeFecha` entrega solo al representante, anotado con `registro` |
| **Representante** | `representanteDeLote` (`operativos/domain/registro-operativo.ts`): entre los códigos del rol DUEÑO (el `creadoPorRol` del código más antiguo) aplica `representanteDelRegistro` (zona principal y secuencial). El código que aporta el DMIT nunca representa a la patrulla. En el 8 el representante es el de siempre. Lo usan la DAF, la edición por zonas, «Editar patrulla» (si sale el representante, sus tramos pasan al siguiente con `moverTramos`) y el script |
| **El representante habla por el registro** | `comoRegistro` (repositorio de planificación): en la planificación lleva el personal de TODOS sus códigos (sin repetir) y el horario envolvente. Así asientos, tramos, optimizador, compartir y la Jornada DAF miden el registro entero. Es solo lectura |
| **Asignación** | Asignar, evaluar, quitar, liberar y compartir resuelven el representante (`representantes`); `sincronizarOperativos` copia conductor y placa a TODOS los códigos, el INECU incluido. Con 2 asientos y 3 personas, 409 de asientos |
| **Aporte posterior** | `crearAporteEn` (aporte de una persona, lote de la patrulla y «Editar operativo») copia conductor y placa de un código ASIGNADO del registro, sin tramos propios |
| **Avisos** | `avisosDelRegistro`, calculados al leer en el resumen de los 4 pasos (`registro.avisos`): «No caben: el registro tiene N personas y la PLACA tiene M asientos.» y «El horario del registro ya no coincide con el transporte asignado.». No se guardan ni liberan la asignación |
| **Liberación** | Cambiar tipo, horario o zonal de un código (o un turno en la patrulla) libera TODOS los códigos del registro (`liberarTransportePorCambio`, alcance `registro`); el estado de cada código se lee dentro de la transacción, sin trazas repetidas |
| **Contrato de «Planificar el día»** | `registro` suma `personas` y `avisos` (los dos opcionales para el frontend). Los identificadores se compactan con « · » entre prefijos distintos y «,» dentro de un prefijo (`compactarIdentificadores`, back y front): «IGECU-001 · ITECU-001»; la tarjeta agrega la fecha una vez. El UUID del registro nunca se muestra |
| **Hoja de ruta (JSON y PDF)** | Una fila por registro, tipo y hora (los tramos heredados de otros códigos no se repiten), con los identificadores compactados, la unidad del dueño («+ DMIT · Instrucción» si aportó) y `FilaHojaRuta.personal` (personas distintas; las tareas, 0 y «—» en el PDF). Columna «Personal» entre Tipo y Operativo. El conteo sale de la misma lectura en lote |
| **Datos heredados** | `node dist/scripts/tramos-registro-agrupado.js` reporta los tramos de los códigos que no son el representante, patrullas incluidas. Con `--aplicar --usuario=<id>` borra solo los que no tienen conductor; los asignados quedan en el reporte para que la DAF los reasigne |

Pruebas: `test/registro-agrupado-patrulla.integracion-spec.ts` (una solicitud, una asignación para los dos códigos, hoja de ruta con Personal 2 y 3, el aporte hereda, quitar libera los tres, 409 con 2 asientos).

### Ocupación del día al asignar personal (2026-10-31)

`GET /personal/elegible` suma a cada persona `operativosDelDia`: sus operativos vigentes de la fecha, con `identificador`, `formulario { numero, codigo }`, horas, `zonal` (la de orden 1) y `punto`. Sale de UNA consulta para toda la lista (`ElegibilidadRepository.ocupacionDelDia`, con `unaVezPorRegistro`), no de una por persona.

- **`excluirRegistro`** (UUID opcional): el `grupoRegistro` que se edita o al que se aporta. Sus códigos no cuentan, así nadie sale cruzado con su propio operativo.
- **RN-48:** de un formulario que el rol no ve (`FormulariosService.obtenerPermitidos`) solo viajan las horas, con `ajeno: true`.
- **Es informativo.** El cruce lo sigue decidiendo RN-28 al guardar; el frontend lo anticipa con su espejo (`seCruzan`).

### Id único del registro (2026-10-27)

**Todo operativo lleva `oper_grupo_registro`, nunca nulo** (decisión del negocio). Es el id del operativo como registro: lo comparten los operativos que nacen de un mismo registro (patrulla 5/6 y Form 8, uno por persona/código), y un registro de un solo operativo y el adicional tienen el suyo. El aporte del DMIT hereda el de la patrulla.

| Pieza | Qué fija |
|---|---|
| **Alta** | `registrar` genera un `randomUUID()` por registro, en todos los formularios; `registrarAdicional`, uno propio (no el del padre) |
| **Migración `20261027090000`** | Rellena los NULL con `gen_random_uuid()` (uno por operativo), deja la columna `NOT NULL DEFAULT gen_random_uuid()` y crea `idx_operativo_grupo_registro`. Idempotente |
| **Agrupar ≠ tener id** | «Nulo = suelto» ya no existe. Qué se agrupa lo decide `esLoteDeRegistro` (`operativos/domain/registro-operativo.ts`): formularios `variosPorPersona`, sin el adicional. Las respuestas de operativos, Jornada y Matriz llevan `esLote`, y el PDF de la Matriz agrupa con la misma regla. **No vuelva a preguntar `if (grupoRegistro)`** para decidir si es lote |
| **Patrulla** | `PATCH /operativos/patrulla/:grupoRegistro` con el id de un operativo que no es lote responde 404, como una patrulla inexistente |

### Composición del registro (RN-31 y RN-32, 2026-10-22)

**La composición se mide POR REGISTRO (`grupoRegistro`), no por operativo.** Los formularios de «un operativo por persona» (5, 6 y 8) parten un registro en varios operativos de una persona; medidos uno por uno, cada código reclamaba las áreas de sus compañeros y la Jornada avisaba «N operativos esperan personal» sobre patrullas completas. Reglas puras en `operativos/application/politicas/composicion-personal.ts` (`personalPorRegistro`, `claveDeRegistro`, `areasPorInformar`).

- **Quien APORTA** (el DMIT en el 4 y el 6) sigue recibiendo `areasPendientesDelRol`, medido sobre todo el registro: es el aviso de arriba y el «Falta …» de Acciones. El frontend lo cuenta una vez por registro.
- **Quien REGISTRA** (ESCRITURA) ya no recibe pendientes: recibe `composicionPorInformar` en la Jornada y `composicion.areasPendientes` en los operativos, y la pantalla lo pinta como nota informativa en Observaciones. Decide él si agrega a esa persona. Solo en formularios de varias áreas, **incluido el 8**, que no es patrulla (decisión del negocio).
- **El cierre del cuadro también mide el aporte compartido POR REGISTRO (2026-10-27).** En la patrulla el aporte del DMIT es su propio operativo (INECU) del mismo registro; medido por operativo, IGNECU/ITNECU bloqueaban el cierre con «falta DMIT_INSTRUCTOR» con la patrulla completa. Regla pura `faltantesDeAporte` (`cuadro-diario/domain/aporte-compartido.ts`), con `esLoteDeRegistro`; un formulario de un operativo (el 4) se sigue midiendo por operativo.
- **Mis operativos y el panel:** `OperativosService.personalDelRegistro` trae el personal de todo el registro en una consulta (`personalDeRegistros`), también el del operativo que aportó otro departamento, y el controlador arma `composicion` con `composicionDelRegistro` en cada respuesta.

### Alineación con `SIGOC_Logica_de_Negocio_Transporte_DAF.md` (2026-10-15)

- **Sin vehículo vale, y se dice.** `vehiculoId: null` se evalúa sin vehículo (sin taller, asientos ni arranque lejos) y lleva el aviso `SIN_VEHICULO` «Asignado sin vehículo: falta la placa.». El operativo sigue PENDIENTE hasta tener placa: el reflejo necesita los dos.
- **Sustitución de flota.** `POST /transporte/evaluar/vehiculos` evalúa cada placa activa del día para un conductor y un bloque (`PLACA_OCUPADA` = RN-DAF-01). El conductor no está amarrado a su habitual. El optimizador le cambia la placa a mitad de jornada **solo** si la de hoy está en el taller (G6). Contrato: `docs/CONTRATO-sustitucion-flota.md`.
- **Duración del tramo (D7): parámetro por tipo, no la matriz.** El tramo empieza y termina en la zonal del operativo; la matriz daría siempre «misma zona» (15 min) y contaría dos veces el traslado, que ya cobran `NO_LLEGA` y los huecos ENTRE tramos. Tomar la matriz exige saber dónde aborda el personal (§7, sin definir).
- **Jornada máxima (D8): el lapso** del primer inicio al último fin, no la suma de horas al volante. Las horas de conducción se muestran solo como dato.
- **Cobertura de la matriz**: `GET /administracion/traslados` devuelve `cobertura: { posibles, sinTiempo }` (sin el DMQ): los pares que aún usan la regla general.

| Código del documento | Código del sistema |
|---|---|
| `LIBRE_SIN_ACTIVAR` | `LIBRE_NO_ACTIVADO` |
| `VEHICULO_TALLER` | `VEHICULO_EN_TALLER` |
| `CAPACIDAD_ASIENTOS` | `ASIENTOS` |
| `SOLAPAMIENTO` (vehículo) | `PLACA_OCUPADA` / 409 `VEHICULO_OCUPADO` |
| `SOLAPAMIENTO`, `NO_LLEGA`, `JORNADA_MAXIMA` | iguales |

No se renombran: el frontend depende de ellos.

**Script `src/scripts/tramos-desde-asignacion-clasica.ts`**: a cada operativo asignado por la ruta clásica que no tiene tramos le crea los suyos con ese conductor y vehículo. Sin él, para la agenda ese conductor estaría libre a esa hora. Mismo patrón que la limpieza de catálogos: sin `--aplicar` solo reporta, una transacción, traza con la correlación `tramos-clasicos-AAAA-MM-DD`, idempotente.

```bash
docker exec transporte-app node dist/scripts/tramos-desde-asignacion-clasica.js                          # reporte
docker exec transporte-app node dist/scripts/tramos-desde-asignacion-clasica.js --aplicar --usuario=<usua_id>
```

Las pruebas de integración viven en `test/` con su propia configuración, a propósito: si
dependieran de la base dentro de `npm test`, esa suite fallaría por el entorno y dejaría de ser
una señal útil.

**Y corren contra su propia base, `transportedb_pruebas`**, no contra la de desarrollo.
`ck_formulario_numero` solo admite del 1 al 9: si el catálogo institucional ocupa los nueve
casilleros, las suites no tienen dónde crear los suyos. La preparación está en `DESPLIEGUE.md` §4.1;
la semilla detecta esa base por su nombre y **no** le siembra los formularios.

Docker: `docker compose up -d --build`. Las migraciones **no** se aplican al arrancar el
contenedor; son un paso explícito del despliegue con `npx prisma migrate deploy`.

El servicio `transporte-app` declara `build:` **e** `image:`: sin lo primero, `--build` levantaba
la imagen anterior sin avisar. Tiene comprobación de salud contra `/api/v1/estado`, y el frontend
espera a que esté sana.

---

## 4. Arquitectura

Cuatro capas por submódulo:

```
src/modules/<submodulo>/
├── presentation/     Controllers + DTO. Sin reglas de negocio, sin Prisma
├── application/      Services y policies. Sin HTTP, sin Prisma directo
├── domain/           Objetos de valor con comportamiento. Sin dependencias externas
└── infrastructure/   Repositories. Único punto que toca PrismaService
```

Seis submódulos, uno por contexto delimitado:

| Submódulo | Responsabilidad |
|---|---|
| `configuracion` | Los nueve formularios, catálogos, ventanas de carga, parámetros de política |
| `talento-operativo` | Personal, disponibilidad, historial y **todas las reglas de descanso** |
| `cuadro-diario` | Ciclo de vida de la jornada: apertura, estados, cierre |
| `operativos` | Núcleo. Registro, edición y asignación de personal |
| `transporte` | Asignación de conductor y vehículo. **Solo dos campos** |
| `documentos` | Matriz consolidada y órdenes de servicio |

### Comunicación entre submódulos

Solo por **servicios publicados**. Prohibido importar el repositorio de otro submódulo.

| Origen | Destino | Servicio |
|---|---|---|
| `operativos` | `talento-operativo` | `ElegibilidadService.verificar()` → veredicto y motivo, **no datos del funcionario** |
| `transporte` | `talento-operativo` | `ElegibilidadService.evaluadorDeConduccion()` → veredictos RN-44 y RN-25 del conductor, por lote (2026-10-14) |
| `operativos` | `configuracion` | `FormulariosService.obtenerDefinicion()` |
| `transporte` | `operativos` | `OperativosService.asignarTransporte()` |
| `operativos` | `transporte` | Por **puerto** (registro que `transporte` llena al iniciar), sin importar el módulo: `RegistroHerenciaTransporte` (el adicional hereda, 2026-10-14) y `RegistroCompatibilidadCompartir` (¿van juntos en la misma unidad?, 2026-10-19) |
| `documentos` | `operativos`, `transporte` | Servicios de consulta |
| Todos | `cuadro-diario` | `CuadroDiarioService.puedeEscribir()` |

---

## 5. Los siete roles

> **Una persona puede tener VARIOS desde el 2026-08-19**, y valen todos a la vez: ve la
> **unión** de los formularios de cada uno. Los roles viven en `t_usuario_rol`, no en una
> columna de `t_usuario`.
>
> No es lo que modela el portal de Auth —que hace elegir uno en «Seleccione un rol»— pero
> es lo único construible mientras el canje no transmita cuál se eligió: el desajuste D-5,
> pendiente de ese equipo. El día que lo transmita, la tabla sigue valiendo.
>
> **`usuario.rol` cambió de significado**: ya no es «el rol del usuario» sino **el rol bajo
> el que se hace esta petición**, que la cadena de guardas estrecha —`PermisosGuard` al rol
> que otorga el permiso exigido, `FormularioRolGuard` al dueño del formulario— (desde el RBAC
> del 2026-09-16; antes lo estrechaba `RolesGuard` al rol que el endpoint admitía). Es lo que
> se graba en `oper_creado_por_rol` y `audi_rol`. Para preguntar «¿tiene este rol?» se usa
> `usuario.roles`.
>
> **Los operativos se leen Y se escriben con la UNIÓN de los roles, no con `usuario.rol`
> (2026-09-09).** `RolesGuard` estrecha `usuario.rol` al **primero** de la lista del endpoint,
> y para un endpoint sin código de formulario en la ruta —`GET /operativos`, `PATCH/DELETE
> /operativos/:id`, `.../personal`— ese primero casi nunca es el rol que corresponde al
> operativo. Por eso `OperativosService.consultar` y las escrituras (`editar`, `retirar`,
> `registrarAdicional`, `asignarPersonal`, `retirarPersonal`, `actualizarTurnoPersonal`,
> `obtener`) reciben **`usuario.roles`**: la lectura muestra la unión; la escritura autoriza si
> **alguno** de sus roles crea/participa y **actúa bajo ese** —`rolPropietarioEntre` /
> `rolParticipanteEntre`—, que es el sombrero correcto para `oper_creado_por_rol` y `audi_rol`.
> Un solo rol se comporta igual que antes (los métodos tienen `roles = [autor.rol]` por
> defecto). La regla «cada departamento edita y retira los suyos» **no cambió**: sigue
> exigiendo el rol que lo creó; lo que se corrige es que una persona con ese rol —entre
> otros— deje de ser rechazada por el orden de la lista.
>
> **Pero un rol de LECTURA TOTAL (`DIRECTOR`/`DAF`) NO amplía el listado departamental
> (Camino B, 2026-09-10).** `consultar` acota `visiblesPara` a los roles DEPARTAMENTALES del
> usuario (`DMIP_OPERATIVOS`, `DMIP_INSPECCIONES`, `DMIT_INSTRUCTOR`); si tiene alguno, ve la
> unión de ESOS —no todo— aunque además sea Dirección o DAF. Solo la Dirección o la DAF
> **«puras»** —sin ningún rol departamental que acotar— ven la jornada entera por este
> endpoint; su visión completa vive en sus pantallas propias (matriz, órdenes, transporte).
> Motivo: con el desajuste D-5 (Auth no transmite el rol elegido) este módulo recibe TODOS
> los roles a la vez, y sin este recorte quien tuviera DIRECTOR encima veía en P-01/P-02 lo
> de todos los departamentos. `obtener` conserva el «ve todo» de Dirección/DAF (la Dirección
> abre cualquier operativo para emitir su orden).

Seis departamentales, que escriben en el cuadro, y uno que no.

| Rol | Escritura |
|---|---|
| `DMIP_OPERATIVOS` | Formularios 1, 2, 3, 4 |
| `DMIP_INSPECCIONES` | Formularios 5, 6, 8 |
| `DMIT_INSTRUCTOR` | Formularios 7, 9 y cupo de una persona en el 6 |
| `DAF` | **`conductorId` y `vehiculoId`** en los nueve formularios, **y las pantallas de flota** (Conductores/Vehículos y Mantenimiento) desde el 2026-09-10 |
| `DIRECTOR` | Solo lectura: matriz (ve y exporta el PDF), emite órdenes y **cierra/reabre** el cuadro. Desde el 2026-09-10 ya **no** ve «Jornada de los conductores» |
| `ADMINISTRADOR_DMIP` | Catálogos, personal, ventanas, parámetros y cuentas — todo el admin **menos** la flota |
| `ADMINISTRADOR_DMIT` | **Personal (P-07), acotado a Instrucción** desde el 2026-09-02 |
| `ADMINISTRADOR_DAF` | **Flota**: Conductores/Vehículos y Mantenimiento |
| `ADMINISTRADOR` | **Administrador general (reactivado el 2026-09-10): TODO el módulo de administración, incluida la flota** |
| `FUNCIONARIO` | **Ninguna. Retirado el 2026-09-10**: el personal de campo ya no inicia sesión (sus órdenes se generan desde P-05). Conservado vacío en el enumerado |

> **La administración, tras el reajuste del 2026-09-10.** `ADMINISTRADOR_DMIP` abre todo el
> módulo de administración **menos la flota**; `ADMINISTRADOR_DAF` abre **solo la flota**
> (Conductores/Vehículos y Mantenimiento), que además comparte con la `DAF`; `ADMINISTRADOR_DMIT`
> sigue **solo** con el maestro de personal (P-07) acotado por `t_rol_direccion` a Instrucción.
> Y por encima de todos, `ADMINISTRADOR` vuelve a ser el **administrador general**: aparece en el
> `@Roles` de TODOS los controladores de administración, incluida la flota.
>
> **`ADMINISTRADOR` se reactivó el 2026-09-10**, revirtiendo el retiro del 2026-09-01. Para ser
> asignable necesita su fila en `t_rol_auth` (mapeo de Auth central); sin ella, la pantalla de
> cuentas lo ofrece pero nadie lo recibe desde el portal. La prueba
> `src/common/auth/roles-administracion.spec.ts` ya **no** lo vigila; ahora vigila que
> `FUNCIONARIO` —retirado— no reaparezca en ningún `@Roles`. La segunda barrera es
> `src/common/roles/catalogo-roles.ts` (`NO_ASIGNABLES`), con su prueba `catalogo-roles.spec.ts`.
>
> **PER-09 no cambió**: los tres roles departamentales siguen viendo a su gente en P-07.

`FUNCIONARIO` se **retiró el 2026-09-10**. El personal de campo dejó de iniciar sesión: sus
órdenes se generan para él desde la Dirección (P-05) y se entregan por otro canal, así que P-06
«Mis órdenes» desapareció y el rol dejó de ser asignable (`NO_ASIGNABLES`). Como con
`ADMINISTRADOR`, **se conserva en el enumerado** en vez de retirarlo del tipo: borrar un valor de
`e_rol_departamental` obligaría a recrear el tipo y sus columnas (migración destructiva). Quien
entra por Auth sin un rol de Transporte asignado ya no recibía un fallback —nunca lo hubo en la
sesión—: `perfilVigente` lo rechaza con un mensaje claro si su cuenta no tiene ningún rol.

> **El Formulario 6 · Patrulla Reacción Nocturna, cada persona con su código (2026-09-17).** El
> `DMIP_INSPECCIONES` **registra** la patrulla con Inspector General y Técnico → `IGNECU` / `ITNECU`
> (un operativo por persona, `form_varios_por_persona`), enlazados por un `oper_grupo_registro`. La
> patrulla queda **pendiente de Instrucción**: solo el `DMIT_INSTRUCTOR`, que **APORTA** (no es
> dueño), agrega su persona de Instrucción con un único botón «Agregar personal». Ese aporte **no
> suma** al operativo del inspector: **crea su propio operativo de una persona** con código `INECU`,
> enlazado al **mismo** `grupoRegistro`, de modo que el frontend los reagrupa como una sola patrulla.
> Vive en `asignarPersonal` (rama de formularios de patrulla: `variosPorPersona` sin
> `cantidadPorPersona`) → `aportarComoOperativoPropio`, **no** en el acceso del rol. La restricción de
> área del que aporta la impone **`reglaCupoCompartido`** (solo áreas `esCompartida` = Instrucción); el
> **cupo (1) no acota**: como el aporte crea operativo y no suma al destino, nunca bloquea → aportes
> **ilimitados**. Las patrullas (5 y 6) numeran **por prefijo** (cada área desde 001): `IGNECU-001`,
> `ITNECU-001`, `INECU-001`; un 2.º General sería `IGNECU-002`. Son dos migraciones de solo datos del
> 2026-09-17 (revert del DMIT a APORTA; drop de `uq_operativo_cuad_form_sec` y su gemelo). El ejemplo
> de aporte con cupo sigue siendo la ECU / Form 4.

### De dónde sale la identidad

De **la cookie de sesión que emite el canje con Auth central**, y de ningún otro sitio.
`IdentidadGuard` la verifica y llena `request.user`; el resto de la cadena no cambió al llegar
Auth. Ver `docs/PLAN_INTEGRACION_AUTH.md`.

**Auth central dice QUIÉN es; este módulo decide QUÉ ROL tiene**, resolviendo el `username` contra
`t_usuario.usua_identificador_ad`. No es una preferencia: el canje del Auth desplegado no
transmite el rol elegido.

> **Retirado el 2026-08-18, etapa 5.** Hasta entonces existía un segundo camino:
> `MODO_IDENTIDAD_PROVISIONAL` con la cabecera `x-usuario-prueba` y el catálogo
> `usuarios-prueba.ts`. Los tres desaparecieron. Mientras existieron, **con el modo encendido
> cualquiera podía declararse `DIRECTOR` enviando un número** y ver la matriz consolidada entera.
> Era el riesgo B-01 de `17_KNOWN_ISSUES.md`.
>
> Las pruebas de integración firman su propia cookie con `test/identidad-de-prueba.ts`: ejercitan
> el mismo camino que el navegador, no uno paralelo.

### El token de Auth se conserva, y no es un detalle de implementación

**Desde el 2026-08-21**, `ContenidoSesion` lleva `tokenAuth`. Antes se descartaba en cuanto se
validaba el canje.

Se conserva porque **Auth central no tiene token de servicio ni clave de API**: la credencial de
la persona que pregunta es la única con la que se puede consultar `GET /users`, y de ahí sale el
directorio de personal de P-07 (`identidad/infrastructure/auth-usuarios.client.ts`).

**Es un cambio de postura de seguridad, no una comodidad.** Quien obtenga la cookie obtiene una
credencial de **Auth**, no solo de este módulo. Lo que lo contiene: la cookie es `HttpOnly`, la
sesión ya caducaba con la de Auth y la CSP del frontend impide sacarla desde el navegador. Está
registrado como riesgo aceptado en `17_KNOWN_ISSUES.md`, B-01.

Dos consecuencias al escribir código aquí:

- **No lo registre en la bitácora, no lo devuelva en ningún DTO y no lo reenvíe a nada que no sea
  Auth ni Inspección.** `perfilVigente` devuelve `tokenAuth: null` a propósito: relee de la base y ahí no está.

  > **Excepción decidida el 2026-10-07: Inspección.** Para ofrecer los trámites del inspector en el
  > registro, `operativos/infrastructure/inspeccion-tramites.client.ts` lo reenvía como Bearer a
  > `GET {INSPECCION_API_URL}/operativos?fecha=`. Inspección es de la misma familia SIGOC: valida
  > con el secreto compartido de Auth y `/auth/session/validate`, y no tiene token de servicio.
  > Servidor a servidor, sin bitácora, caché por SHA-256 del token y respuesta recortada al alcance
  > del rol (H-01). Cualquier OTRO destino sigue prohibido. Ver `17_KNOWN_ISSUES.md`, B-01.
- **Una sesión abierta antes de esa fecha no lo lleva.** El endpoint que lo necesita lo comprueba
  y responde con un mensaje que pide volver a entrar, no con un `500`.

### Cadena de autorización

```
IdentidadGuard → PermisosGuard → FormularioRolGuard → VentanaCargaGuard → ValidationPipe → Service
     401             403               403                423              400          409
```

`FormularioRolGuard` consulta `t_formulario`, **nunca confía en el cuerpo de la petición**.

### RBAC por permisos atómicos (2026-09-16)

> **El acceso a un endpoint es un PERMISO, no una lista de roles.** Antes cada endpoint
> declaraba `@Roles(RolDepartamental.X)` y `RolesGuard` comparaba contra el enum en memoria.
> Ahora declara **`@RequierePermiso('modulo:accion')`** (p. ej. `transporte:asignar`,
> `matriz:ver`, `personal:administrar`) y **`PermisosGuard`** lo valida contra la matriz
> `t_rol_permiso` de la base, cacheada en `PermisosService` e invalidada al editarla.

- **Tres tablas nuevas:** `t_rol` (catálogo: nombre/orden/asignable; reemplaza el mapa
  `catalogo-roles.ts`), `t_permiso` (36 permisos atómicos, `modulo:accion`) y
  `t_rol_permiso` (matriz rol↔permiso, editable en caliente). El **enum `RolDepartamental`
  sigue siendo la identidad física** del rol; migrar sus 15 columnas a FK era desproporcionado.
- **`RolesGuard` y `@Roles` quedaron retirados** de los controladores (la clase sigue en el
  repo, sin uso). El decorador es `common/auth/decorators/requiere-permiso.decorator.ts`; el
  guard, `common/auth/guards/permisos.guard.ts`; el servicio de lectura+caché,
  `common/auth/application/permisos.service.ts`; el repositorio, `.../infrastructure/permisos.repository.ts`.
  Los tres se proveen y exportan desde el `@Global()` `auth.module.ts`.
- **El «sombrero» de auditoría se conserva:** `PermisosGuard` estrecha `usuario.rol` al rol
  del perfil que otorga el permiso; para las escrituras de operativo, `FormularioRolGuard` lo
  fija después (dueño del formulario), como antes.
- **La sesión (`GET /auth/session`) devuelve `permisos: string[]`** —la unión de los de sus
  roles— re-derivados de la base en cada respuesta (NO viajan en el JWT). Los usa el frontend
  para gatear la UI.
- **Administración de la matriz (sin desplegar):** `GET /administracion/permisos`,
  `GET/PUT /administracion/roles/:rol/permisos` (`@RequierePermiso('permisos:administrar')`,
  `PermisosController`/`PermisosAdminService`). Al guardar se invalida la caché → rige en la
  siguiente petición. La pantalla es «Permisos por rol» (P-36).
- **Los 6 controladores sin permiso** (`app`, `formularios`, `sesion`, `ventanas`, `zonales`,
  `personal`) siguen **solo autenticados**: `PermisosGuard` sin `@RequierePermiso` deja pasar.
- **Red de paridad:** `t_rol_permiso` se sembró 1:1 con los `@Roles` de antes, y la integración
  (319 pruebas) lo verifica endpoint por endpoint. La semilla vive espejada en
  `common/roles/matriz-permisos.ts` (`SEMILLA_ROL_PERMISO`), que usan las pruebas.
- **Sigue en código, a propósito** (no es permiso de acceso, es regla de negocio): el enum,
  el «sombrero» de auditoría, `ROL_DEL_AREA` (organigrama), la máquina de estados del cuadro
  por ventanas y la composición multi-rol. Un rol nuevo se agrega con **una** migración de
  enum (`ADD VALUE`); desde ahí su nombre, asignación y accesos son datos.
- **Agregar un endpoint protegido:** decláralo con `@RequierePermiso('...')` y `@UseGuards(...,
  PermisosGuard)`, crea el permiso en `t_permiso` (migración) y otórgalo a los roles que toque
  en `t_rol_permiso`. Si es un permiso nuevo, súmalo también a `SEMILLA_ROL_PERMISO` y al
  espejo del frontend (`pruebas/permisos.ts`).

### Endurecimiento de arranque y despliegue (auditoría E2E, 2026-09-17)

Una auditoría E2E de 8 capas confirmó una postura sólida (RBAC en servidor, cookie `HttpOnly`,
sin XSS/SQLi, sin secretos en código/git/bundle, PII suprimida). Lo accionable en código+config
se cerró así; lo que sigue es el estado, no historia.

- **IDOR cerrado en las ausencias (H-01).** `DisponibilidadService.listarDe(funcionarioId, roles)`
  exige `exigirSuDepartamento` —la **misma vara** que `registrar`/`retirar`—: un administrador de
  otra dirección recibe **403** en `GET /administracion/personal/:id/disponibilidad` en vez de
  leer el `motivo` (posible dato de salud) de personal ajeno. El controlador le pasa
  `usuario.roles`. Lo fija `test/personal-disponibilidad.integracion-spec.ts` (ajeno→403,
  alcance→200) y el unit del servicio.
- **`helmet` en `main.ts`** (aprobado, fuera del «Prohibido» de §2): CSP mínima (`default-src
  'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`), `nosniff`,
  anti-clickjacking y `crossOriginResourcePolicy: 'cross-origin'` (el frontend descarga la
  matriz/órdenes desde otro origen). **HSTS solo en producción.**
- **`TRUST_PROXY` (2026-10-16).** Número de proxies de confianza delante del backend (`saltosProxy` en `app.config.ts`, `app.set('trust proxy', n)` en `main.ts`). Detrás del Gateway de `*.quito.gob.ec` y del nginx del frontend es **2**; sin ella, `req.ip` es la IP del último proxy y `ThrottlerGuard` contaría a todos los usuarios como uno. Vacía = no se toca (desarrollo); en preproducción es **1** (nginx → app). Solo un entero: `validar-entorno.ts` detiene el arranque con `true`, una IP o un negativo. Instalación detrás del Gateway: `INSTALACION-PRODUCCION.md` y `docker-compose.gateway.yml`.
- **Tres ambientes (2026-10-16): LOCAL-DESARROLLO, PREPRODUCCIÓN (el servidor actual, `http://<IP_PREPRODUCCION>:5180`, sin Gateway) y PRODUCCIÓN (servidor nuevo detrás del Gateway, `https://gestion-sigoc.quito.gob.ec`).** La tabla, el recorrido de una versión y el empaquetado están en `DESPLIEGUE.md`, «Los tres ambientes». Los paquetes los arma `scripts/empaquetar.sh <preproduccion|produccion> <portal>`: misma imagen de backend en los dos servidores, frontend compilado con el portal de cada uno. Plantillas: `.env.preproduccion.example` y `.env.produccion.example`; guías: `COMANDOS-PREPRODUCCION.md` e `INSTALACION-PRODUCCION.md`.
- **CORS sin reflejo abierto.** Se retiró el respaldo `origin: true` (devolvía el origen de quien
  preguntara con `credentials:true`). En producción `CORS_ORIGINS` es **obligatorio**; en
  desarrollo el respaldo es una lista local explícita, nunca «cualquiera».
- **Validación de entorno al arranque** (`src/config/validar-entorno.ts`, función propia, sin
  librerías). Se invoca al inicio del `bootstrap()`. **Detiene** el arranque si falta
  `DATABASE_URL` o si `SESSION_JWT_SECRET` está vacía o mide < 32; **advierte** (no detiene) por
  las variables de integración con Auth central (`AUTH_JWT_SECRET`, `AUTH_SUBSYSTEM_ID`), cuya
  etapa 1 sigue abierta. **No** corre en las pruebas (usan `Test.createTestingModule`, no `main.ts`).
- **Flag `produccion`** (`appConfig.produccion` = `NODE_ENV === 'production'`). Enciende HSTS y los
  chequeos de producción de `validarEntorno`: con `produccion`, `CORS_ORIGINS` y
  `AUTH_COOKIE_SECURE=true` pasan a ser **obligatorios**. Se deja apagado mientras se sirva por
  HTTP: activarlo sin TLS detendría el arranque (la cookie `Secure` exige HTTPS). Al pasar a
  HTTPS se ponen `NODE_ENV=production` **y** `AUTH_COOKIE_SECURE=true` juntas. Ver `DESPLIEGUE.md` §10.
- **Puerto de la base.** El `docker-compose.yml` de desarrollo publica la BD solo en
  `127.0.0.1:5434:5432` (no en todas las interfaces). El `docker-compose.prod.yml` **no** publica
  el puerto: la app usa la red interna (`transportedb:5432`).
- **Ops (no código):** rotar `DB_PASSWORD` y `SESSION_JWT_SECRET` antes de producción (rotar el de
  sesión invalida las sesiones vivas → ventana de mantenimiento).
- **Fuera de alcance (depende de Auth central):** RS256 en vez de HS256 con secreto compartido
  (H-10) y revocación server-side del logout (H-11). Se dejan como recomendación.

---

## 6. Reglas invariables

1. **Las reglas de descanso viven en DOS lugares, y solo en ellos.** Fuera de estos dos, una
   regla de descanso es un defecto. Ver skill `reglas-descanso`.

   | Dónde | Qué reglas |
   |---|---|
   | `talento-operativo` | Todas las del **personal**, y **RN-44** (patrulla consecutiva) y **RN-25** (tope de salidas pesadas) del **conductor**. Transporte consume las dos del conductor por `ElegibilidadService.evaluadorDeConduccion`, como veredictos por lote. |
   | La política de tramos de `transporte` (`transporte/application/politicas/asignacion-conductor.policy.ts`), **desde el 2026-10-14** | Cuatro del **conductor**: la ausencia, la jornada laboral (RN-26/33; antes el nombramiento), el solapamiento (VAL-21) y la jornada (VAL-22). |

   - **La jornada del conductor (VAL-22) se mide como el lapso del primer al último tramo** (D8),
     con `DAF_MAX_JORNADA_HORAS`.
   - **Esas cuatro reglas se movieron porque solo se miden bien por tramo y con traslados**: un
     «dejar y retirar» ocupa al conductor en sus dos tramos y no entre medio.
   - **El tope anterior de horas al volante ya no se aplica al conductor.** Era el VAL-22 clásico,
     con `JORNADA_MAXIMA_HORAS`; ahora rige `DAF_MAX_JORNADA_HORAS` sobre el lapso.
     `JORNADA_MAXIMA_HORAS` sigue rigiendo al **personal**.

   > **Desde el 2026-09-08 se evalúan sobre la ventana EFECTIVA de cada persona, no la del
   > operativo (RN-66).** `t_asignacion_personal` lleva un **turno propio**
   > (`aper_hora_inicio`/`aper_hora_fin`, en par): es la franja de esa persona. El descanso, el
   > solapamiento y la jornada se verifican con esa ventana, que viaja en `ContextoOperativo`.
   > La orden de servicio de cada persona muestra **su** ventana efectiva; `DatoAislado` no cambió.
   >
   > **Y el operativo YA NO tiene horario propio: lo TOMA de las personas.** Al registrar (y al
   > adicional), `CrearOperativoDto.horaInicio/horaFin` son **opcionales**; si no viajan, cada
   > persona debe traer su ventana y el operativo deriva la suya con `RangoHorario.envolvente()`
   > —el arco más corto que las cubre a todas, respetando el cruce de medianoche—. `es_nocturno`
   > es **«¿alguna persona lo es?»** (no la envolvente, que podría cubrir una madrugada en la que
   > nadie trabaja). Se conserva el **modo clásico** (el operativo trae su horario) por
   > compatibilidad y para las pruebas de integración: entonces las personas sin ventana propia lo
   > heredan y el turno propio debe quedar **contenido** en el del operativo (`RangoHorario.contiene()`),
   > que es lo que sigue usando `asignarPersonal` al agregar gente sobre un operativo ya creado.
   >
   > **Editar el turno de una persona ya asignada RE-DERIVA la ventana del operativo (2026-09-09).**
   > `PATCH /operativos/:id/personal/:funcionarioId` (`actualizarTurnoPersonal`) fija el nuevo par
   > de la persona y recalcula la ventana del operativo con `RangoHorario.envolvente()` de los
   > turnos de TODA su gente —no exige `contiene()`: la ventana sigue a las personas—, revalida el
   > descanso/cruce de esa persona (misma política que `asignarPersonal`, excluyendo su propia
   > asignación por `operativoId`) y recalcula las alertas. Es un flujo inmediato, hermano de
   > asignar y retirar; `OperativosRepository.actualizarVentana` toca solo las columnas de ventana.
   >
   > **VARIOS OPERATIVOS POR PERSONA (2026-09-10; horario sin segmentar 2026-09-14).** Dos flags
   > por formulario, **desacoplados desde 2026-09-14**: **`form_varios_por_persona`** —el *split*:
   > cada persona genera sus propios operativos de UNA sola persona, uno por unidad de su
   > cantidad— lo tienen el **8 y el 5** (en el 5, para que cada área salga con su prefijo
   > IGECU/ITECU sin mezclar); y **`form_cantidad_por_persona`** —OFRECER fijar la cantidad
   > (>1)— solo el **8**. Los N operativos de una persona llevan **todos SU MISMA hora general**:
   > el horario **ya NO se segmenta en tramos** (`RangoHorario.dividir` se eliminó). Los
   > identificadores salen consecutivos. En el 8, un registro con dos inspectores (General y
   > Técnico) produce un operativo por cada uno (y por cada unidad de su cantidad): el 8 **no**
   > tiene operativos multipersona. Una `cantidad > 1` en un formulario sin
   > `form_cantidad_por_persona` se rechaza. Lo arma `componerOperativosDelRegistro`; lo valida
   > `exigirCantidadPorPersona`. Tope de 50 por persona (DTO), sin tope total.
2. **Los umbrales son parámetros, nunca constantes.** Ocho valores viven en
   `t_parametro_politica` y se leen con `ParametroPoliticaService`.
3. **`ActualizarTransporteDto` tiene exactamente dos propiedades.** No le agregues ninguna:
   es la garantía de que la DAF no toque el resto del operativo.

   > **Se puso a prueba el 2026-08-31 y se respetó.** La implementación DAF trajo dos datos
   > nuevos que escribe la DAF —el **destino del vehículo** (RN-DAF-03) y la **desasignación**
   > (P-07)—, y la tentación era sumarlos aquí. Cada uno recibió **su propio endpoint con su
   > propio contrato**, que es lo que este mismo archivo prescribe. Además el destino no era
   > del operativo: es **del vehículo y del día**, porque un conductor encadena varios
   > operativos en un turno y el vehículo termina en un solo sitio.
4. **Conductor y vehículo nacen nulos** al registrar. Solo la DAF los completa.
5. **Toda escritura multitabla en `$transaction`**, con la auditoría dentro.
6. **Los eventos se emiten después de confirmar la transacción**, nunca dentro.
7. **Cada validación cita su regla** en el comentario: `RN-24`, `RN-43`, etc.
8. **Los mensajes de error se escriben para el funcionario**, no para el desarrollador.
9. **`AdicionalesController` es el único endpoint de escritura sin `VentanaCargaGuard`,** y así
   debe seguir. Desde el 2026-08-20 un operativo **adicional** se dispone por urgencia el mismo día
   en que se ejecuta, cuando la carga del departamento ya cerró.

   La excepción vive en la **firma de un controlador aparte** y no en un decorador que la guarda
   lea, deliberadamente: un mecanismo general de exención acabaría puesto en otro endpoint «porque
   hace falta», y la ventana dejaría de ser una garantía. Eximir a un segundo endpoint debe seguir
   costando crear otro controlador.

   Y **es solo horaria**. Identidad, rol, propiedad del formulario y estado del cuadro se
   comprueban igual; el adicional no encadena; y la traza anota si la ventana estaba abierta o
   cerrada, que es lo que hace la excepción *auditable* en lugar de meramente permitida.
   Ver RN-61 a RN-64 y `docs/FASE4-arquitectura-tecnica.md` §8.3.

---

## 7. Lo que NO se debe inventar

Doce puntos siguen sin definición del negocio. Están en `docs/IMPLEMENTATION_GUIDE.md` §0.1.
Los más frecuentes:

- Matriz de correspondencia zonal ↔ punto de encuentro
- Base de personal con teléfono y jornada laboral (antes, tipo de contrato)
- Catálogo de conductores y vehículos
- Momento de verificación del condicionante nocturno
- Contradicción del formulario 9: condicionante nocturno y a la vez vehículo no habilitado

**Si tu tarea necesita uno de ellos, detente y pregunta.** No completes con un valor razonable:
perderías el rastro de qué se acordó con el Product Owner y qué se supuso.

---

## 8. Documentación

| Necesito | Archivo |
|---|---|
| Guía de implementación, orden y listas de verificación | `docs/IMPLEMENTATION_GUIDE.md` |
| Reglas de negocio con su fuente | `docs/FASE2-documentacion-funcional.md` §8 |
| Las 32 validaciones | `docs/FASE2-documentacion-funcional.md` §19 |
| Catálogos de los nueve formularios | `docs/FASE2-documentacion-funcional.md` §16.3 |
| Agregados, objetos de valor, eventos | `docs/FASE3-analisis-dominio.md` |
| Contratos de API | `docs/FASE4-arquitectura-tecnica.md` §8 |
| **«Planificar el día» (DAF, 4 pasos): resumen, candidatos, simulación, vehículos que salen, acta y hojas de ruta** | **`docs/CONTRATO-planificar-dia.md`** |
| **Rediseño de «Personal y disponibilidad» (P-07): alta desde Auth con correo del servidor, 409 de cédula/solape/ausencia pasada, ausencias del maestro, operativos de una persona, situaciones nuevas; desde el 2026-11-06, `puedeEliminar` en el listado y `DELETE /:id/permanente` (409 `PERSONAL_CON_REGISTROS`)** | **`docs/CONTRATO-personal-rediseno.md`** |
| **Rediseño de «Catálogos del cuadro» (P-08): `puedeEliminar` en la lista, zonales de administración, copias en otros formularios, duplicados 409** | **`docs/CONTRATO-catalogos-rediseno.md`** |
| **Ajustes de «Catálogos del cuadro» (2026-10-13): tipos en MAYÚSCULAS, zonales en formato título, DMQ editable, orden de motivos, script de limpieza** | **`docs/CONTRATO-catalogos-ajustes.md`** |
| **Zonas de la ciudad (2026-11-05): `/administracion/zonas` (alta, edición, baja, reactivación y borrado sin uso), permiso `catalogos:administrar`, DMQ intocable, 409 `CATALOGO_EN_USO` / `CATALOGO_DUPLICADO`, índice `uq_zonal_nombre`** | **`docs/CONTRATO-zonas-ciudad.md`** |
| **Cada formulario con su configuración propia (2026-10-13): `t_zonal_formulario`, rutas `/administracion/catalogos/:codigo/…`, 404 con formulario ajeno, copias retiradas** | **`docs/CONTRATO-zonal-por-formulario.md`** |
| **Rediseño de «Formularios del cuadro» (P-09, 2026-10-13): sin áreas al crear/editar (solo en Catálogos), número/código/áreas → 400, duplicados 409 `FORMULARIO_DUPLICADO`, prefijo general único entre formularios, nombre en MAYÚSCULAS, `GET numero-libre`** | **`docs/CONTRATO-formularios-rediseno.md`** |
| **«Mis operativos» por rango (P-02, 2026-10-13): `desde`/`hasta` (y `fecha` por compatibilidad), máximo `MIS_OPERATIVOS_RANGO_MAX_DIAS`, `GET /operativos/rango`, `cuadroEstado` y `admiteEdicion` por fila, orden fecha desc + identificador** | **`docs/CONTRATO-mis-operativos-rango.md`** |
| **Ocupación por tramos (Transporte DAF, 2026-10-14): una sola fuente, el PATCH clásico delega, RN-44/RN-25 en la política de tramos, el adicional hereda por tramos, 409 `CAMBIO_CON_TRANSPORTE`, traza por asignación del optimizador** | **`docs/CONTRATO-ocupacion-por-tramos.md`** |
| **Horas libres (Transporte DAF, 2026-10-14): `GET /transporte/huecos/:fecha` y `/conductores/:id/huecos-libres`, bruto / útil mínimo / aprovechable, horas extra** | **`docs/CONTRATO-huecos-libres.md`** |
| **Conteo por formulario (2026-10-16): `GET /operativos/conteo?fecha=` → `[{ formularioId, total }]`, el «N hoy» del selector del registro; todos los permitidos (0 si no hay), misma visibilidad que el listado, fecha sin cuadro → 0** | **`docs/CONTRATO-conteo-formularios.md`** |
| **Compartir unidad (2026-10-19): la DAF comparte con `POST /transporte/tramos/compartir` y `GET /transporte/tramos/:operativoId/compartibles`, un intervalo para la política, liberación del anfitrión; `GET /operativos/coincidencias-transporte` (mismo día, punto, zonal y horario, solo el ámbito del rol, RN-48), `compartirConOperativoId` / `justificacionExclusivo` en alta y edición (404 ajeno, 409 `COMPARTIR_NO_COMPATIBLE` / `COMPARTIR_CON_EXCLUSIVO`, aviso `COMPARTIR_RETIRADO`), regla única `politicas/compartir-tramo.ts`, puerto `RegistroCompatibilidadCompartir`; desde el 2026-10-20 el «completo» comparte unidad (clase CONTENIDO, `contiene` / `contenidoEn`, `completo`); desde el 2026-10-21 los asientos se cuentan por momento (`personasConInvitado`, `asientosPorMomento`)** | **`docs/CONTRATO-compartir-unidad.md`** |
| **Ausencias de conductores (2026-10-16): `GET/POST/DELETE /administracion/conductores/:id/ausencias` y `GET /administracion/conductores/ausencias?desde=`, permiso `flota:ausencias`, mismas reglas que el personal (409 `AUSENCIA_SOLAPADA` / `AUSENCIA_PASADA`, traza sin motivo), `tramosAfectados` avisa sin retirar** | **`docs/CONTRATO-ausencias-conductor.md`** |
| **Notas del operativo en las tablas (2026-10-19): `notas` = bitácora (`NOTA`, con el nombre del autor) + la solicitud de compartir (`COMPARTIDA`, armada de `oper_compartir_con_id`, no de la bitácora), la más reciente primero; autores en UNA consulta por lote (`conAutores`); `oper_compartir_solicitado_por/_en` (migración `20261019150000`); `observaciones` no cambia. **Desde el mismo día también en la Jornada, la Matriz y su PDF** (regla única `common/notas/notas-operativo.ts`, autores con `common/notas/autores.ts`; en la Jornada, una COMPARTIDA hacia un formulario que el rol no ve no se nombra, RN-48; el PDF imprime una línea por nota con el rol y la hora). La orden de servicio no la lleva** | **`docs/CONTRATO-notas-operativo.md`** |
| **Traslados entre zonales (2026-10-20): la regla `minutosTraslado` y sus consumidores (NO_LLEGA con hueco igual = llega, `detalles`, ARRANQUE_LEJOS, optimizador, fin del día, huecos), `POST /administracion/traslados/verificar-impacto` (no escribe), `valorAnterior` en la traza, límites I6–I9** | **`docs/CONTRATO-traslados.md`** |
| Diccionario de datos, restricciones, índices | `docs/FASE4-diseno-base-datos.md` |

---

## 9. Reglas para Claude en este repositorio

1. Antes de escribir código, lee el apartado correspondiente de `docs/IMPLEMENTATION_GUIDE.md`.
2. Respeta la cabecera de comentario por archivo.
3. Cero variables, imports o funciones sin usar. Sin `console.log`. Sin `any`.
4. Español en nombres, comentarios y mensajes.
5. Commits cortos, en español, estilo convencional, una línea. **Nunca atribuyas a Claude ni a IA.**
6. Antes de dar por terminada una tarea: `npm run build` y `npm run lint` con código de salida 0.
7. No subir `.claude/`, `.env`, `dist/`, `node_modules/` ni archivos temporales.
8. **No escribir IP de servidores en nada versionado** (código, comentarios, pruebas, `.env.example`,
   compose, documentación): se usan marcadores (`<IP_SERVIDOR_AUTH>`, `<IP_PREPRODUCCION>`) o el nombre
   de host público. Las IP concretas van solo en los paquetes de despliegue, que no se versionan.
