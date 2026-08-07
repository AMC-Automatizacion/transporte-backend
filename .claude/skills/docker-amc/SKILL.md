---
name: docker-amc
description: Contenerización y despliegue del Módulo Transportes de la AMC con Docker y Docker Compose. Úsala al construir imágenes, modificar el Dockerfile o el compose, o preparar una entrega. Cubre la construcción multietapa con generación del cliente Prisma, los puertos del módulo, las variables de entorno y el empaquetado estándar del equipo.
---

# Docker — Módulo Transportes AMC

## 1. Servicios y puertos

| Servicio | Contenedor | Externo | Interno | Volumen |
|---|---|---|---|---|
| Base de datos | `transportedb` | 5434 | 5432 | `transporte_pgdata` |
| Backend | `transporte-app` | 3003 | 3003 | `./uploads` |
| Frontend | `transporte-front` | 5176 | 5176 | — |

## 2. La regla que más falla

**`npx prisma generate` va DENTRO de la etapa de construcción de la imagen.**

El cliente de Prisma incluye binarios específicos de la plataforma. Copiarlo desde la máquina de
desarrollo produce un contenedor que arranca y falla al primer acceso a datos. Es la causa más
frecuente de fallo al contenerizar proyectos con Prisma.

## 3. Construcción multietapa

| Etapa | Contenido |
|---|---|
| Construcción | Node 20, `npm ci`, `npx prisma generate`, `npm run build` |
| Ejecución | Node 20 ligero, `npm ci --omit=dev`, cliente Prisma generado, usuario no privilegiado, gestor de señales |

Se conserva del estándar: usuario no root, `dumb-init`, copia de `dist` desde la etapa anterior.
Se retira: la instalación de LibreOffice, que servía a la generación de documentos del legado.

## 4. Variables de entorno

| Variable | Ejemplo | Nota |
|---|---|---|
| `PORT` | `3003` | |
| `DATABASE_URL` | `postgresql://postgres:***@transportedb:5432/transportedb?schema=public` | |
| `CORS_ORIGINS` | `http://localhost:5176` | Lista blanca |
| `TZ` | `America/Guayaquil` | **Crítico**: las ventanas de carga dependen de ella |
| `LOG_LEVEL` | `info` | |
| `MODO_IDENTIDAD_PROVISIONAL` | `false` | **Debe ser falso en producción** |

Si `TZ` queda mal configurada, los cierres de las 15H00 ocurren a otra hora sin que nadie lo
note hasta que un departamento pierda su ventana.

## 5. Migraciones fuera del arranque

`npx prisma migrate deploy` es un **paso explícito del despliegue**, nunca parte del arranque
del contenedor. Un arranque que modifica el esquema puede dejar la base a medias.

## 6. Paquete de entrega

Regla de oro del equipo: **solo se empaquetan versiones estables**, lo desplegado y probado,
nunca el trabajo en curso de una rama de desarrollo. Si hay duda, **confirmar antes de armar**.

Estructura por servicio: imagen `.tar`, `docker-compose.yml` y `README` de levantamiento.
La base va dentro del `.tar` del backend.
