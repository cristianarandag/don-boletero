import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRACIONES = join(__dirname, "..", "supabase", "migrations");

// Lo mínimo de Supabase que usan las migraciones: el esquema auth y el rol authenticated.
const STUB_SUPABASE = `
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}',
    last_sign_in_at timestamptz
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role;
    end if;
  end $$;
`;

/** Base de datos Postgres en memoria con todas las migraciones aplicadas. */
export async function nuevaBase(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pg_trgm, unaccent } });
  await db.exec(STUB_SUPABASE);
  for (const archivo of readdirSync(MIGRACIONES).filter((f) => f.endsWith(".sql") && !f.includes("avisos_programados")).sort()) {
    try {
      await db.exec(readFileSync(join(MIGRACIONES, archivo), "utf8"));
    } catch (e) {
      throw new Error(`Falló la migración ${archivo}: ${(e as Error).message}`);
    }
  }
  return db;
}

export async function uno<T = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}

export async function valor<T = unknown>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const fila = await uno<Record<string, T>>(db, sql, params);
  return Object.values(fila)[0];
}

/** Crea recinto, evento y una función. Devuelve el id de la función. */
export async function crearFuncion(db: PGlite, evento = "Bad Bunny Monterrey"): Promise<string> {
  const recinto = await valor<string>(
    db,
    `insert into recintos (nombre, ciudad) values ('Estadio BBVA', 'Monterrey')
     on conflict (nombre, ciudad) do update set nombre = excluded.nombre returning id`,
  );
  const ev = await valor<string>(db, `insert into eventos (nombre, recinto_id) values ($1, $2) returning id`, [
    evento,
    recinto,
  ]);
  return valor<string>(
    db,
    `insert into funciones (evento_id, fecha_hora) values ($1, '2027-02-14 21:00-06') returning id`,
    [ev],
  );
}

export async function plataforma(db: PGlite, nombre = "Ticketmaster"): Promise<string> {
  return valor<string>(db, `select id from plataformas where nombre = $1`, [nombre]);
}

export async function contacto(db: PGlite, nombre = "Cliente de prueba"): Promise<string> {
  return valor<string>(db, `insert into contactos (nombre) values ($1) returning id`, [nombre]);
}

export async function compra(db: PGlite, datos: Record<string, unknown>): Promise<string> {
  return valor<string>(db, `select registrar_compra($1::jsonb)`, [JSON.stringify(datos)]);
}

export async function venta(db: PGlite, datos: Record<string, unknown>): Promise<string> {
  return valor<string>(db, `select registrar_venta($1::jsonb)`, [JSON.stringify(datos)]);
}

export async function boletosDe(db: PGlite, compraId: string): Promise<{ id: string; asiento: string; costo_cent: number; estado: string }[]> {
  const r = await db.query<{ id: string; asiento: string; costo_cent: number; estado: string }>(
    `select id, asiento, costo_cent::int as costo_cent, estado from boletos where compra_id = $1
     order by asiento::int nulls last, creado_en`,
    [compraId],
  );
  return r.rows;
}

export async function resumen(db: PGlite, desde: string, hasta: string, porFechaReal = false) {
  return uno<{
    inversion_cent: number;
    ventas_cent: number;
    gastos_cent: number;
    resultado_cent: number;
    recuperacion_pct: number | null;
    margen_pct: number | null;
    dias: number;
    promedio_diario_cent: number;
  }>(
    db,
    `select inversion_cent::int, ventas_cent::int, gastos_cent::int, resultado_cent::int,
            recuperacion_pct::float8 as recuperacion_pct, margen_pct::float8 as margen_pct, dias,
            promedio_diario_cent::float8 as promedio_diario_cent
     from resumen_financiero($1::date, $2::date, $3)`,
    [desde, hasta, porFechaReal],
  );
}
