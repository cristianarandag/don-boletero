/**
 * Pruebas obligatorias de la Fase 1 (documento "Don Boletero — Diseño técnico v1").
 * Corren contra un Postgres real en memoria (PGlite) con las migraciones de supabase/migrations.
 * Importes en centavos: $10,000.00 = 1_000_000.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  boletosDe,
  compra,
  contacto,
  crearFuncion,
  nuevaBase,
  plataforma,
  resumen,
  uno,
  valor,
  venta,
} from "./db";

let db: PGlite;
let funcion: string;
let tm: string;
let cliente: string;

beforeEach(async () => {
  db = await nuevaBase();
  funcion = await crearFuncion(db);
  tm = await plataforma(db);
  cliente = await contacto(db);
});

afterEach(async () => {
  await db.close();
});

const ENERO = ["2027-01-01", "2027-01-31"] as const;

/**
 * Caso base del documento: inversión $100,000 (40 boletos de $2,500), ventas $120,000
 * (30 boletos), inventario sin vender con costo de $25,000 (10 boletos).
 */
async function casoBase(fechaCompra = "2027-01-01", fechaVenta = "2027-01-01") {
  const c = await compra(db, {
    funcion_id: funcion, plataforma_id: tm, fecha_real: fechaCompra,
    seccion: "PB", fila: "1", cantidad: 40, costo_total_cent: 10_000_000,
  });
  const boletos = await boletosDe(db, c);
  await venta(db, {
    funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: fechaVenta,
    boleto_ids: boletos.slice(0, 30).map((b) => b.id), total_neto_cent: 12_000_000, pago: "completo",
  });
  return { compraId: c, boletos };
}

describe("1. Registro de compras múltiples", () => {
  test("NA18, fila 15, asientos 5 al 10, $10,000 → 6 boletos que suman exactamente $10,000.00", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 5, asiento_hasta: 10, costo_total_cent: 1_000_000,
    });
    const boletos = await boletosDe(db, c);
    expect(boletos.map((b) => b.asiento)).toEqual(["5", "6", "7", "8", "9", "10"]);
    expect(boletos.map((b) => b.costo_cent)).toEqual([166_667, 166_667, 166_667, 166_667, 166_666, 166_666]);
    expect(boletos.reduce((s, b) => s + b.costo_cent, 0)).toBe(1_000_000);
    expect(await valor(db, `select folio_interno from compras where id = $1`, [c])).toMatch(/^C-\d{5}$/);
  });

  test("los gastos directos se reparten junto con el costo", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "PB", fila: "2", cantidad: 3, costo_unitario_cent: 100_000, gastos_directos_cent: 10_000,
    });
    const boletos = await boletosDe(db, c);
    expect(boletos.map((b) => b.costo_cent)).toEqual([103_334, 103_333, 103_333]);
    expect(boletos.every((b) => b.asiento === null)).toBe(true);
  });

  test("un borrador no crea boletos ni cuenta en la inversión hasta confirmarse", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "PB", fila: "3", cantidad: 2, costo_total_cent: 500_000, estado: "borrador",
    });
    expect(await boletosDe(db, c)).toHaveLength(0);
    expect((await resumen(db, ...ENERO)).inversion_cent).toBe(0);
    await db.query(`select confirmar_compra($1)`, [c]);
    expect(await boletosDe(db, c)).toHaveLength(2);
    expect((await resumen(db, ...ENERO)).inversion_cent).toBe(500_000);
  });
});

describe("2. Inventario individual", () => {
  test("cada boleto tiene id, costo, estado e historial propios, y la sección y fila quedan guardadas", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 5, asiento_hasta: 10, costo_total_cent: 1_000_000,
    });
    const boletos = await boletosDe(db, c);
    expect(new Set(boletos.map((b) => b.id)).size).toBe(6);
    expect(boletos.every((b) => b.estado === "disponible")).toBe(true);
    expect(await valor(db, `select count(*)::int from boleto_movimientos where boleto_id = any($1)`, [boletos.map((b) => b.id)])).toBe(6);
    expect(await valor(db, `select count(*)::int from secciones_recinto where seccion = 'NA18'`)).toBe(1);
    expect(await valor(db, `select count(*)::int from filas_recinto where seccion = 'NA18' and fila = '15'`)).toBe(1);
  });

  test("no se puede registrar dos veces el mismo asiento en la misma función", async () => {
    const datos = {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 5, asiento_hasta: 6, costo_total_cent: 200_000,
    };
    await compra(db, datos);
    await expect(compra(db, datos)).rejects.toThrow(/boletos_asiento_unico/);
  });
});

