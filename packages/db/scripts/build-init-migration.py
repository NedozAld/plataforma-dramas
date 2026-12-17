"""Construye la migración inicial a partir del SQL que genera Prisma.

Uso (desde packages/db):
    npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > base.sql
    python scripts/build-init-migration.py base.sql prisma/migrations/<carpeta>_init/migration.sql

Transforma el SQL de Prisma con lo que Prisma no puede expresar:
  1. Extensiones y la función inmutable f_unaccent, al principio.
  2. dramas.search_vector como columna generada.
  3. Tablas de eventos particionadas por mes (PARTITION BY RANGE).
  4. Únicos de prioridad u orden como restricciones DEFERRABLE INITIALLY DEFERRED.
  5. Añade al final prisma/sql/extras.sql (checks, trigramas, auditoría, particiones).
Falla si el SQL de Prisma no tiene la forma esperada, para no producir una migración a medias.
"""

import pathlib
import re
import sys

PRELUDE = """-- ═══ Añadido a mano (scripts/build-init-migration.py): extensiones y búsqueda ═══
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() no es IMMUTABLE; este envoltorio fija el diccionario y sí lo es,
-- así se puede usar en columnas generadas e índices.
CREATE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

"""

SEARCH_VECTOR = """"search_vector" tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(title, ''))), 'A') ||
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(original_title, ''))), 'B') ||
        setweight(to_tsvector('spanish'::regconfig, f_unaccent(coalesce(synopsis, ''))), 'C')
    ) STORED,"""

PARTITIONED = {
    "playback_sessions": "started_at",
    "playback_events": "occurred_at",
    "viewer_daily_activity": "day",
    "ad_breaks": "created_at",
    "ad_events": "occurred_at",
}

DEFERRABLE = {
    "seasons_sort_uq": ("seasons", '"drama_id", "sort_order"'),
    "video_sources_priority_uq": ("video_sources", '"episode_id", "priority"'),
    "ad_placement_units_priority_uq": ("ad_placement_units", '"placement_id", "priority"'),
}


def replace_once(sql: str, old: str, new: str) -> str:
    count = sql.count(old)
    if count != 1:
        sys.exit(f"Se esperaba 1 aparición y hay {count}: {old[:80]!r}")
    return sql.replace(old, new)


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, dst = map(pathlib.Path, sys.argv[1:])
    sql = src.read_text(encoding="utf-8-sig")
    here = pathlib.Path(__file__).resolve().parent.parent

    # 1. Preludio tras CREATE SCHEMA.
    sql = replace_once(sql, 'CREATE SCHEMA IF NOT EXISTS "public";\n',
                       'CREATE SCHEMA IF NOT EXISTS "public";\n\n' + PRELUDE)

    # 2. Columna generada.
    sql, n = re.subn(r'"search_vector" tsvector DEFAULT .*?,\n', SEARCH_VECTOR + "\n", sql, count=1)
    if n != 1:
        sys.exit("No se encontró la columna search_vector")

    # 3. Particiones.
    for table, key in PARTITIONED.items():
        pattern = re.compile(
            r'(CREATE TABLE "%s" \(.*?CONSTRAINT "%s_pkey" PRIMARY KEY \([^)]*\)\n\));'
            % (table, table), re.S)
        sql, n = pattern.subn(r'\1 PARTITION BY RANGE ("%s");' % key, sql)
        if n != 1:
            sys.exit(f"No se encontró CREATE TABLE de {table}")

    # 4. Únicos diferibles.
    for name, (table, cols) in DEFERRABLE.items():
        old = f'CREATE UNIQUE INDEX "{name}" ON "{table}"({cols});'
        new = (f'ALTER TABLE "{table}" ADD CONSTRAINT "{name}" UNIQUE ({cols})\n'
               f'    DEFERRABLE INITIALLY DEFERRED;')
        sql = replace_once(sql, old, new)

    # 5. Extras.
    extras = (here / "prisma" / "sql" / "extras.sql").read_text(encoding="utf-8")
    sql = sql.rstrip() + "\n\n" + extras

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(sql, encoding="utf-8", newline="\n")
    print(f"Migración escrita en {dst}")


if __name__ == "__main__":
    main()
