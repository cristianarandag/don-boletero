import { describe, expect, test } from "vitest";
import { sugerenciasCorreo } from "../src/components/CampoCorreo";

describe("Sugerencias de correo", () => {
  test("al escribir la @ sugiere gmail, hotmail y outlook, y filtra con lo que se escribe", () => {
    expect(sugerenciasCorreo("cris")).toEqual([]);
    expect(sugerenciasCorreo("cris@")).toEqual(["cris@gmail.com", "cris@hotmail.com", "cris@outlook.com"]);
    expect(sugerenciasCorreo("cris@h")).toEqual(["cris@hotmail.com"]);
    expect(sugerenciasCorreo("cris@HO")).toEqual(["cris@hotmail.com"]);
    expect(sugerenciasCorreo("cris@gmail.com")).toEqual([]);
    expect(sugerenciasCorreo("cris@empresa.mx")).toEqual([]);
    expect(sugerenciasCorreo("@gm")).toEqual([]);
  });
});
