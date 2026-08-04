---
name: prisma-amc
description: Convenciones de Prisma y PostgreSQL del Módulo Transportes / Cuadro de Colores de la AMC. Úsala al crear o modificar schema.prisma, migraciones, seed o repositorios. Cubre nomenclatura snake_case con prefijo por tabla, las restricciones CHECK e índices parciales que Prisma no expresa, la generación del secuencial diario, transacciones y prevención de consultas por fila.
---

# Prisma — Cuadro de Colores AMC

## 1. Nomenclatura

La base conserva la gramática institucional para que el administrador de base de datos la lea
con la misma convención que el resto del ecosistema.

| Elemento | Convención | Ejemplo |
|---|---|---|
| Tabla | `t_` + singular | `t_operativo` |
| Columna | prefijo de tabla + nombre | `oper_hora_inicio` |
| Clave primaria | prefijo + `_id` | `oper_id` |
| Clave foránea | prefijo de la tabla referida | `cuad_id` |
| Enumerado | `e_` + nombre | `e_estado_transporte` |
| Índice | `idx_` + tabla + columnas | `idx_operativo_cuad_form` |
| Único | `uq_` + tabla + columnas | `uq_operativo_cuad_ident` |
| Verificación | `ck_` + tabla + regla | `ck_operativo_transporte` |

En el esquema: modelo en `PascalCase`, campos en `camelCase`, siempre `@map` y `@@map`.

## 2. Lo que Prisma NO expresa

Prisma no soporta restricciones `CHECK` ni índices parciales. Van en migraciones manuales:

- `0002_agrega_restricciones_verificacion` — 22 restricciones, `docs/FASE4-diseno-base-datos.md` §7.1
- `0003_agrega_indices_parciales` — 6 índices parciales y el único parcial de órdenes vigentes

**Advertencia.** Tras cada `prisma migrate dev` que regenere una tabla, verifica que siguen
presentes. Prisma no los detecta y puede perderlos.

```bash
psql -c "\d+ t_operativo"
```

## 3. La restricción más importante

`ck_operativo_transporte` hace imposible almacenar un operativo `ASIGNADO` sin conductor.
Traduce a garantía del motor un hallazgo del análisis de dominio. **Nunca la elimines** para
simplificar una migración.

## 4. Secuencial diario

```
1. Abrir transacción
2. Contar operativos del cuadro y formulario
3. Insertar con secuencial = conteo + 1
4. Si uq_operativo_cuad_form_sec falla, reintentar hasta 3 veces
5. Confirmar
```

La restricción única es la garantía real; el reintento resuelve la colisión concurrente entre
los tres departamentos que escriben en paralelo.

## 5. Consultas

- **Carga anticipada con `include`** en la matriz consolidada: nueve formularios con hasta
  cincuenta operativos, cada uno con personal, zonales e instituciones. Sin `include` produce
  cientos de consultas por pantalla.
- Prohibido `$queryRawUnsafe`. Si hace falta SQL crudo, `$queryRaw` parametrizado.
- Solo la capa `infrastructure` usa `PrismaService`.

## 6. Migraciones

| Entorno | Comando |
|---|---|
| Desarrollo | `npx prisma migrate dev --name <nombre_en_espanol>` |
| Producción | `npx prisma migrate deploy` |
| Semilla | `npx prisma db seed` |

Nombres en español y minúsculas: `esquema_inicial`, `agrega_parametro_politica`.

**Las migraciones no se aplican al arrancar el contenedor.** Un arranque que modifica el esquema
puede dejar la base a medias.

## 7. Semilla idempotente

`seed.ts` se ejecuta varias veces sin duplicar: `upsert` con la clave natural.

Los datos maestros pendientes —matriz zonal ↔ punto, personal, conductores— se dejan con
**`TODO` explícito, nunca inventados**.

## 8. Docker

`npx prisma generate` va **dentro** de la etapa de construcción de la imagen. El cliente incluye
binarios específicos de plataforma: copiarlo desde la máquina de desarrollo es la causa más
frecuente de fallo al contenerizar con Prisma.
