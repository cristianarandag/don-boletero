import { INICIO_FINANCIERO } from "./finanzas";

const ZONA = "America/Monterrey";

/** Fecha de hoy en Monterrey, en formato AAAA-MM-DD. */
export function hoyMty(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date());
}

/** Último día del periodo estadístico a mostrar: hoy, o el 1 de enero de 2027 si aún no llega. */
export function hoyEstadistico(): string {
  const hoy = hoyMty();
  return hoy < INICIO_FINANCIERO ? INICIO_FINANCIERO : hoy;
}

export function primeroDeMes(fecha: string): string {
  return `${fecha.slice(0, 7)}-01`;
}

export function inicioDeAnio(fecha: string): string {
  return `${fecha.slice(0, 4)}-01-01`;
}

export function fechaLarga(fecha: string): string {
  return new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${fecha}T00:00:00Z`));
}

export function fechaCorta(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: ZONA }).format(new Date(iso));
}

export function fechaHoraCorta(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: ZONA,
  }).format(new Date(iso));
}

/** "sáb 14 mar 2027 · 21:00": para distinguir eventos con el mismo nombre. */
export function fechaEvento(iso: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: ZONA }).format(d).replace(/\./g, "");
  const hora = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ZONA }).format(d);
  return `${dia} · ${hora}`;
}

/** Días entre hoy y una fecha (positivo si es futura). */
export function diasHasta(iso: string): number {
  const hoy = Date.parse(`${hoyMty()}T00:00:00Z`);
  const dia = Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date(iso))}T00:00:00Z`);
  return Math.round((dia - hoy) / 86_400_000);
}
