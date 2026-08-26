---
name: stack-backend-amc
description: Stack y arquitectura del backend del Módulo Transportes / Cuadro de Colores de la AMC — NestJS 11, Prisma, PostgreSQL. Úsala SIEMPRE al escribir o modificar código en este repositorio. Cubre las cuatro capas por submódulo, la comunicación por servicios publicados, la parametrización de umbrales, el formato de errores y la trazabilidad a reglas de negocio.
---

# Stack backend — Cuadro de Colores AMC

## 1. Stack permitido

NestJS 11 · TypeScript estricto · **Prisma ORM** · PostgreSQL 18 · `class-validator`.

**Prohibido:** `typeorm`, `@nestjs/typeorm`, `dataSource.query`, funciones `fu_*`,
`$queryRawUnsafe`, dependencias nuevas sin autorización previa.

Si una tarea parece necesitar una librería nueva, **avisa primero**.

## 2. Cuatro capas por submódulo

```
<submodulo>/
├── presentation/     Controllers + DTO
├── application/      Services y policies
├── domain/           Objetos de valor
└── infrastructure/   Repositories · único punto que toca PrismaService
```

- Un controlador no contiene reglas de negocio ni toca Prisma.
- Un servicio no conoce HTTP ni Prisma directamente.
- Un objeto de valor no depende de nada externo: recibe lo que necesita.
- Un repositorio no decide nada de negocio.

## 3. Comunicación entre submódulos

Solo por servicios publicados. **Prohibido importar el repositorio de otro submódulo.**

El caso más importante: `operativos` no lee disponibilidad ni historial. Llama a
`ElegibilidadService.verificar()` y recibe `{ elegible, codigo, motivo }`. Nunca los datos
del funcionario. Así las reglas de descanso quedan en un solo lugar.

## 4. Parámetros, nunca constantes

Siete valores son política institucional configurable, en `t_parametro_politica`:

`JORNADA_MAXIMA_HORAS`, `TOPE_SALIDAS_PESADAS`, `PERIODO_COMPUTO_SALIDAS`,
`HORA_LIMITE_CUADRO`, `FRANJA_NOCTURNA_INICIO`, `FRANJA_NOCTURNA_FIN`,
`DIAS_DESCANSO_PATRULLA`.

> **`HORA_CIERRE_DEPARTAMENTAL` se retiró el 2026-08-25, y la lección es la de esta
> misma sección.** No basta con que un valor no sea una constante: tiene que estar en
> **un solo sitio**. La hora de cierre estaba a la vez en el parámetro y en
> `t_ventana_carga`, y solo la tabla gobernaba —`VentanaCargaGuard` no lee otra cosa—.
> El parámetro alimentaba una advertencia que pedía mantenerlos iguales; en cuanto
> alguien la ignoraba, la pantalla decía una hora y el sistema cerraba a otra.
>
> **La hora de cada rol vive en su ventana**, que además es lo que pide RF-059. Antes de
> añadir un parámetro, compruebe que nadie más guarda ya ese dato.

```ts
// MAL
if (horas > 12) { ... }

// BIEN
const limite = await this.parametros.obtenerDecimal("JORNADA_MAXIMA_HORAS");
if (horas > limite) { ... }
```

## 5. Trazabilidad a reglas

```ts
/**
 * RN-43 · En los formularios con condicionante nocturno, si el horario comprende
 * de 20H00 a 05H00 debe asignarse conductor obligatoriamente.
 * Fuente: docs/FASE2-documentacion-funcional.md §8.5
 */
```

## 6. Errores con mensaje humano

El campo `mensaje` se muestra tal cual al funcionario.

```ts
// MAL
throw new BadRequestException("Validation error");

// BIEN
throw new ReglaNegocioError(
  "PATRULLA_CONSECUTIVA",
  `${nombre} salió en patrulla ayer. No puede tener patrulla dos días seguidos, ni diurna ni nocturna.`,
  { funcionarioId, fechaUltimaPatrulla },
);
```

Formato de respuesta: `statusCode`, `codigo`, `mensaje`, `detalles`, `correlacionId`,
`timestamp`, `ruta`. Los quince códigos están en `docs/IMPLEMENTATION_GUIDE.md` §11.3.

## 7. Autorización en cuatro guardas

```
IdentidadGuard → RolesGuard → FormularioRolGuard → VentanaCargaGuard
```

`FormularioRolGuard` consulta `t_formulario`, nunca el cuerpo de la petición.
La restricción de la DAF se aplica en tres niveles: ruta, contrato del DTO y servicio.

## 8. Transacciones, auditoría y eventos

- Toda escritura multitabla en `prisma.$transaction`.
- La auditoría se escribe **dentro** de la misma transacción: una evidencia que puede perderse
  no sirve como evidencia.
- Los eventos de dominio se emiten **después** de confirmarla. Un fallo en un escuchador no
  debe revertir un registro válido.
- Bloqueo optimista con `where: { id, version }`; conteo cero → `CONFLICTO_CONCURRENCIA`.

## 9. Antes de dar por hecho

```bash
npm run build
npm run lint
grep -rn ": any" src/
grep -rn "console.log" src/
grep -rn "typeorm" src/
```
