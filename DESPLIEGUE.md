# Despliegue · Módulo Transportes / Cuadro de Colores

Agencia Metropolitana de Control · Actualizado el 2026-08-19 (integración con Auth central)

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
| `TZ` | `America/Guayaquil`. **Crítico**: de esto dependen las ventanas de carga |
| `CORS_ORIGINS` | Los orígenes reales del frontend, separados por coma |

Y las de la sesión, sin las cuales **el contenedor arranca pero nadie puede entrar**: el canje
responde 401 y el registro dice por qué.

| Variable | Qué poner |
|---|---|
| `AUTH_EXCHANGE_URL` | `http://<host-de-auth>:10004/auth/exchange` |
| `AUTH_JWT_SECRET` | **Secreto.** La clave con que Auth central firma. La entrega ese equipo |
| `AUTH_SUBSYSTEM_ID` | `11` · SIGOC |
| `SESSION_JWT_SECRET` | **Secreto, y distinto del anterior.** Con el que este módulo firma su propia cookie |
| `JWT_AUDIENCE` | `TRANSPORTE` · el mismo valor que `AUTH_MODULE_CODE` en el frontend |
| `AUTH_COOKIE_SECURE` | `false` sobre HTTP. **`true` en producción con HTTPS**, o el navegador descarta la cookie |

> **Los dos secretos son distintos a propósito.** `AUTH_JWT_SECRET` sirve para *verificar* lo que
> Auth firmó, y vale para **todos** los módulos del ecosistema; `SESSION_JWT_SECRET` es solo de
> este módulo y firma su cookie. Usar el mismo valor en los dos permitiría a cualquier módulo
> integrado emitir sesiones válidas aquí.
>
> **Si `SESSION_JWT_SECRET` queda vacía**, el guardián ignora la cookie y escribe una advertencia
> en el registro en lugar de fallar. Toda petición responderá 401.

> **Ya no existe `MODO_IDENTIDAD_PROVISIONAL`.** Se retiró el 2026-08-18 con la etapa 5, junto a la
> cabecera `x-usuario-prueba` y el catálogo `usuarios-prueba.ts`. Mientras existió, con el modo
> encendido **cualquiera podía declararse `DIRECTOR`** y ver la matriz consolidada entera. Si
> encuentra esa variable en un `.env` heredado, sobra: no la lee nadie.

### El origen del frontend debe coincidir con el registrado en Auth

El portal devuelve al usuario a la ruta que tenga el **módulo 80** en el subsistema 11, y le añade
`/auth/callback` por su cuenta. Hoy es `localhost:5180`. Si el frontend se sirve desde otro
origen, hay que cambiarlo **en los dos sitios** —Auth y `CORS_ORIGINS`— o el ingreso no se cierra.

> **`localhost` solo funciona en la máquina que abre el navegador**, y se eligió a propósito: es
> **contexto seguro**, y varias API del navegador —`crypto.randomUUID` entre ellas— no existen
> sobre HTTP en una dirección IP. Para que entre alguien desde otro equipo hace falta la IP o un
> nombre, y entonces **HTTPS deja de ser opcional**.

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
| `transporte-front` | 5180 | `GET /health` |

Los puertos evitan la colisión con el módulo de Instrucción (5433, 3002, 5175).

---

## 6. Comprobación posterior

```bash
docker compose ps                                        # los tres «healthy»
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3003/api/v1/estado    # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5180/health           # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5180/api/v1/estado    # 200, por el proxy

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

- **~~Identidad real (E12)~~ · RESUELTA el 2026-08-18.** El ingreso con Auth central está
  construido y probado de punta a punta contra el servidor de desarrollo. Lo que queda **no es
  nuestro**: falta crear el rol `Transporte - Funcionario` en Auth —sin él **P-06 «Mis órdenes» es
  inaccesible**—, y que el canje devuelva `roles` y el token lleve `subsystemId`, sin lo cual no se
  puede comprobar que un código se emitió para este módulo y no para otro de SIGOC. Ver
  `docs/PLAN_INTEGRACION_AUTH.md`.
- **Poblar `t_usuario`.** Auth dice **quién** es cada quien; el rol lo decide este módulo con
  `usua_identificador_ad`. Quien no tenga fila **no entra**, aunque Auth lo autentique. La semilla
  parte de `prisma/insumos/usuarios-cuadro.json`.
- **Copias de seguridad.** No hay política definida (PV-19). El volumen `transporte_pgdata`
  contiene todo; respaldarlo es responsabilidad de la infraestructura.
- **HTTPS.** El nginx del frontend sirve en claro. La terminación TLS corresponde al proxy
  institucional. **Deja de ser opcional en cuanto el frontend se sirva desde algo que no sea
  `localhost`**: fuera de contexto seguro el navegador retira parte de su API —`crypto.randomUUID`
  entre otras— y `AUTH_COOKIE_SECURE=true` exige TLS para que la cookie viaje.
- **Los cinco bloqueantes del negocio** —PV-01, PV-02, PV-03, PV-25 y PV-26— siguen abiertos: el
  sistema se despliega y se recorre, pero no se puede usar con datos reales.
