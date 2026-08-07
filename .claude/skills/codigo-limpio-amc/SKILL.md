---
name: codigo-limpio-amc
description: Convenciones de código limpio y commits del proyecto AMC/SIGOC — backend. Úsala SIEMPRE al escribir código, crear archivos o hacer commits en este repositorio. Garantiza código sin huérfanos, cabecera de comentario por archivo, nombres en español, commits cortos y precisos sin atribución a herramientas de IA.
---

# Código limpio AMC / SIGOC — backend

Reglas obligatorias al implementar o commitear en este repositorio.

## 1. Solo el stack del proyecto

NestJS 11 · TypeScript · **Prisma ORM** · PostgreSQL · `class-validator`.

Si una tarea parece necesitar una librería nueva, **avisa primero**; no la instales por defecto.

## 2. Código limpio, sin huérfanos

- **Cero variables, imports, parámetros o funciones sin usar.** Si no se usa, no se escribe.
- **No dejar código comentado ni muerto**, ni `console.log` de depuración en lo que se entrega.
- No crear archivos «Copia», respaldos ni nombres con espacios.
- **Tipar de verdad: evitar `any`.** Usar DTO e interfaces.
- Respetar la estructura por capas y el **idioma español** en nombres y mensajes.
- Cambios **aditivos y aislados**: no tocar módulos ajenos salvo acuerdo.

## 3. Cabecera de comentario por archivo

```ts
/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: <feature>
 * Archivo: <nombre>.ts
 * Responsabilidad: <una línea>
 * Desarrollador: <persona real>
 * Fecha: <AAAA-MM-DD>
 */
```

## 4. Nomenclatura

| Elemento | Convención | Ejemplo |
|---|---|---|
| Archivo | `kebab-case.tipo.ts` | `operativos.service.ts` |
| Clase | `PascalCase` | `OperativosService` |
| Método y variable | `camelCase` en español | `registrarOperativo` |
| Constante | `UPPER_SNAKE_CASE` | `CODIGO_PATRULLA_CONSECUTIVA` |
| Ruta REST | plural en español | `/api/v1/operativos` |
| Campo JSON | `camelCase` | `estadoTransporte` |

## 5. Commits — cortos, precisos, sin IA

- Mensajes **cortos y precisos**, en español, estilo convencional:
  `feat: …`, `fix: …`, `docs: …`, `chore: …`, `refactor: …`. Una línea, imperativo, sin relleno.
- **NUNCA** atribuir a Claude ni a ninguna IA: sin `Co-authored-by`, sin «Generated with»,
  sin mencionarla como autor. El autor es la persona del repositorio.
- **No** usar `--no-verify` ni saltarse hooks.

```
feat: agrega politica de descanso de personal
fix: corrige calculo de solapamiento con cruce de medianoche
docs: documenta parametros de politica
```

## 6. Qué NO subir

`.claude/`, `.env` y variantes con secretos, `dist/`, `node_modules/`, archivos temporales
(`out.txt`, `tsc-*.txt`, `*.tsold`).

Verificar con `git status` antes de `git add`. Preferir archivos puntuales, no `git add .`.

## 7. Antes de commitear

1. ¿Compila y pasa el lint sin errores?
2. ¿Sin variables, imports ni código muerto?
3. ¿Solo el stack del proyecto?
4. ¿`git status` limpio de `.claude`, `.env` y basura?
5. ¿Mensaje corto, en español, sin mención a IA?
