import { describe, expect, test } from "vitest";
import { interpretarHojaCompras, leerFecha, leerHora } from "../src/lib/importar";

describe("Lectura de la plantilla de compras", () => {
  test("fechas y horas en los formatos que salen de Excel o se escriben a mano", () => {
    expect(leerFecha("15/03/2027")).toBe("2027-03-15");
    expect(leerFecha("1/3/27")).toBe("2027-03-01");
    expect(leerFecha(new Date("2027-03-15T00:00:00Z"))).toBe("2027-03-15");
    expect(leerFecha(46461)).toBe("2027-03-15");
    expect(leerFecha("31/31/2027")).toBeNull();
    expect(leerHora("21:00")).toBe("21:00");
    expect(leerHora("9:30 pm")).toBe("21:30");
    expect(leerHora(0.875)).toBe("21:00");
    expect(leerHora(new Date("1899-12-30T20:30:00Z"))).toBe("20:30");
  });

  test("interpreta filas, encabezados con otros nombres y reporta errores por fila", () => {
    const { leidas, faltan } = interpretarHojaCompras([
      ["Artista", "Lugar", "Fecha del evento", "Hora", "Fecha de compra", "Plataforma", "Orden", "Email", "Zona", "Fila", "Asientos", "Cantidad", "Costo total"],
      ["Luis Miguel", "Estadio GNP", "15/03/2027", "21:00", "20/11/2026", "Ticketmaster", "40-1", "a@b.com", "GNP 1", "12", "5-8", "", "$12,000.50"],
      ["Otro", "Arena", "16/03/2027", "", "21/11/2026", "Superboletos", "", "", "", "", "", 2, 3000],
      ["", "", "", "", "", "", "", "", "", "", "", "", ""],
      ["Malo", "Arena", "16/03/2027", "", "21/11/2026", "Superboletos", "", "", "", "", "5-7", 2, 3000],
      ["Malo2", "Arena", "mañana", "", "21/11/2026", "Superboletos", "", "", "", "", "", 1, 100],
    ]);
    expect(faltan).toEqual([]);
    expect(leidas).toHaveLength(4);
    expect(leidas[0].datos).toMatchObject({
      evento: "Luis Miguel", recinto: "Estadio GNP", fecha_funcion: "2027-03-15T21:00", fecha_compra: "2026-11-20",
      folio: "40-1", correo: "a@b.com", seccion: "GNP 1", asientos: ["5", "6", "7", "8"], costo_total_cent: 1_200_050,
    });
    expect(leidas[1].datos).toMatchObject({ fecha_funcion: "2027-03-16T20:00", cantidad: 2, costo_total_cent: 300_000 });
    expect(leidas[2].error).toMatch(/3 pero la cantidad dice 2/);
    expect(leidas[3].error).toMatch(/Fecha del evento/);
    expect(leidas[3].renglon).toBe(6);
  });

  test("avisa qué columnas faltan", () => {
    expect(interpretarHojaCompras([["Evento", "Recinto"]]).faltan).toContain("Plataforma");
  });
});
