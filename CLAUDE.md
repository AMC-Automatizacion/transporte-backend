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
npm run prisma:verificar        # 32 tablas, 13 enums, 28 CHECK, 11 índices parciales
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
| `operativos` | `configuracion` | `FormulariosService.obtenerDefinicion()` |
| `transporte` | `operativos` | `OperativosService.asignarTransporte()` |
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
> el que se hace esta petición**, que la cadena de guardas estrecha —`RolesGuard` al que el
> endpoint admite, `FormularioRolGuard` al dueño del formulario—. Es lo que se graba en
> `oper_creado_por_rol` y `audi_rol`. Para preguntar «¿tiene este rol?» se usa
> `usuario.roles`.

Seis departamentales, que escriben en el cuadro, y uno que no.

| Rol | Escritura |
|---|---|
| `DMIP_OPERATIVOS` | Formularios 1, 2, 3, 4 |
| `DMIP_INSPECCIONES` | Formularios 5, 6, 8 |
| `DMIT_INSTRUCTOR` | Formularios 7, 9 y cupo de una persona en el 6 |
| `DAF` | **Solo `conductorId` y `vehiculoId`**, en los nueve formularios |
| `DIRECTOR` | Solo lectura. Único que ve la matriz, exporta el PDF y emite órdenes |
| `ADMINISTRADOR_DMIP` | Catálogos, personal, ventanas, parámetros, cuentas y flota |
| `ADMINISTRADOR_DMIT` | **Ninguna todavía** |
| `ADMINISTRADOR_DAF` | **Ninguna todavía** |
| `ADMINISTRADOR` | **Ninguna. Retirado el 2026-09-01**, y conservado vacío |
| `FUNCIONARIO` | **Ninguna.** Solo `GET /ordenes-servicio/mias`, que no lleva `@Roles` porque ahí el filtro es la identidad, no el rol |

> **La administración se repartió en tres el 2026-09-01.** `ADMINISTRADOR_DMIP` heredó todo lo
> que abría el antiguo `ADMINISTRADOR`; los otros dos se crearon sin accesos, para no repetir la
> migración del enumerado el día que se les dé trabajo.
>
> **`ADMINISTRADOR` no se puede escribir en un `@Roles` nuevo.** Sigue en el enumerado porque
> PostgreSQL no admite retirar un valor sin recrear el tipo y las doce columnas que lo usan, pero
> ya no lo tiene nadie: devolvérselo a un endpoint no rompería nada visible —el endpoint seguiría
> funcionando para el DMIP— y dejaría una línea muerta que se convierte en agujero el día que
> alguien vuelva a asignar el rol. Lo impiden dos pruebas, una por repositorio:
> `src/common/auth/roles-administracion.spec.ts` y `src/config/rolesDeAdministracion.spec.ts`.
>
> **PER-09 no cambió**: los tres roles departamentales siguen viendo a su gente en P-07.

`FUNCIONARIO` se agregó el 2026-08-17 y **exigió migración**, porque `RolDepartamental` es un
enumerado de PostgreSQL. Sin él, P-06 «Mis órdenes» no funcionaba para nadie: el frontend ofrecía
el perfil desde M-21 y el servidor lo rechazaba con 401. No tiene ventana de carga, y darle una
sugeriría que hay algo que puede cargar.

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
  Auth.** `perfilVigente` devuelve `tokenAuth: null` a propósito: relee de la base y ahí no está.
- **Una sesión abierta antes de esa fecha no lo lleva.** El endpoint que lo necesita lo comprueba
  y responde con un mensaje que pide volver a entrar, no con un `500`.

### Cadena de autorización

```
IdentidadGuard → RolesGuard → FormularioRolGuard → VentanaCargaGuard → ValidationPipe → Service
     401             403              403                423              400          409
```

`FormularioRolGuard` consulta `t_formulario`, **nunca confía en el cuerpo de la petición**.

---

## 6. Reglas invariables

1. **Las reglas de descanso viven solo en `talento-operativo`.** Si aparecen en otro submódulo,
   es un defecto. Ver skill `reglas-descanso`.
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
- Base de personal con teléfono y tipo de contrato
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