describe("3. Ventas de boletos de distintas compras", () => {
  test("una venta con 2 boletos de la compra A y 2 de la B guarda 4 asignaciones con su precio", async () => {
    const a = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 2, costo_total_cent: 300_000,
    });
    const b = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-04",
      seccion: "NA20", fila: "3", asiento_desde: 1, asiento_hasta: 2, costo_total_cent: 340_000,
    });
    const ids = [...(await boletosDe(db, a)), ...(await boletosDe(db, b))].map((x) => x.id);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: ids, total_neto_cent: 900_000, pago: "completo",
    });
    const filas = await db.query<{ n: number; total: number }>(
      `select count(*)::int as n, sum(precio_asignado_cent)::int as total from venta_boletos where venta_id = $1`, [v]);
    expect(filas.rows[0]).toEqual({ n: 4, total: 900_000 });
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'vendido'`, [ids])).toBe(4);
  });
});

describe("4. Prevención de doble venta", () => {
  test("vender un boleto ya vendido se rechaza y no deja ninguna venta a medias", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 5, asiento_hasta: 6, costo_total_cent: 300_000,
    });
    const [b1] = await boletosDe(db, c);
    const datos = {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: [b1.id], total_neto_cent: 200_000, pago: "completo",
    };
    await venta(db, datos);
    await expect(venta(db, datos)).rejects.toThrow(/ya no están disponibles/);
    expect(await valor(db, `select count(*)::int from ventas`)).toBe(1);
  });

  test("la base de datos impide dos asignaciones activas del mismo boleto", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 5, asiento_hasta: 5, costo_total_cent: 150_000,
    });
    const [b] = await boletosDe(db, c);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: [b.id], total_neto_cent: 200_000, pago: "completo",
    });
    await expect(
      db.query(`insert into venta_boletos (venta_id, boleto_id, precio_asignado_cent) values ($1, $2, 1)`, [v, b.id]),
    ).rejects.toThrow(/venta_boletos_un_activo/);
  });
});

describe("5. Apartados", () => {
  test("un apartado de 15 minutos pasa a revisión al vencer y el boleto no se libera solo", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 9, asiento_hasta: 10, costo_total_cent: 300_000,
    });
    const ids = (await boletosDe(db, c)).map((b) => b.id);
    const t0 = "2027-01-05T12:00:00-06:00";
    await db.query(`select apartar($1::uuid[], 15, $2, $3::timestamptz)`, [ids, cliente, t0]);
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'apartado'`, [ids])).toBe(2);

    expect(await valor(db, `select revisar_apartados('2027-01-05T12:10:00-06:00')`)).toBe(0);
    expect(await valor(db, `select revisar_apartados('2027-01-05T12:16:00-06:00')`)).toBe(2);
    expect(await valor(db, `select count(*)::int from apartados where estado = 'en_revision'`)).toBe(2);
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'apartado'`, [ids])).toBe(2);

    const [ap1, ap2] = (await db.query<{ id: string }>(`select id from apartados order by boleto_id`)).rows;
    await db.query(`select liberar_apartado($1)`, [ap1.id]);
    await db.query(`select extender_apartado($1, 30, '2027-01-05T12:20:00-06:00')`, [ap2.id]);
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'disponible'`, [ids])).toBe(1);
    expect(await valor(db, `select estado from apartados where id = $1`, [ap2.id])).toBe("activo");
  });

  test("vender un boleto apartado confirma el apartado", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 9, asiento_hasta: 9, costo_total_cent: 150_000,
    });
    const [b] = await boletosDe(db, c);
    await db.query(`select apartar($1::uuid[], null, $2)`, [[b.id], cliente]);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: [b.id], total_neto_cent: 200_000, pago: "completo",
    });
    expect(await uno(db, `select estado, venta_id from apartados`)).toEqual({ estado: "confirmado", venta_id: v });
  });
});

describe("6. Ventas pendientes por conseguir", () => {
  test("4 boletos a $3,000 sin asignar no suman ventas; al asignar 2, suman $6,000", async () => {
    const v = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify({
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      compromisos: [{ zona: "NA18", cantidad: 4, precio_unitario_cent: 300_000, fecha_compromiso: "2027-02-01" }],
    })]);
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(0);
    expect(await valor(db, `select monto_pendiente_cent::int from v_por_conseguir`)).toBe(1_200_000);

    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-06",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 2, costo_total_cent: 400_000,
    });
    const ids = (await boletosDe(db, c)).map((b) => b.id);
    const k = await valor<string>(db, `select id from venta_compromisos where venta_id = $1`, [v]);
    await db.query(`select asignar_boletos($1, $2::uuid[])`, [k, ids]);

    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(600_000);
    expect(await valor(db, `select estado from ventas where id = $1`, [v])).toBe("por_conseguir");
    expect(await uno(db, `select faltan, monto_pendiente_cent::int as monto from v_por_conseguir`)).toEqual({ faltan: 2, monto: 600_000 });
    expect(await valor(db, `select count(*)::int from boletos where estado = 'disponible'`)).toBe(0);
  });

  test("al cubrir todo el compromiso la venta queda confirmada; no se puede asignar de más", async () => {
    const v = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify({
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      compromisos: [{ zona: "NA18", cantidad: 2, precio_unitario_cent: 300_000 }],
    })]);
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-06",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 3, costo_total_cent: 600_000,
    });
    const ids = (await boletosDe(db, c)).map((b) => b.id);
    const k = await valor<string>(db, `select id from venta_compromisos where venta_id = $1`, [v]);
    await expect(db.query(`select asignar_boletos($1, $2::uuid[])`, [k, ids])).rejects.toThrow(/compromiso es de 2/);
    await db.query(`select asignar_boletos($1, $2::uuid[])`, [k, ids.slice(0, 2)]);
    expect(await valor(db, `select estado from ventas where id = $1`, [v])).toBe("confirmada");
  });
});

describe("7. Ventas a crédito", () => {
  test("una venta de $8,000 a crédito suma $8,000 a ventas y $0 a cobrado", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 4, costo_total_cent: 600_000,
    });
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 800_000, pago: "credito",
      vence_cobro: "2027-01-20",
    });
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(800_000);
    expect(await uno(db, `select cobrado_cent::int as cobrado, saldo_cent::int as saldo from v_cuentas_por_cobrar where venta_id = $1`, [v]))
      .toEqual({ cobrado: 0, saldo: 800_000 });
  });
});

describe("8. Pagos parciales", () => {
  test("abonos de $3,000 y $2,000 dejan $3,000 de saldo; un abono mayor al saldo se rechaza", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 4, costo_total_cent: 600_000,
    });
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 800_000,
      pago: "abono", abono_cent: 300_000,
    });
    await db.query(`select registrar_pago($1, 200000, '2027-01-10')`, [v]);
    expect(await valor(db, `select saldo_cent::int from v_cuentas_por_cobrar where venta_id = $1`, [v])).toBe(300_000);
    await expect(db.query(`select registrar_pago($1, 400000, '2027-01-12')`, [v])).rejects.toThrow(/excede el saldo/);
    await db.query(`select registrar_pago($1, 300000, '2027-01-12')`, [v]);
    expect(await valor(db, `select count(*)::int from v_cuentas_por_cobrar`)).toBe(0);
  });
});

describe("9. Recuperación de inversión", () => {
  test("inversión $100,000 y ventas $120,000 → 120%", async () => {
    await casoBase();
    const r = await resumen(db, ...ENERO);
    expect(r.inversion_cent).toBe(10_000_000);
    expect(r.ventas_cent).toBe(12_000_000);
    expect(r.recuperacion_pct).toBe(120);
  });

  test("con inversión $0 la recuperación no aplica (no se divide entre cero)", async () => {
    const r = await resumen(db, ...ENERO);
    expect(r.recuperacion_pct).toBeNull();
    expect(r.margen_pct).toBeNull();
  });
});

