/**
 * Periodos de tarjeta de crédito. Fechas ISO (AAAA-MM-DD), sin zona horaria.
 * Una compra entra en el corte del mismo mes si su día es ≤ día de corte; si no, en el del mes siguiente.
 * El pago límite es el siguiente día límite después del corte.
 */

const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const partes = (f: string) => [Number(f.slice(0, 4)), Number(f.slice(5, 7)), Number(f.slice(8, 10))] as const;
function sumarMes(a: number, m: number, n: number): [number, number] {
  const t = a * 12 + (m - 1) + n;
  return [Math.floor(t / 12), (t % 12) + 1];
}
function fechaDelMes(a: number, m: number, dia: number) {
  return iso(a, m, Math.min(dia, ultimoDia(a, m)));
}

/** Fecha de corte del estado de cuenta donde cae una compra. */
export function corteDe(fechaCompra: string, diaCorte: number): string {
  const [a, m] = partes(fechaCompra);
  const corteMes = fechaDelMes(a, m, diaCorte);
  if (fechaCompra <= corteMes) return corteMes;
  const [a2, m2] = sumarMes(a, m, 1);
  return fechaDelMes(a2, m2, diaCorte);
}

/** Fecha límite de pago de un corte. */
export function pagoDe(fechaCorte: string, diaLimite: number): string {
  const [a, m, d] = partes(fechaCorte);
  if (diaLimite > d) return fechaDelMes(a, m, diaLimite);
  const [a2, m2] = sumarMes(a, m, 1);
  return fechaDelMes(a2, m2, diaLimite);
}

export type Periodo = { corte: string; pago: string | null; totalCent: number; compras: number };

/** Agrupa compras de una tarjeta por estado de cuenta, del más reciente al más antiguo. */
export function periodos(compras: { fecha_real: string; total_cent: number }[], diaCorte: number | null, diaLimite: number | null): Periodo[] {
  if (!diaCorte) return [];
  const m = new Map<string, Periodo>();
  for (const c of compras) {
    const corte = corteDe(c.fecha_real, diaCorte);
    if (!m.has(corte)) m.set(corte, { corte, pago: diaLimite ? pagoDe(corte, diaLimite) : null, totalCent: 0, compras: 0 });
    const p = m.get(corte)!;
    p.totalCent += c.total_cent;
    p.compras += 1;
  }
  return [...m.values()].sort((a, b) => b.corte.localeCompare(a.corte));
}
