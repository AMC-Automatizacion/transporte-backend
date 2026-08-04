---
name: reglas-descanso
description: Reglas de descanso y rotación del personal operativo de la AMC. Úsala al implementar o modificar DescansoPersonalPolicy, DescansoConductorPolicy, ElegibilidadService, RangoHorario o cualquier validación de asignación de personal a operativos. Estas reglas protegen a personas de jornadas excesivas.
---

# Reglas de descanso y rotación

## Por qué existen

Las transcripciones con el Product Owner describen funcionarios trabajando dieciséis horas en un
día, saliendo en patrulla dos jornadas seguidas, y conductores con accidentes por jornadas
encadenadas. **Estas reglas son la razón por la que existe el proyecto.** Un defecto aquí no
produce un error de sistema: produce una persona agotada al volante.

## Dónde viven

**Únicamente en `talento-operativo`.** Si encuentras lógica de descanso en `operativos`,
`transporte` u otro submódulo, es un defecto que debe reportarse.

`operativos` no consulta disponibilidad ni historial: llama a `ElegibilidadService.verificar()`
y recibe `{ elegible, codigo, motivo }`. Nunca los datos del funcionario. Si recibiera el tipo
de contrato y el historial, terminaría implementando las reglas por su cuenta y se duplicarían
en cada punto de validación.

## Las seis reglas, en orden de evaluación

| # | Regla | Código de error | Fuente |
|---|---|---|---|
| 1 | Disponibilidad: vacaciones, reposo médico, calamidad o permiso | `PERSONA_NO_DISPONIBLE` | RN-30 |
| 2 | Tipo de contrato: nombramiento sin noches ni fines de semana | `CONTRATO_NO_ADMITE_TURNO` | RN-26, RN-33 |
| 3 | Patrulla consecutiva: quien salió ayer no puede hoy | `PATRULLA_CONSECUTIVA` | RN-24 |
| 4 | Tope de salidas pesadas: nocturnas o fin de semana | `TOPE_SALIDAS_PESADAS` | RN-25 |
| 5 | Solapamiento horario con cruce de medianoche | `SOLAPAMIENTO_HORARIO` | RN-28 |
| 6 | Jornada máxima diaria acumulada | `JORNADA_MAXIMA_SUPERADA` | RN-36 |

Se evalúan en ese orden y se devuelve el **primer** motivo encontrado.

## Parámetros configurables

Cuatro reglas dependen de parámetros de `t_parametro_politica`. **Nunca escribas el número.**

```ts
const tope     = await this.parametros.obtenerEntero("TOPE_SALIDAS_PESADAS");
const periodo  = await this.parametros.obtenerTexto("PERIODO_COMPUTO_SALIDAS");
const jornada  = await this.parametros.obtenerDecimal("JORNADA_MAXIMA_HORAS");
const descanso = await this.parametros.obtenerEntero("DIAS_DESCANSO_PATRULLA");
```

## `RangoHorario` es el punto de mayor riesgo

Encapsula validez, granularidad de treinta minutos, condición nocturna, duración y solapamiento,
**todo contemplando el cruce de medianoche**. Un operativo de `22:00` a `02:00` tiene hora de fin
menor que la de inicio: comparar sin contemplarlo da resultados silenciosamente incorrectos.

**Pruebas unitarias obligatorias antes de usarlo.** Casos mínimos:

1. Rango normal sin cruce
2. Cruce de medianoche
3. Solapamiento parcial
4. Solapamiento con cruce de medianoche
5. Contención completa de un rango en otro
6. Adyacencia sin solape: `08:00–12:00` y `12:00–16:00` no se solapan
7. Franja nocturna tocada parcialmente
8. Franja nocturna contenida por completo

## Composición de las patrullas

- Patrulla diurna y nocturna: un inspector general y un inspector técnico (RN-31).
- La nocturna suma **una** persona del área de Instrucción (RN-32), que asigna el rol
  `DMIT_INSTRUCTOR` dentro de su cupo. Nada más.

## Mensajes

Nombran a la persona y explican el motivo en términos operativos:

> «BENAVIDES FERNANDO salió en patrulla ayer. No puede tener patrulla dos días seguidos, ni diurna ni nocturna.»

No: «Error de validación en el campo personal.»

## Lo que NO se muestra

El acumulado de salidas **no aparece en la interfaz**. El Product Owner fue explícito: *«no
evidenciarlo, más bien que el sistema no les permita hacer este tipo de asignaciones»*.
El dato alimenta la validación, no la vista.

## Conductores

Las mismas seis reglas aplican en `DescansoConductorPolicy`. El mensaje recuerda el motivo:
los accidentes vinieron de jornadas encadenadas.
