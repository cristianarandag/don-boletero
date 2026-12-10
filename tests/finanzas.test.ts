import { describe, expect, test } from "vitest";
import {
  aCentavos,
  diasNaturales,
  esApertura,
  estadoRecuperacion,
  fechaEstadistica,
  formatoMXN,
  margenPct,
  promedioDiario,
  promedioDiarioMes,
  proyeccionMensual,
  prorratear,
  recuperacionPct,
  resultadoGlobal,
} from "@/lib/finanzas";

describe("motor financiero (TypeScript)", () => {
  test("fecha estadística 2026 → 2027", () => {
    expect(fechaEstadistica("2026-12-09")).toBe("2027-01-01");
    expect(fechaEstadistica("2026-12-30")).toBe("2027-01-01");
    expect(fechaEstadistica("2027-01-03")).toBe("2027-01-03");
    expect(esApertura("2026-12-20")).toBe(true);
    expect(esApertura("2027-01-01")).toBe(false);
  });

  test("prorrateo exacto: $10,000 entre 6", () => {
    const partes = prorratear(1_000_000, 6);
    expect(partes).toEqual([166_667, 166_667, 166_667, 166_667, 166_666, 166_666]);
    expect(partes.reduce((a, b) => a + b, 0)).toBe(1_000_000);
  });

  test("caso base y venta adicional", () => {
    const base = { ventasCent: 12_000_000, inversionCent: 10_000_000, gastosCent: 0 };
    expect(resultadoGlobal(base)).toBe(2_000_000);
    expect(margenPct(2_000_000, 12_000_000)).toBe(16.67);
    expect(recuperacionPct(12_000_000, 10_000_000)).toBe(120);

    const extra = { ...base, ventasCent: 12_250_000 };
    expect(resultadoGlobal(extra)).toBe(2_250_000);
    expect(margenPct(2_250_000, 12_250_000)).toBe(18.37);
    expect(recuperacionPct(12_250_000, 10_000_000)).toBe(122.5);
  });

  test("recuperación: no aplica, falta, recuperada y excedente", () => {
    expect(recuperacionPct(5, 0)).toBeNull();
    expect(estadoRecuperacion(5, 0)).toEqual({ estado: "no_aplica" });
    expect(estadoRecuperacion(80, 100)).toEqual({ estado: "en_proceso", faltaCent: 20 });
    expect(estadoRecuperacion(100, 100)).toEqual({ estado: "recuperada" });
    expect(estadoRecuperacion(120, 100)).toEqual({ estado: "excedente", excedenteCent: 20 });
  });

  test("promedio diario: $100,000 al 20 de enero → $5,000", () => {
    expect(diasNaturales("2027-01-01", "2027-01-20")).toBe(20);
    expect(promedioDiario(10_000_000, 20)).toBe(500_000);
  });

  test("promedio del mes: en curso entre días transcurridos, cerrado entre todos sus días", () => {
    expect(promedioDiarioMes(3_100_000, 2027, 1, "2027-01-10")).toBe(310_000);
    expect(promedioDiarioMes(3_100_000, 2027, 1, "2027-02-05")).toBe(100_000);
    expect(proyeccionMensual(100_000, 2027, 2)).toBe(2_800_000);
  });

  test("formato y captura de importes", () => {
    expect(formatoMXN(1_000_000)).toBe("$10,000.00");
    expect(aCentavos("$1,666.67")).toBe(166_667);
    expect(() => aCentavos("abc")).toThrow();
  });
});

import { interpretarAsientos } from "@/lib/asientos";

describe("captura de asientos", () => {
  test("rangos y listas como se escriben en el iPhone", () => {
    expect(interpretarAsientos("1-2")).toEqual(["1", "2"]);
    expect(interpretarAsientos("1–2")).toEqual(["1", "2"]); // guion largo
    expect(interpretarAsientos("5 al 10")).toHaveLength(6);
    expect(interpretarAsientos("1,3,5")).toEqual(["1", "3", "5"]);
    expect(interpretarAsientos("7")).toEqual(["7"]);
    expect(interpretarAsientos("10-5")).toBeNull();
    expect(interpretarAsientos("")).toBeNull();
  });
});

import { corteDe, pagoDe, periodos } from "@/lib/tarjetas";

describe("tarjetas: cortes y pagos", () => {
  test("una compra antes o en el día de corte entra en ese corte; después, en el siguiente", () => {
    expect(corteDe("2027-01-10", 15)).toBe("2027-01-15");
    expect(corteDe("2027-01-15", 15)).toBe("2027-01-15");
    expect(corteDe("2027-01-16", 15)).toBe("2027-02-15");
    expect(corteDe("2026-12-20", 15)).toBe("2027-01-15"); // cruza de año
  });
  test("día de corte 31 en meses cortos usa el último día", () => {
    expect(corteDe("2027-02-10", 31)).toBe("2027-02-28");
    expect(corteDe("2027-03-01", 31)).toBe("2027-03-31");
  });
  test("el pago límite es el siguiente día límite después del corte", () => {
    expect(pagoDe("2027-01-15", 5)).toBe("2027-02-05");
    expect(pagoDe("2027-01-05", 25)).toBe("2027-01-25");
  });
  test("agrupa compras por estado de cuenta", () => {
    const r = periodos([
      { fecha_real: "2027-01-03", total_cent: 100_000 },
      { fecha_real: "2027-01-14", total_cent: 50_000 },
      { fecha_real: "2027-01-20", total_cent: 30_000 },
    ], 15, 5);
    expect(r).toEqual([
      { corte: "2027-02-15", pago: "2027-03-05", totalCent: 30_000, compras: 1 },
      { corte: "2027-01-15", pago: "2027-02-05", totalCent: 150_000, compras: 2 },
    ]);
  });
});