describe("10. Resultado global", () => {
  test("caso base → $20,000; con una venta extra de $2,500 → $22,500", async () => {
    const { boletos } = await casoBase();
    expect((await resumen(db, ...ENERO)).resultado_cent).toBe(2_000_000);
    expect(await valor(db, `select costo_inventario_sin_vender()::int`)).toBe(2_500_000);

    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-02",
      boleto_ids: [boletos[30].id], total_neto_cent: 250_000, pago: "completo",
    });
    const r = await resumen(db, ...ENERO);
    expect(r.inversion_cent).toBe(10_000_000); // el costo del boleto ya estaba en la inversión
    expect(r.ventas_cent).toBe(12_250_000);
    expect(r.resultado_cent).toBe(2_250_000);
    expect(r.recuperacion_pct).toBe(122.5);
  });

  test("conciliación: margen realizado − costo del inventario sin vender = resultado global", async () => {
    await casoBase();
    const realizado = await valor<number>(db, `select margen_realizado('2027-01-01', '2027-01-31')::int`);
    const sinVender = await valor<number>(db, `select costo_inventario_sin_vender()::int`);
    expect(realizado).toBe(4_500_000);
    expect(realizado - sinVender).toBe((await resumen(db, ...ENERO)).resultado_cent);
  });
});

describe("11. Margen sobre ventas", () => {
  test("caso base → 16.67%; con la venta extra → 18.37%", async () => {
    const { boletos } = await casoBase();
    expect((await resumen(db, ...ENERO)).margen_pct).toBe(16.67);
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-02",
      boleto_ids: [boletos[30].id], total_neto_cent: 250_000, pago: "completo",
    });
    expect((await resumen(db, ...ENERO)).margen_pct).toBe(18.37);
  });
});

describe("12. Promedio diario", () => {
  test("resultado acumulado de $100,000 al 20 de enero → $5,000 diarios", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-05",
      seccion: "PB", fila: "1", cantidad: 10, costo_total_cent: 10_000_000,
    });
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-10",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 20_000_000, pago: "completo",
    });
    const r = await resumen(db, "2027-01-01", "2027-01-20");
    expect(r.resultado_cent).toBe(10_000_000);
    expect(r.dias).toBe(20);
    expect(r.promedio_diario_cent).toBe(500_000);
  });

  test("una operación capturada días después recalcula el promedio histórico", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-05",
      seccion: "PB", fila: "1", cantidad: 2, costo_total_cent: 200_000,
    });
    const antes = (await resumen(db, "2027-01-01", "2027-01-10")).promedio_diario_cent;
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-06",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 400_000, pago: "completo",
    });
    expect(antes).toBe(-20_000);
    expect((await resumen(db, "2027-01-01", "2027-01-10")).promedio_diario_cent).toBe(20_000);
  });
});

describe("13. Migración estadística 2026 → 2027", () => {
  test("compras del 9, 20 y 30 de diciembre de 2026 cuentan el 1 de enero de 2027; la del 3 de enero se queda", async () => {
    for (const [fecha, fila] of [["2026-12-09", "1"], ["2026-12-20", "2"], ["2026-12-30", "3"], ["2027-01-03", "4"]]) {
      await compra(db, {
        funcion_id: funcion, plataforma_id: tm, fecha_real: fecha,
        seccion: "PB", fila, cantidad: 1, costo_total_cent: 100_000,
      });
    }
    const filas = await db.query<{ fecha_real: string; fecha_estadistica: string; es_apertura: boolean }>(
      `select fecha_real::text, fecha_estadistica::text, es_apertura from compras order by fecha_real`);
    expect(filas.rows).toEqual([
      { fecha_real: "2026-12-09", fecha_estadistica: "2027-01-01", es_apertura: true },
      { fecha_real: "2026-12-20", fecha_estadistica: "2027-01-01", es_apertura: true },
      { fecha_real: "2026-12-30", fecha_estadistica: "2027-01-01", es_apertura: true },
      { fecha_real: "2027-01-03", fecha_estadistica: "2027-01-03", es_apertura: false },
    ]);
    // Por fecha real, diciembre conserva sus compras; por fecha estadística, queda vacío.
    expect((await resumen(db, "2026-12-01", "2026-12-31", true)).inversion_cent).toBe(300_000);
    expect((await resumen(db, "2026-12-01", "2026-12-31")).inversion_cent).toBe(0);
  });

  test("arranque: resultado $20,000 de diciembre → $20,000 diarios al 1 de enero y $10,000 al 2", async () => {
    await casoBase("2026-12-15", "2026-12-28");
    const serie = await db.query<{ fecha: string; promedio: number; acumulado: number }>(
      `select fecha::text, promedio_diario_cent::float8 as promedio, resultado_acumulado_cent::int as acumulado
       from serie_diaria('2027-01-01', '2027-01-02')`);
    expect(serie.rows).toEqual([
      { fecha: "2027-01-01", promedio: 2_000_000, acumulado: 2_000_000 },
      { fecha: "2027-01-02", promedio: 1_000_000, acumulado: 2_000_000 },
    ]);
  });
});

