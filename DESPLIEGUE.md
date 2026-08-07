# Despliegue · Módulo Transportes / Cuadro de Colores

Agencia Metropolitana de Control · Actualizado el 2026-08-06 (M-30)

Este archivo es el procedimiento, no una explicación. Lo que hay detrás de cada decisión está
comentado en `docker-compose.yml`, en los dos `Dockerfile` y en `M30_CONTENEDORES.md`.

---

## 0. Antes de empezar

```bash
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
```

Y completar en `.env`:

| Variable | Qué poner |
|---|---|
| `DB_PASSWORD` | La contraseña de `postgres`. **Sin ella `docker compose up` se detiene.** |
| `MODO_IDENTIDAD_PROVISIONAL` | **`false` en producción.** La plantilla ya lo deja así |
| `TZ` | `America/Guayaquil`. **Crítico**: de esto dependen las ventanas de carga |
| `CORS_ORIGINS` | El origen real del frontend |

> **`MODO_IDENTIDAD_PROVISIONAL=true` es solo para desarrollo.** Con el modo activo, la identidad
> se toma de la cabecera `x-usuario-prueba` y **cualquiera puede decir quién es**. El arranque
> escribe una advertencia en el registro cuando está encendido; si esa línea aparece en producción,
> el despliegue está mal configurado.

---

## 1. Construir las imágenes

```bash
docker compose build
```

Construye las dos: `transporte-backend:latest` y `transporte-frontend:latest`. El cliente de Prisma
se genera **dentro** de la imagen del backend; nunca se copia de la máquina de desarrollo.

---

## 2. Levantar la base de datos

```bash
docker compose up -d transportedb
```

Con el volumen vacío, `prisma/init-db/01-extensiones.sql` crea `pg_stat_statements` sola.

**Sobre un despliegue que ya tiene datos, el script no corre** —así funciona
`/docker-entrypoint-initdb.d`— y hay que crear la extensión a mano, una vez:

```bash
docker exec transportedb psql -U postgres -d transportedb -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
```

Para comprobar que quedó:

```bash
docker exec transportedb psql -U postgres -d transportedb -tAc "SELECT extname FROM pg_extension;"
```

---

## 3. Aplicar las migraciones · paso explícito

**El arranque del contenedor NO aplica migraciones**, y es deliberado: un contenedor que migra al
arrancar aplica cambios de esquema cada vez que se reinicia, en el peor momento posible, y con
varias réplicas los aplica varias veces a la vez.

```bash
docker compose run --rm transporte-app npx prisma migrate deploy
```

Para ver el estado sin aplicar nada:

```bash
docker compose run --rm transporte-app npx prisma migrate status
```

---

## 4. Sembrar catálogos · solo la primera vez

Desde la máquina de desarrollo, con `DATABASE_URL` apuntando al puerto publicado (5434):

```bash
npx prisma db seed
```

La semilla termina ejecutando **`ANALYZE`**. No es opcional: el planificador de PostgreSQL decide
con estadísticas, y sobre tablas recién pobladas no tiene ninguna. Si se siembra por otro camino,
hay que ejecutarlo a mano:

```bash
docker exec transportedb psql -U postgres -d transportedb -c "ANALYZE;"
```

> La semilla **no completa** los catálogos que dependen de decisiones del negocio. Imprime al final
> qué quedó sin cargar y por qué. Ver `PENDIENTES-VALIDACION.md`.

### 4.1. Base de las pruebas de integración

`npm run test:integracion` **no usa la base de desarrollo**: usa `transportedb_pruebas`, en el mismo
servidor. El motivo está en `test/entorno-integracion.ts`, y en resumen es que
`ck_formulario_numero` solo admite del 1 al 9: si el catálogo institucional ocupa los nueve
casilleros, las suites no tienen dónde crear los suyos.

Se prepara una vez:

```bash
docker exec transportedb psql -U postgres -c "CREATE DATABASE transportedb_pruebas;"

# Migraciones y catálogos base sobre ella. La semilla detecta el nombre y NO siembra
# los nueve formularios, a propósito.
DATABASE_URL="postgresql://postgres:CLAVE@localhost:5434/transportedb_pruebas?schema=public" npx prisma migrate deploy
DATABASE_URL="postgresql://postgres:CLAVE@localhost:5434/transportedb_pruebas?schema=public" npx prisma db seed
```

Tras cada migración nueva hay que repetir el `migrate deploy` sobre esa base.

---

## 5. Levantar todo

```bash
docker compose up -d
```

| Servicio | Puerto externo | Comprobación |
|---|---|---|
| `transportedb` | 5434 | `pg_isready` |
| `transporte-app` | 3003 | `GET /api/v1/estado` |
| `transporte-front` | 5176 | `GET /health` |

Los puertos evitan la colisión con el módulo de Instrucción (5433, 3002, 5175).

---

## 6. Comprobación posterior

```bash
docker compose ps                                        # los tres «healthy»
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3003/api/v1/estado    # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5176/health           # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5176/api/v1/estado    # 200, por el proxy

docker exec transporte-app id                            # uid=1001(nestjs) · NO root
docker exec transporte-front id                          # uid=101(nginx)  · NO root
docker exec transporte-app sh -c 'date'                  # debe decir -05
docker logs transporte-app 2>&1 | grep -i PROVISIONAL    # en produccion: sin resultados
```

**La última línea es la que importa en producción.** Si devuelve algo, la identidad se está tomando
de una cabecera y el despliegue no es seguro.

---

## 7. Actualizar una versión

```bash
git pull
docker compose build
docker compose run --rm transporte-app npx prisma migrate deploy
docker compose up -d
```

`docker compose build` reconstruye **las dos** imágenes. Hasta M-30 el servicio del frontend no
declaraba `build:` y se quedaba en la imagen anterior sin avisar: una pantalla nueva no aparecía y
no había nada en el registro que lo explicara.

---

## 8. Lo que este despliegue todavía no cubre

- **Identidad real (E12).** El microservicio contra Active Directory está en desarrollo y su token
  no tiene contrato publicado. Mientras tanto, el sistema **no se puede poner en producción**: con
  `MODO_IDENTIDAD_PROVISIONAL=false` nadie se autentica, y con `true` cualquiera se hace pasar por
  quien quiera. Ver `M30_CONTENEDORES.md` §5.
- **Copias de seguridad.** No hay política definida (PV-19). El volumen `transporte_pgdata`
  contiene todo; respaldarlo es responsabilidad de la infraestructura.
- **HTTPS.** El nginx del frontend sirve en claro. La terminación TLS corresponde al proxy
  institucional.
- **Los cinco bloqueantes del negocio** —PV-01, PV-02, PV-03, PV-25 y PV-26— siguen abiertos: el
  sistema se despliega y se recorre, pero no se puede usar con datos reales.
