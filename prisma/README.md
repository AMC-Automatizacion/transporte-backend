# prisma · Módulo Transportes / Cuadro de Colores

Esquema, migraciones y datos iniciales de la base `transportedb`.

## Versión de Prisma

**Fijada en 6.x** (`^6.19.3`), deliberadamente y no por descuido.

Prisma 7 introdujo dos cambios incompatibles con el diseño aprobado:

1. **Eliminó `url = env("DATABASE_URL")` del bloque `datasource`.** La conexión pasa a un
   `prisma.config.ts` y a un adaptador entregado al constructor de `PrismaClient`.
2. **Los adaptadores de driver son obligatorios**, lo que exige incorporar `@prisma/adapter-pg`,
   una dependencia nueva. La convención `codigo-limpio-amc` y la guía §0.3 obligan a avisar antes
   de instalar cualquier dependencia fuera del stack.

El esquema de `docs/FASE4-diseno-base-datos.md` §10 —27 modelos ya aprobados— está escrito en la
sintaxis de la 6.x y **no valida con la 7**. Subir de versión mayor es una decisión que debe
tomarse de forma explícita, no como efecto colateral de una instalación.

## Comandos

| Entorno | Comando |
|---|---|
| Desarrollo | `npm run prisma:migrate` — genera y aplica la migración |
| Producción | `npm run prisma:deploy` — aplica lo pendiente, sin generar |
| Cliente | `npm run prisma:generate` |
| Estado | `npm run prisma:status` |

Las migraciones **no se aplican al arrancar el contenedor**. Son un paso explícito del despliegue:
un arranque que modifica el esquema puede dejar la base a medias.

## Elementos que Prisma no expresa

Prisma no soporta restricciones `CHECK` ni índices parciales. Van en **migraciones manuales
complementarias**, que se incorporan en el módulo M-02:

| Migración | Contenido |
|---|---|
| `esquema_inicial` | Generada por Prisma: 27 tablas, 11 enumerados, 20 restricciones de unicidad |
| `agrega_restricciones_verificacion` | Las 22 restricciones `CHECK` de FASE4-base-datos §7.1 |
| `agrega_indices_parciales` | Los 6 índices parciales y el único parcial de órdenes vigentes |

> **Advertencia operativa.** Tras cada `prisma migrate dev` que regenere una tabla, **hay que
> verificar que esos objetos siguen presentes**: Prisma no los detecta y puede perderlos.
>
> ```bash
> docker exec transportedb psql -U postgres -d transportedb -c "\d+ t_operativo"
> ```
>
> La restricción `ck_operativo_transporte` **nunca se elimina** para simplificar una migración:
> es la que hace imposible almacenar un operativo `ASIGNADO` sin conductor.

## Registro de las verificaciones

| Fecha | Migración aplicada | `CHECK` presentes | Índices parciales | Verificó |
|---|---|---|---|---|
| — | *(pendiente de M-02)* | — | — | — |

## Datos iniciales

El `seed.ts` llega con el módulo M-03. Debe ser **idempotente**: ejecutarse varias veces sin
duplicar, mediante `upsert` con la clave natural.

Los datos maestros pendientes —matriz zonal ↔ punto de encuentro, personal y conductores— se
dejan con **`TODO` explícito, nunca inventados**. Ver `docs/PENDIENTES-VALIDACION.md`.

## Coexistencia con el ecosistema

El resto de módulos de la institución aplica cambios de base con un ejecutor de scripts y usa
funciones almacenadas `fu_*`. Prisma trae su propio mecanismo. Ambos conviven sin conflicto porque
operan sobre bases distintas: **en `transportedb` nunca existirán funciones `fu_*`**.