describe("14. Cancelaciones y devoluciones", () => {
  test("anular una venta de $5,000 baja las ventas en $5,000 y regresa sus boletos a disponible", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 2, costo_total_cent: 300_000,
    });
    const ids = (await boletosDe(db, c)).map((b) => b.id);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: ids, total_neto_cent: 500_000, pago: "completo",
    });
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(500_000);
    await db.query(`select anular_venta($1, 'El cliente se arrepintió')`, [v]);
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(0);
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'disponible'`, [ids])).toBe(2);
    expect(await valor(db, `select count(*)::int from ajustes where tipo = 'anulacion'`)).toBe(1);
    // Los boletos se pueden volver a vender.
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-06",
      boleto_ids: ids, total_neto_cent: 450_000, pago: "completo",
    });
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(450_000);
  });

  test("un reembolso del 80% sobre una compra de $10,000 registra $2,000 de pérdida", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "PB", fila: "1", cantidad: 4, costo_total_cent: 1_000_000,
    });
    await db.query(`select anular_compra($1, 'Evento cancelado')`, [c]);
    await db.query(`select registrar_perdida('compras', $1, 200000, '2027-01-15', 'Reembolso parcial del 80%')`, [c]);
    const r = await resumen(db, ...ENERO);
    expect(r.inversion_cent).toBe(0);
    expect(r.gastos_cent).toBe(200_000);
    expect(r.resultado_cent).toBe(-200_000);
  });

  test("las operaciones financieras no se pueden borrar", async () => {
    await casoBase();
    await expect(db.query(`delete from compras`)).rejects.toThrow(/anúlalas/);
    await expect(db.query(`delete from ventas`)).rejects.toThrow(/anúlalas/);
  });
});

describe("15. Conciliación de costos", () => {
  test("la suma de costos por boleto es igual al costo total de cada compra", async () => {
    for (const [total, n] of [[1_000_000, 6], [999_999, 7], [100, 3], [12_345_678, 11]]) {
      await compra(db, {
        funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
        seccion: "PB", fila: String(n), cantidad: n, costo_total_cent: total, gastos_directos_cent: 1,
      });
    }
    const descuadres = await valor<number>(db, `
      select count(*)::int from compras c
      where c.costo_total_cent + c.gastos_directos_cent <> (select sum(costo_cent) from boletos b where b.compra_id = c.id)`);
    expect(descuadres).toBe(0);
  });
});

describe("16. Prevención de doble contabilización", () => {
  test("vender un boleto no vuelve a descontar su costo", async () => {
    const { boletos } = await casoBase();
    const antes = (await resumen(db, ...ENERO)).inversion_cent;
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-03",
      boleto_ids: [boletos[31].id], total_neto_cent: 1, pago: "completo",
    });
    expect((await resumen(db, ...ENERO)).inversion_cent).toBe(antes);
  });

  test("una recarga cuenta como gasto una sola vez", async () => {
    const linea = await valor<string>(db, `insert into lineas (numero, compania) values ('8100000000', 'Telcel') returning id`);
    await db.query(`select registrar_recarga($1, 10000, '2027-01-05')`, [linea]);
    await expect(db.query(`select registrar_recarga($1, 10000, '2027-01-05')`, [linea])).rejects.toThrow(/gastos_recarga_unica/);
    expect((await resumen(db, ...ENERO)).gastos_cent).toBe(10_000);
    expect(await valor(db, `select proxima_recarga::text from lineas where id = $1`, [linea])).toBe("2027-02-04");
  });

  test("las ventas por conseguir sin boletos no suman, y al asignar no se duplican", async () => {
    const v = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify({
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      compromisos: [{ zona: "PB", cantidad: 1, precio_unitario_cent: 300_000 }],
    })]);
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-06",
      seccion: "PB", fila: "9", cantidad: 1, costo_total_cent: 200_000,
    });
    const k = await valor<string>(db, `select id from venta_compromisos where venta_id = $1`, [v]);
    await db.query(`select asignar_boletos($1, $2::uuid[])`, [k, (await boletosDe(db, c)).map((b) => b.id)]);
    const r = await resumen(db, ...ENERO);
    expect([r.inversion_cent, r.ventas_cent, r.resultado_cent]).toEqual([200_000, 300_000, 100_000]);
  });
});

describe("Búsqueda y entregas", () => {
  test("\"bad bunny mty\" encuentra Bad Bunny Monterrey", async () => {
    await crearFuncion(db, "Coldplay Ciudad de México");
    const r = await db.query<{ nombre: string }>(`select nombre from buscar_eventos('bad bunny mty')`);
    expect(r.rows[0].nombre).toBe("Bad Bunny Monterrey");
  });

  test("una venta queda pendiente de entrega hasta marcarla, con entrega parcial", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 3, costo_total_cent: 300_000,
    });
    const ids = (await boletosDe(db, c)).map((b) => b.id);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: ids, total_neto_cent: 600_000, pago: "completo",
    });
    expect(await valor(db, `select boletos_por_entregar from v_por_entregar where venta_id = $1`, [v])).toBe(3);
    expect(await valor(db, `select marcar_entrega($1, $2::uuid[])`, [v, ids.slice(0, 2)])).toBe("parcial");
    expect(await valor(db, `select marcar_entrega($1)`, [v])).toBe("entregada");
    expect(await valor(db, `select count(*)::int from v_por_entregar`)).toBe(0);
  });
});

describe("Corregir compras", () => {
  test("agregar la orden después y corregir el costo vuelve a repartirlo al centavo", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 3, costo_total_cent: 300_000,
    });
    await db.query(`select editar_compra($1, $2::jsonb)`, [c, JSON.stringify({ folio_externo: "40-45406/MXC" })]);
    expect(await valor(db, `select folio_externo from compras where id = $1`, [c])).toBe("40-45406/MXC");
    expect(await valor(db, `select count(*)::int from ajustes`)).toBe(0); // sin cambio de costo, sin ajuste

    await db.query(`select editar_compra($1, $2::jsonb)`, [c, JSON.stringify({ costo_total_cent: 310_000 })]);
    const boletos = await boletosDe(db, c);
    expect(boletos.map((b) => b.costo_cent)).toEqual([103_334, 103_333, 103_333]);
    expect((await resumen(db, ...ENERO)).inversion_cent).toBe(310_000);
    expect(await uno(db, `select tipo, monto_cent::int as monto from ajustes`)).toEqual({ tipo: "ajuste_costo", monto: 10_000 });
  });

  test("cambiar la fecha real mueve la fecha estadística", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "PB", fila: "1", cantidad: 1, costo_total_cent: 100_000,
    });
    await db.query(`select editar_compra($1, $2::jsonb)`, [c, JSON.stringify({ fecha_real: "2026-12-20" })]);
    expect(await uno(db, `select fecha_estadistica::text as f, es_apertura from compras where id = $1`, [c]))
      .toEqual({ f: "2027-01-01", es_apertura: true });
  });
});

describe("Ventas por plataforma", () => {
  test("guarda la orden de venta y los datos del comprador (teléfono en Boletomóvil)", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 2, costo_total_cent: 300_000,
    });
    const bm = await plataforma(db, "Boletomóvil");
    const v = await venta(db, {
      funcion_id: funcion, canal: "plataforma", plataforma_id: bm, fecha_real: "2027-01-05",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 500_000, pago: "completo",
      folio_externo: "BM-998877", comprador_nombre: " Ana López ", comprador_telefono: "8112345678",
    });
    expect(await uno(db, `select folio_externo, comprador_nombre, comprador_correo, comprador_telefono from ventas where id = $1`, [v]))
      .toEqual({ folio_externo: "BM-998877", comprador_nombre: "Ana López", comprador_correo: null, comprador_telefono: "8112345678" });
  });
});

describe("Corregir y anular ventas", () => {
  async function ventaDe3() {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "NA18", fila: "15", asiento_desde: 1, asiento_hasta: 5, costo_total_cent: 500_000,
    });
    const bs = await boletosDe(db, c);
    const v = await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: bs.slice(0, 3).map((b) => b.id), total_neto_cent: 600_000, pago: "abono", abono_cent: 200_000,
    });
    return { v, bs };
  }

  test("corregir precio y datos reparte al centavo y no permite bajar de lo cobrado", async () => {
    const { v } = await ventaDe3();
    await db.query(`select editar_venta($1, $2::jsonb)`, [v, JSON.stringify({ total_neto_cent: 700_000, folio_externo: "ORD-1", comprador_nombre: "Ana" })]);
    expect(await uno(db, `select total_neto_cent::int as t, folio_externo, comprador_nombre from ventas where id = $1`, [v]))
      .toEqual({ t: 700_000, folio_externo: "ORD-1", comprador_nombre: "Ana" });
    expect(await valor(db, `select sum(precio_asignado_cent)::int from venta_boletos where venta_id = $1 and activo`, [v])).toBe(700_000);
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(700_000);
    await expect(db.query(`select editar_venta($1, $2::jsonb)`, [v, JSON.stringify({ total_neto_cent: 100_000 })]))
      .rejects.toThrow(/menor a lo ya cobrado/);
  });

  test("cambiar un asiento por otro: el quitado vuelve a disponible y el total se reparte", async () => {
    const { v, bs } = await ventaDe3();
    await db.query(`select cambiar_boletos_venta($1, $2::uuid[], $3::uuid[], 600000, 'Cambio de asiento')`, [v, [bs[0].id], [bs[3].id]]);
    expect(await valor(db, `select estado from boletos where id = $1`, [bs[0].id])).toBe("disponible");
    expect(await valor(db, `select estado from boletos where id = $1`, [bs[3].id])).toBe("vendido");
    expect(await valor(db, `select count(*)::int from venta_boletos where venta_id = $1 and activo`, [v])).toBe(3);
    expect(await valor(db, `select sum(precio_asignado_cent)::int from venta_boletos where venta_id = $1 and activo`, [v])).toBe(600_000);
    expect(await valor(db, `select tipo from ajustes where registro_id = $1`, [v])).toBe("sustitucion");
  });

  test("quitar un boleto baja el total; no se puede dejar la venta sin boletos", async () => {
    const { v, bs } = await ventaDe3();
    await db.query(`select cambiar_boletos_venta($1, $2::uuid[], null, 400000)`, [v, [bs[2].id]]);
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(400_000);
    await expect(db.query(`select cambiar_boletos_venta($1, $2::uuid[], null, 200000)`, [v, [bs[0].id, bs[1].id]]))
      .rejects.toThrow(/sin boletos/);
  });

  test("anular la venta regresa sus boletos y la saca de las ventas", async () => {
    const { v, bs } = await ventaDe3();
    await db.query(`select anular_venta($1, 'Se cayó la venta')`, [v]);
    expect((await resumen(db, ...ENERO)).ventas_cent).toBe(0);
    expect(await valor(db, `select count(*)::int from boletos where id = any($1) and estado = 'disponible'`, [bs.map((b) => b.id)])).toBe(5);
  });
});

describe("Fase 2 · gastos y contactos", () => {
  test("un gasto administrativo resta del resultado y al anularlo deja de restar", async () => {
    const g = await valor<string>(db, `select registrar_gasto($1::jsonb)`, [JSON.stringify({ tipo: "administrativo", descripcion: "Papelería", monto_cent: 35_000, fecha_real: "2027-01-08" })]);
    expect((await resumen(db, ...ENERO)).gastos_cent).toBe(35_000);
    await db.query(`select anular_gasto($1, 'Capturado dos veces')`, [g]);
    expect((await resumen(db, ...ENERO)).gastos_cent).toBe(0);
    await expect(db.query(`select registrar_gasto($1::jsonb)`, [JSON.stringify({ tipo: "comision", monto_cent: 1 })])).rejects.toThrow(/no válido/);
  });

  test("el resumen del contacto muestra ventas y saldo", async () => {
    const c = await compra(db, {
      funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-03",
      seccion: "PB", fila: "1", cantidad: 2, costo_total_cent: 200_000,
    });
    await venta(db, {
      funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-05",
      boleto_ids: (await boletosDe(db, c)).map((b) => b.id), total_neto_cent: 500_000, pago: "abono", abono_cent: 100_000,
    });
    expect(await uno(db, `select ventas, ventas_cent::int as total, saldo_cent::int as saldo from v_contactos_resumen where id = $1`, [cliente]))
      .toEqual({ ventas: 1, total: 500_000, saldo: 400_000 });
  });
});

describe("Fase 2 · cuentas y tarjetas", () => {
  test("probar una cuenta guarda el historial y el resumen cuenta sus boletos", async () => {
    const correo = await valor<string>(db, `insert into correos (email) values ('a@x.com') returning id`);
    const cuenta = await valor<string>(db, `insert into cuentas_plataforma (plataforma_id, correo_id) values ($1, $2) returning id`, [tm, correo]);
    await compra(db, {
      funcion_id: funcion, plataforma_id: tm, cuenta_id: cuenta, fecha_real: "2027-01-03",
      seccion: "PB", fila: "1", cantidad: 3, costo_total_cent: 300_000,
    });
    await db.query(`update cuentas_plataforma set estado_codigos = 'no_recibe', ultima_prueba = '2027-01-04' where id = $1`, [cuenta]);
    expect(await uno(db, `select estado_codigos, fecha::text from cuenta_incidencias where cuenta_id = $1`, [cuenta]))
      .toEqual({ estado_codigos: "no_recibe", fecha: "2027-01-04" });
    expect(await uno(db, `select correo, disponibles, compras from v_cuentas_resumen where id = $1`, [cuenta]))
      .toEqual({ correo: "a@x.com", disponibles: 3, compras: 1 });
  });

  test("marcar pagada una tarjeta no cambia la inversión ni los gastos", async () => {
    const t = await valor<string>(db, `insert into tarjetas (banco, alias, ultimos_4, dia_corte, dia_limite) values ('BBVA', 'Oro', '1234', 15, 5) returning id`);
    await compra(db, {
      funcion_id: funcion, plataforma_id: tm, tarjeta_id: t, fecha_real: "2027-01-03",
      seccion: "PB", fila: "2", cantidad: 1, costo_total_cent: 100_000,
    });
    const antes = await resumen(db, ...ENERO);
    await db.query(`insert into tarjeta_pagos (tarjeta_id, fecha_corte, monto_cent, pagado_en) values ($1, '2027-01-15', 100000, '2027-01-20')`, [t]);
    const despues = await resumen(db, ...ENERO);
    expect([despues.inversion_cent, despues.gastos_cent]).toEqual([antes.inversion_cent, antes.gastos_cent]);
  });
});

describe("Teléfonos de cuentas", () => {
  test("un teléfono no se repite en la misma plataforma, pero sí en otra", async () => {
    const linea = await valor<string>(db, `insert into lineas (numero) values ('8111111111') returning id`);
    const sb = await plataforma(db, "Superboletos");
    await db.query(`insert into cuentas_plataforma (plataforma_id, linea_id, identificador) values ($1, $2, 'uno')`, [tm, linea]);
    await expect(db.query(`insert into cuentas_plataforma (plataforma_id, linea_id, identificador) values ($1, $2, 'dos')`, [tm, linea]))
      .rejects.toThrow(/cuentas_linea_unica_por_plataforma/);
    await db.query(`insert into cuentas_plataforma (plataforma_id, linea_id, identificador) values ($1, $2, 'tres')`, [sb, linea]);
    expect(await valor(db, `select count(*)::int from cuentas_plataforma where linea_id = $1`, [linea])).toBe(2);
  });
});

describe("Fase 3 · reportes", () => {
  test("rentabilidad por evento cuadra con el resultado global", async () => {
    await casoBase();
    expect(await uno(db, `select inversion_cent::int as i, ventas_cent::int as v, costo_sin_vender_cent::int as s, resultado_cent::int as r from v_rentabilidad_evento`))
      .toEqual({ i: 10_000_000, v: 12_000_000, s: 2_500_000, r: 2_000_000 });
    expect((await resumen(db, ...ENERO)).resultado_cent).toBe(2_000_000);
  });
});

describe("Fase 3 · usuarios", () => {
  async function usuario(email: string): Promise<string> {
    return valor<string>(db, `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('nombre', $1::text)) returning id`, [email]);
  }
  async function como(id: string, sql: string, params: unknown[] = []) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id]);
    try { return await db.query(sql, params); } finally {
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  test("el admin aprueba y cambia roles; nadie se cambia a sí mismo; siempre queda un admin", async () => {
    const admin = await usuario("admin@x.com");
    const otro = await usuario("otro@x.com");
    const lista = await como(admin, `select * from listar_usuarios()`);
    expect(lista.rows).toHaveLength(2);
    expect(lista.rows.find((r) => (r as { usuario_id: string }).usuario_id === otro)).toMatchObject({ activo: false, rol: "consulta", correo: "otro@x.com" });

    await como(admin, `select actualizar_usuario($1::uuid, 'ventas', true)`, [otro]);
    expect(await valor(db, `select rol || ':' || activo from perfiles where usuario_id = $1`, [otro])).toBe("ventas:true");

    await expect(como(admin, `select actualizar_usuario($1::uuid, 'consulta', false)`, [admin])).rejects.toThrow(/propio/);
    await expect(como(otro, `select * from listar_usuarios()`)).rejects.toThrow(/administrador/);
    await expect(como(otro, `select actualizar_usuario($1::uuid, 'consulta', true)`, [admin])).rejects.toThrow(/administrador/);

    // Segundo admin quita al primero: permitido porque queda uno activo.
    await como(admin, `select actualizar_usuario($1::uuid, 'administrador', true)`, [otro]);
    await como(otro, `select actualizar_usuario($1::uuid, 'consulta', true)`, [admin]);
    expect(await valor(db, `select count(*)::int from perfiles where rol = 'administrador' and activo`)).toBe(1);
  });
});

describe("Fase 3 · importar compras", () => {
  async function comoAdmin<T>(sql: string, params: unknown[] = []): Promise<T> {
    const id = (await db.query<{ id: string }>(`select id from auth.users where email = 'imp@x.com'`)).rows[0]?.id
      ?? await valor<string>(db, `insert into auth.users (email) values ('imp@x.com') returning id`);
    await db.query(`update perfiles set rol = 'administrador', activo = true where usuario_id = $1::uuid`, [id]);
    await db.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [id]);
    try { return (await db.query(sql, params)).rows[0] as T; } finally {
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }
  const filas = [
    { evento: "Luis Miguel", recinto: "Estadio Nuevo", fecha_funcion: "2027-03-01T21:00", fecha_compra: "2026-11-20",
      plataforma: "ticketmaster", folio: "A-1", correo: "Uno@Correo.com", seccion: "PB", fila: "3", asientos: ["1", "2"], costo_total_cent: 500_000 },
    { evento: "luis miguel", recinto: "estadio nuevo", fecha_funcion: "2027-03-01T21:00", fecha_compra: "2026-11-20",
      plataforma: "Ticketmaster", folio: "A-2", seccion: "PB", fila: "3", asientos: ["2", "3"], costo_total_cent: 500_000 },
    { evento: "Otro", recinto: "Estadio Nuevo", fecha_funcion: "2027-03-02T21:00", fecha_compra: "2026-11-20",
      plataforma: "Ticketmaster", folio: "A-1", cantidad: 2, costo_total_cent: 100 },
    { evento: "Otro", recinto: "Estadio Nuevo", fecha_funcion: "2027-03-02T21:00", fecha_compra: "2026-11-20",
      plataforma: "Plataforma Inventada", cantidad: 2, costo_total_cent: 100 },
    { evento: "Otro", recinto: "Estadio Nuevo", fecha_funcion: "2027-03-02T21:00", fecha_compra: "2026-11-21",
      plataforma: "Superboletos", cantidad: 4, costo_total_cent: 1_000 },
  ];

  test("vista previa no escribe; aplicar importa solo lo válido y no duplica al repetir", async () => {
    const antes = await valor<number>(db, `select count(*)::int from compras`);
    const previa = (await comoAdmin<{ r: { estado: string; mensaje?: string }[] }>(`select importar_compras($1::jsonb, false) r`, [JSON.stringify(filas)])).r;
    expect(previa.map((x) => x.estado)).toEqual(["nueva", "duplicada", "duplicada", "error", "nueva"]);
    expect(previa[0].mensaje).toMatch(/recinto Estadio Nuevo/);
    expect(previa[3].mensaje).toMatch(/no existe/);
    expect(await valor<number>(db, `select count(*)::int from compras`)).toBe(antes);
    expect(await valor<number>(db, `select count(*)::int from recintos where nombre = 'Estadio Nuevo'`)).toBe(0);

    const hecho = (await comoAdmin<{ r: { estado: string; folio?: string }[] }>(`select importar_compras($1::jsonb, true) r`, [JSON.stringify(filas)])).r;
    expect(hecho.map((x) => x.estado)).toEqual(["importada", "duplicada", "duplicada", "error", "importada"]);
    expect(await valor<number>(db, `select count(*)::int from compras`)).toBe(antes + 2);
    expect(await valor<number>(db, `select count(*)::int from eventos where nombre in ('Luis Miguel', 'Otro')`)).toBe(2);
    expect(await valor<boolean>(db, `select es_apertura from compras where folio_externo = 'A-1'`)).toBe(true);
    expect(await valor<string>(db, `select c.email from compras co join cuentas_plataforma cp on cp.id = co.cuenta_id join correos c on c.id = cp.correo_id where co.folio_externo = 'A-1'`)).toBe("uno@correo.com");

    const otraVez = (await comoAdmin<{ r: { estado: string }[] }>(`select importar_compras($1::jsonb, true) r`, [JSON.stringify([filas[0]])])).r;
    expect(otraVez[0].estado).toBe("duplicada");
  });
});

describe("Fase 3 · avisos", () => {
  const AHORA = "2027-02-10T16:00:00Z"; // 10:00 en Monterrey
  const avisos = async () =>
    (await db.query<{ clave: string; titulo: string; cuerpo: string; roles: string[] }>(`select * from avisos_pendientes($1::timestamptz)`, [AHORA])).rows;

  test("apartados por vencer y vencidos, cobros, recargas y tarjetas", async () => {
    expect(await avisos()).toEqual([]);
    const t = await valor<string>(db, `insert into tarjetas (banco, alias, ultimos_4, dia_corte, dia_limite) values ('BBVA', 'Azul', '1234', 25, 15) returning id`);
    const c = await compra(db, { funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-20", cantidad: 6, costo_total_cent: 600_000, tarjeta_id: t });
    const b = await boletosDe(db, c);
    await db.query(`select apartar(array[$1::uuid], 60, $2::uuid, $3::timestamptz)`, [b[0].id, cliente, AHORA]);
    await db.query(`select apartar(array[$1::uuid], 10, null, $2::timestamptz - interval '1 hour')`, [b[1].id, AHORA]);
    await venta(db, { funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-02-01",
      boleto_ids: [b[2].id], total_neto_cent: 200_000, pago: "credito", vence_cobro: "2027-02-05" });
    await db.query(`insert into lineas (numero, proxima_recarga) values ('8110000000', '2027-02-11')`);

    const r = await avisos();
    const por = (p: string) => r.find((x) => x.clave.startsWith(p));
    expect(por("apartado-vence")?.cuerpo).toMatch(/1 boleto de .* vence a las 11:00/);
    expect(por("apartado-revision")?.cuerpo).toMatch(/ya venció/);
    expect(por("cobros")?.cuerpo).toMatch(/1 venta por cobrar \(\$2,000.00\), 1 vencida/);
    expect(por("recargas")?.cuerpo).toMatch(/8110000000 se recarga mañana/);
    // Corte 25/01, pago 15/02: faltan 5 días, todavía no avisa.
    expect(por("tarjeta")).toBeUndefined();
    const despues = (await db.query<{ clave: string; cuerpo: string }>(`select * from avisos_pendientes('2027-02-13T16:00:00Z')`)).rows;
    expect(despues.find((x) => x.clave.startsWith("tarjeta"))?.cuerpo).toMatch(/Azul ·1234: \$6,000.00 vence el 15\/02/);
    await db.query(`insert into tarjeta_pagos (tarjeta_id, fecha_corte, monto_cent, pagado_en) values ($1, '2027-01-25', 600000, '2027-02-12')`, [t]);
    expect((await db.query(`select * from avisos_pendientes('2027-02-13T16:00:00Z') where clave like 'tarjeta%'`)).rows).toHaveLength(0);
    // De noche solo apartados.
    const noche = (await db.query<{ clave: string }>(`select * from avisos_pendientes('2027-02-11T08:00:00Z')`)).rows;
    expect(noche).toEqual([]);
  });

  test("fechas de tarjeta igual que en la app", async () => {
    expect(await valor(db, `select corte_de('2027-01-31', 30)::text`)).toBe("2027-02-28");
    expect(await valor(db, `select corte_de('2027-01-20', 25)::text`)).toBe("2027-01-25");
    expect(await valor(db, `select pago_de('2027-01-25', 15)::text`)).toBe("2027-02-15");
    expect(await valor(db, `select pago_de('2027-01-05', 25)::text`)).toBe("2027-01-25");
  });
});

describe("Fase 3 · auditoría", () => {
  test("agrupa por operación, muestra solo lo que cambió y no se puede borrar", async () => {
    const admin = await valor<string>(db, `insert into auth.users (email, raw_user_meta_data) values ('aud@x.com', '{"nombre":"Cris"}') returning id`);
    await db.query(`update perfiles set rol = 'administrador', activo = true where usuario_id = $1::uuid`, [admin]);
    await db.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [admin]);
    try {
      await db.query("begin");
      const c = await compra(db, { funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-05", cantidad: 3, costo_total_cent: 30_000 });
      await db.query("commit");
      await db.query(`update compras set notas = 'nota nueva' where id = $1`, [c]);
      await db.query(`update compras set notas = 'nota nueva' where id = $1`, [c]); // sin cambio real: no se registra

      const r = (await db.query<{ b: { nombre: string; cambios: { tabla: string; accion: string; folio: string; campos?: Record<string, unknown[]> }[] }[] }>(
        `select bitacora(p_registro => $1::uuid) b`, [c])).rows[0].b;
      expect(r).toHaveLength(2);
      expect(r[0].nombre).toBe("Cris");
      expect(r[0].cambios).toHaveLength(1);
      expect(r[0].cambios[0].campos).toEqual({ notas: [null, "nota nueva"] });
      const alta = r[1].cambios;
      expect(alta.filter((x) => x.tabla === "boletos")).toHaveLength(3);
      expect(alta.find((x) => x.tabla === "compras")?.accion).toBe("INSERT");
      expect(alta.every((x) => x.folio?.startsWith("C-"))).toBe(true);

      const porTexto = (await db.query<{ b: unknown[] }>(`select bitacora(p_buscar => 'nota nueva') b`)).rows[0].b;
      expect(porTexto).toHaveLength(1);
      await expect(db.query(`delete from audit_log`)).rejects.toThrow(/no se puede/);
      await expect(db.query(`update audit_log set accion = 'x'`)).rejects.toThrow(/no se puede/);
    } finally {
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
    await expect(db.query(`select bitacora()`)).rejects.toThrow(/administrador/);
  });
});

describe("Eventos duplicados", () => {
  test("juntar mueve fechas y operaciones, y deja el nombre como alias", async () => {
    const admin = await valor<string>(db, `insert into auth.users (email) values ('fus@x.com') returning id`);
    await db.query(`update perfiles set rol = 'administrador', activo = true where usuario_id = $1::uuid`, [admin]);
    const recinto = await valor<string>(db, `select recinto_id from eventos e join funciones f on f.evento_id = e.id where f.id = $1`, [funcion]);
    const a = await valor<string>(db, `insert into eventos (nombre, recinto_id) values ('Backstreet Boys', $1) returning id`, [recinto]);
    const b = await valor<string>(db, `insert into eventos (nombre, recinto_id) values ('BSB', $1) returning id`, [recinto]);
    const fa1 = await valor<string>(db, `insert into funciones (evento_id, fecha_hora) values ($1, '2027-04-10 03:00Z') returning id`, [a]);
    const fb1 = await valor<string>(db, `insert into funciones (evento_id, fecha_hora) values ($1, '2027-04-10 03:00Z') returning id`, [b]);
    const fb2 = await valor<string>(db, `insert into funciones (evento_id, fecha_hora) values ($1, '2027-04-11 03:00Z') returning id`, [b]);
    await compra(db, { funcion_id: fa1, plataforma_id: tm, fecha_real: "2027-01-05", asientos: ["1", "2"], seccion: "A", costo_total_cent: 100 });
    const cb = await compra(db, { funcion_id: fb1, plataforma_id: tm, fecha_real: "2027-01-05", asientos: ["3"], seccion: "A", costo_total_cent: 100 });

    await db.query(`select set_config('request.jwt.claim.sub', $1::text, false)`, [admin]);
    try {
      expect(await valor(db, `select fusionar_eventos($1::uuid, $2::uuid)`, [b, a])).toBe(2);
    } finally { await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }

    expect(await valor(db, `select count(*)::int from eventos where id = $1`, [b])).toBe(0);
    expect(await valor(db, `select count(*)::int from funciones where evento_id = $1`, [a])).toBe(2);
    expect(await valor(db, `select funcion_id from compras where id = $1`, [cb])).toBe(fa1);
    expect(await valor(db, `select count(*)::int from boletos where funcion_id = $1`, [fa1])).toBe(3);
    expect(await valor(db, `select evento_id from funciones where id = $1`, [fb2])).toBe(a);
    expect(await valor(db, `select alias from eventos where id = $1`, [a])).toEqual(["BSB"]);
  });
});

describe("Entregas", () => {
  test("marcar guarda la fecha y deshacer regresa a por entregar (todo o algunos)", async () => {
    const c = await compra(db, { funcion_id: funcion, plataforma_id: tm, fecha_real: "2027-01-05", cantidad: 3, costo_total_cent: 30_000 });
    const b = await boletosDe(db, c);
    const v = await venta(db, { funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-06",
      boleto_ids: b.map((x: { id: string }) => x.id), total_neto_cent: 60_000 });
    expect(await valor(db, `select marcar_entrega($1)`, [v])).toBe("entregada");
    expect(await valor(db, `select count(*)::int from venta_boletos where venta_id = $1 and entregado_en is not null`, [v])).toBe(3);
    expect(await valor(db, `select deshacer_entrega($1, array[$2::uuid])`, [v, b[0].id])).toBe("parcial");
    expect(await valor(db, `select deshacer_entrega($1)`, [v])).toBe("pendiente");
    expect(await valor(db, `select count(*)::int from v_por_entregar where venta_id = $1`, [v])).toBe(1);
  });
});

describe("Cobro por venta", () => {
  const cobrar = async (v: string) => valor<number>(db, `select count(*)::int from v_cuentas_por_cobrar where venta_id = $1`, [v]);
  test("venta sin boletos pagada completa no queda por cobrar; a crédito sí; se puede desmarcar", async () => {
    const base = { funcion_id: funcion, canal: "directa", contacto_id: cliente, fecha_real: "2027-01-06",
      compromisos: [{ zona: "GNP 1", cantidad: 2, precio_unitario_cent: 150_000 }] };
    const pagada = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify(base)]);
    expect(await cobrar(pagada)).toBe(0);
    const credito = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify({ ...base, pago: "credito" })]);
    expect(await cobrar(credito)).toBe(1);
    const abono = await valor<string>(db, `select registrar_venta_por_conseguir($1::jsonb)`, [JSON.stringify({ ...base, pago: "abono", abono_cent: 100_000 })]);
    expect(await valor(db, `select saldo_cent::int from v_cuentas_por_cobrar where venta_id = $1`, [abono])).toBe(200_000);

    expect(await valor(db, `select marcar_no_cobrada($1)`, [pagada])).toBe(1);
    expect(await cobrar(pagada)).toBe(1);
    await db.query(`select registrar_pago($1, 300000)`, [pagada]);
    expect(await cobrar(pagada)).toBe(0);
  });
});
