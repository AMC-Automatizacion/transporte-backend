# REGISTRO DE PENDIENTES DE VALIDACIÓN
## Módulo Transportes / Cuadro de Colores Operativo — AMC

Documento de trabajo para la sesión con el Product Owner. Cada punto indica qué falta, qué
etapa bloquea y qué se implementó provisionalmente mientras tanto.

**Regla que rige todo el proyecto:** ninguno de estos puntos se completa por inferencia. El
valor de cinco fases de análisis está precisamente en distinguir lo acordado de lo supuesto.

---

## 1. BLOQUEANTES · impiden completar una etapa

### PV-01 · Matriz de correspondencia zonal ↔ punto de encuentro

| | |
|---|---|
| **Qué falta** | Qué puntos de encuentro pertenecen a cada zonal, dentro de cada formulario |
| **Por qué no se puede inferir** | La Hoja2 del Excel lista zonales y puntos en columnas paralelas, sin relación entre ellas |
| **Bloquea** | E1 · carga inicial de `t_formulario_punto`. El filtrado en cascada no funciona sin esto |
| **Provisional** | La estructura existe; el `seed` deja los puntos sin vincular con `TODO` |
| **Compromiso** | El PO se comprometió a entregarla el 31-JUL-2026 |
| **Regla afectada** | RN-17 |

- [ ] Recibido · Fecha: ________ · Responsable: ________

---

### PV-02 · Base de personal certificada

| | |
|---|---|
| **Qué falta** | Nombre, cédula, teléfono, área y **tipo de contrato** de cada funcionario |
| **Por qué es crítico** | El tipo de contrato determina si la persona puede salir de noche o en fin de semana. Sin él, la regla RN-26 no se puede evaluar |
| **Bloquea** | E4 · políticas de descanso operativas con datos reales |
| **Provisional** | `seed` con registros de ejemplo marcados como tales |
| **Compromiso** | El PO se comprometió al 31-JUL-2026 |
| **Reglas afectadas** | RN-26, RN-27, RN-33, RN-34 |

- [ ] Recibido · Fecha: ________ · Responsable: ________

---

### PV-03 · Catálogo de conductores y vehículos

| | |
|---|---|
| **Qué falta** | Conductores con licencia profesional, vehículos de la flota y capacidad hábil por día |
| **Por qué no se puede inferir** | Nadie en las reuniones supo cuántos conductores hábiles existen |
| **Bloquea** | E7 · asignación logística con datos reales |
| **Provisional** | El control de flota **avisa pero no bloquea** |
| **A quién pedirlo** | DAF · Dirección Administrativa Financiera |
| **Regla afectada** | RN-46 |

- [ ] Recibido · Fecha: ________ · Responsable: ________

---

## 2. ALTOS · afectan reglas de negocio

### PV-04 · Contradicción del formulario 9 · AMC-CBQ

El libro Excel declara **simultáneamente** dos cosas incompatibles sobre el mismo formulario:

- Condicionante nocturno: si el horario comprende de 20H00 a 05H00, **debe** asignarse conductor
- Columnas de conductor y placa: **«No se habilite»**

| | |
|---|---|
| **Provisional** | Se implementó con `politicaVehiculo = NO_APLICA` y `condicionanteNocturno = false`, con comentario citando la contradicción |
| **Qué se necesita** | Que la DNP confirme cuál de las dos indicaciones prevalece |
| **Reglas afectadas** | RN-42, RN-43 |

- [ ] Resuelto · Decisión: ________________________________

---

### PV-05 · Momento de verificación del condicionante nocturno

El Excel dice que sin conductor **no se guarda la planificación**. Pero el conductor lo asigna
la DAF **después** del registro, en su propia ventana. Las dos cosas no pueden ser ciertas a la vez.

| | |
|---|---|
| **Provisional** | La validación se ejecuta **al cerrar el cuadro**, no al registrar |
| **Alternativa** | Que el departamento pueda asignar conductor en esos casos concretos |
| **Impacto en el modelo** | Si se traslada al registro, cambia la delimitación del agregado Operativo |
| **Regla afectada** | RN-43 · invariante INV-11 |

- [ ] Resuelto · Decisión: ________________________________

---

### PV-06 · Valores iniciales de los ocho parámetros de política

Ya están **parametrizados** por decisión del PO, pero sus valores iniciales los fija la Dirección.

| Parámetro | Valor provisional | Rango admisible | Regla |
|---|---|---|---|
| `JORNADA_MAXIMA_HORAS` | `12` | 8 a 16 | RN-36 |
| `TOPE_SALIDAS_PESADAS` | `3` | 1 a 6 | RN-25 |
| `PERIODO_COMPUTO_SALIDAS` | `MENSUAL` | Semanal, Quincenal, Mensual | RN-37 |
| `HORA_CIERRE_DEPARTAMENTAL` | `15:00` | — | RN-59 |
| `HORA_LIMITE_CUADRO` | `16:30` | — | RN-57 |
| `FRANJA_NOCTURNA_INICIO` | `20:00` | — | RN-43 |
| `FRANJA_NOCTURNA_FIN` | `05:00` | — | RN-43 |
| `DIAS_DESCANSO_PATRULLA` | `1` | 1 a 3 | RN-24 |

