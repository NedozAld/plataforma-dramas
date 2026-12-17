# Migraciones

`schema.prisma` describe tablas, columnas, relaciones e índices. Lo que Prisma no puede
expresar vive en SQL escrito a mano:

| Qué | Dónde |
|-----|-------|
| Extensiones (`citext`, `pg_trgm`, `unaccent`) y `f_unaccent()` | Inicio de `*_init/migration.sql` |
| `dramas.search_vector` (columna generada) | `*_init/migration.sql` |
| Tablas de eventos particionadas por mes | `*_init/migration.sql` + funciones `create_monthly_partitions()` y `drop_monthly_partitions_before()` |
| Únicos `DEFERRABLE` (orden de temporadas, prioridad de fuentes y de unidades) | `*_init/migration.sql` |
| *Checks*, índice de trigramas, auditoría de solo inserción | `prisma/sql/extras.sql`, añadido al final de la migración inicial |

La migración inicial se construye con `scripts/build-init-migration.py` (ver su cabecera).

## Crear una migración nueva

1. Cambia `schema.prisma`.
2. `npm run db:migrate -- --create-only --name <nombre>` y **revisa el SQL antes de aplicarlo**:
   Prisma no conoce los *checks* ni las particiones y podría proponer cambios que los rompan
   (por ejemplo, recrear una tabla particionada).
3. Si hace falta, añade a mano el SQL extra en esa misma migración.
4. `npm run db:migrate` para aplicarla y `npm run db:test` para comprobarla.

Nunca edites una migración ya aplicada en otra base: crea una nueva.
