# transporte-backend

Repositorio automatizacion de Cuadro de Colores Operativos.

Backend del **Módulo Transportes / Cuadro de Colores Operativo** de la Agencia Metropolitana de
Control. NestJS 11 · Prisma · PostgreSQL 18 · Docker.

## Ejecutar

```bash
npm install
npm run start:dev      # http://localhost:3003/api/v1
npm run build          # debe salir con código 0
npm run lint           # debe salir con código 0
```

Prisma se incorpora en la etapa E0.d:

```bash
npx prisma generate
npx prisma migrate dev
npx prisma db seed
```

Las migraciones **no** se aplican al arrancar el contenedor: son un paso explícito del
despliegue con `npx prisma migrate deploy`.

## Variables de entorno

| Variable | Ejemplo | Nota |
|---|---|---|
| `PORT` | `3003` | |
| `DATABASE_URL` | `postgresql://postgres:***@transportedb:5432/transportedb?schema=public` | |
| `CORS_ORIGINS` | `http://localhost:5176` | Lista blanca |
| `TZ` | `America/Guayaquil` | **Crítico**: las ventanas de carga dependen de ella |
| `MODO_IDENTIDAD_PROVISIONAL` | `false` | **Debe ser falso en producción** |

## Documentación

La fuente de verdad está en `docs/`:

| Necesito | Archivo |
|---|---|
| Guía de implementación, orden y listas de verificación | `docs/IMPLEMENTATION_GUIDE.md` |
| Reglas de negocio y validaciones | `docs/FASE2-documentacion-funcional.md` |
| Agregados, objetos de valor y eventos | `docs/FASE3-analisis-dominio.md` |
| Arquitectura y contratos de API | `docs/FASE4-arquitectura-tecnica.md` |
| Diccionario de datos, restricciones e índices | `docs/FASE4-diseno-base-datos.md` |
| Pendientes de validación con el Product Owner | `docs/PENDIENTES-VALIDACION.md` |

## Estado

Línea base: arquitectura, convenciones y componentes transversales. Los seis submódulos del
Cuadro de Colores se construyen en las etapas E1 a E8 de la guía de implementación.
