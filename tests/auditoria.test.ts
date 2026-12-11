import { describe, expect, test } from "vitest";
import { agruparDetalle, resumir, type Operacion } from "../src/lib/auditoria";

const op = (cambios: Operacion["cambios"]): Operacion => ({ grupo: 1, ultimo: 1, fecha: "", usuario: null, nombre: null, cambios });

describe("Frases de la bitácora", () => {
  test("venta con boletos y cobro se resume como la venta", () => {
    const o = op([
      { tabla: "ventas", accion: "INSERT", registro: "v", folio: "V-00012", datos: { total_neto_cent: 500000 } },
      { tabla: "boletos", accion: "UPDATE", registro: "b1", folio: null, campos: { estado: ["disponible", "vendido"] } },
      { tabla: "boletos", accion: "UPDATE", registro: "b2", folio: null, campos: { estado: ["disponible", "vendido"] } },
      { tabla: "pagos", accion: "INSERT", registro: "p", folio: "V-00012", datos: { monto_cent: 500000 } },
    ]);
    expect(resumir(o)).toBe("Registró venta V-00012");
    const det = agruparDetalle(o.cambios);
    expect(det.find((d) => d.titulo.startsWith("Cambio en 2 boletos"))?.filas[0]).toEqual({ campo: "Estado", texto: "disponible → vendido" });
  });

  test("anulaciones, cobros, roles y ediciones", () => {
    expect(resumir(op([{ tabla: "ventas", accion: "UPDATE", registro: "v", folio: "V-1", campos: { estado: ["confirmada", "anulada"] } }]))).toBe("Anuló venta V-1");
    expect(resumir(op([{ tabla: "pagos", accion: "INSERT", registro: "p", folio: "V-1", datos: { monto_cent: 120000 } }]))).toMatch(/^Registró cobro de \$1,200(\.00)? en V-1$/);
    expect(resumir(op([{ tabla: "perfiles", accion: "UPDATE", registro: "u", folio: null, nombre: "Ana", campos: { rol: ["consulta", "ventas"], activo: [false, true] } }]))).toBe("Aprobó a Ana como ventas");
    expect(resumir(op([{ tabla: "perfiles", accion: "UPDATE", registro: "u", folio: null, nombre: "Ana", campos: { rol: ["ventas", "finanzas"] } }]))).toBe("Cambió el rol de Ana: ventas → finanzas");
    expect(resumir(op([{ tabla: "compras", accion: "UPDATE", registro: "c", folio: "C-3", campos: { folio_externo: [null, "40-1"], costo_total_cent: [100, 200] } }]))).toBe("Editó compra C-3 (folio externo, costo)");
  });
});