> **Nota sobre la hora de cierre.** Las fuentes indican 14H00 en una sesión y 15H00 en otra,
> ambas del mismo interlocutor. Al ser parámetro, deja de ser bloqueante: se ajusta el día que
> la Dirección lo decida, sin desplegar código.

- [ ] Confirmados · Fecha: ________ · Autoriza: ________

---

### PV-07 · Canal de entrega de la orden de servicio

| | |
|---|---|
| **Opciones** | Descarga por la Dirección · Consulta del propio funcionario en el sistema · Envío por correo institucional |
| **Provisional** | Se implementa la emisión y la consulta propia. **No** se implementa envío por correo |
| **Depende de esto** | Si la pantalla P-06 «Mis órdenes» es necesaria, y el consumidor del evento `OrdenServicioEmitida` |

- [ ] Resuelto · Decisión: ________________________________

---

### PV-08 · Formato unificado de la orden de servicio impresa

El PO advirtió que cada dirección maneja hoy su propio formato.

| | |
|---|---|
| **Provisional** | Se usa el diseño del prototipo aprobado: cuatro datos, una hoja por funcionario |
| **Qué se necesita** | Que la DNP emita el formato institucional único |

- [ ] Resuelto · Formato recibido: ________

---

## 3. MEDIOS · afectan comportamiento, no reglas

| ID | Pendiente | Provisional | Decisión |
|---|---|---|---|
| PV-09 | Cupo exacto del rol DMIT en el formulario 6 | Una persona, según la transcripción | ______ |
| PV-10 | Baja física o lógica de operativos | **Lógica**, con columna `oper_activo` | ______ |
| PV-11 | Procedimiento de reapertura del cuadro cerrado | Endpoint con rol Director, sin flujo de autorización adicional | ______ |
| PV-12 | Flujo completo de la solicitud de apoyo interdirección | Se registra y notifica; sin aceptación ni rechazo | ______ |
| PV-13 | Ubicación del rol Director: subdivisión de la DMIP o la DNP | Se modela como rol único | ______ |
| PV-14 | DMQ como zonal o como ámbito distinto | Zonal con `zona_es_dmq = true` | ______ |
| PV-15 | Número de códigos por formulario frente a prefijos enumerados | Se toman los prefijos enumerados | ______ |
| PV-16 | Antelación mínima entre registro e inicio del operativo | Sin validación | ______ |
| PV-17 | Campo observaciones en la cabecera oficial | Se incorpora por su uso efectivo | ______ |
| PV-18 | Política de retención de auditoría e histórico | Sin purga | ______ |
| PV-19 | Política de respaldo y restauración | No definida | ______ |
| PV-20 | Indicadores del reporte de estadísticas por unidad | No implementado | ______ |

---

## 4. DE DISEÑO · afectan la interfaz

| ID | Pendiente | Provisional | Decisión |
|---|---|---|---|
| PV-21 | Color primario de acción: el manual señala `#3744d0`, el tema usa `#1b77bb` | Se usa el tema tal como está | ______ |
| PV-22 | Tono del Amarillo de Alerta: el Excel indica amarillo puro, el tema define `warning` como naranja | Se usa `bg-warning/25` | ______ |
| PV-23 | Verificación de contraste sobre los nueve banners de color | Sin medir | ______ |
| PV-24 | Incorporación de `@tanstack/react-query` para caché de catálogos | No instalado | ______ |

---

## 5. RIESGOS ABIERTOS

| ID | Riesgo | Estado |
|---|---|---|
| R-01 | El matrizador que consolidaba el cuadro cesó funciones sin traspaso | **Materializado.** Conviene sesión con quien lo sustituya |
| R-02 | Resistencia a la adopción: *«para ellos es más fácil mandar un WhatsApp»* | Abierto. Mitigación: formulario condensado y estadísticas por unidad |
| R-03 | Un solo desarrollador para todo el ecosistema | Abierto |
| R-05 | Entidades externas sin obligación de usar la plantilla | Abierto. Requiere memorando institucional |
| R-07 | Riesgo legal preexistente: vehículos sin orden de movilización, personal sin licencia profesional | El sistema deja evidencia; no resuelve lo jurídico |

---

## 6. RESUMEN PARA LA SESIÓN

| Prioridad | Cantidad | Efecto si no se resuelve |
|---|---|---|
| Bloqueantes | 3 | No se puede poblar la base ni operar con datos reales |
| Altos | 5 | Reglas de negocio incompletas o provisionales |
| Medios | 12 | Comportamientos supuestos, documentados como tales |
| De diseño | 4 | Interfaz funcional pero no alineada al manual de marca |

**Los tres bloqueantes son responsabilidad de personas concretas:** la matriz zonal ↔ punto y la
base de personal las entrega el Product Owner; el catálogo de conductores, la DAF.

---

*Actualiza este documento tras cada sesión de validación y versiónalo junto al código.*
