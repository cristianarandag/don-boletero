/** "5-10" → [5..10]; "5,6,9" → [5,6,9]. Devuelve null si no se entiende. */
export function interpretarAsientos(texto: string): string[] | null {
  const t = texto.replace(/\s/g, "");
  if (!t) return null;
  const rango = t.match(/^(\d+)(?:-|–|—|a|al)(\d+)$/i); // guion normal o el largo que pone el iPhone
  if (rango) {
    const [a, b] = [Number(rango[1]), Number(rango[2])];
    if (b < a || b - a > 500) return null;
    return Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
  }
  const lista = t.split(",").filter(Boolean);
  if (lista.every((x) => /^[0-9A-Za-z]+$/.test(x))) return lista;
  return null;
}
