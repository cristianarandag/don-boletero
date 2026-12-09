# Don Boletero

Sistema de gestión de compraventa de boletos para conciertos, deportes y espectáculos.
PWA con Next.js y Supabase, pensada para usarse desde el iPhone.

## Estado

**Fase 1 · entrega 1:** base de datos, reglas de dinero y pruebas.

- `supabase/migrations/` — esquema, operaciones transaccionales, motor financiero y permisos (RLS).
- `src/lib/finanzas.ts` — las mismas reglas financieras en TypeScript, para las pantallas.
- `tests/` — pruebas obligatorias del documento de diseño, contra un Postgres real en memoria.

## Reglas clave

- Importes en centavos enteros de MXN.
- Resultado global = Ventas − Inversión − Gastos. El costo de un boleto cuenta una sola vez, al comprarlo.
- Fecha estadística: toda operación con fecha real anterior al 1 de enero de 2027 cuenta ese día (`es_apertura`).
- Ventas por conseguir: solo suman los boletos ya asignados.
- Nada financiero se borra: se anula (`anular_compra`, `anular_venta`) o se registra una pérdida.
- Doble venta imposible: índice único de una asignación activa por boleto y bloqueo de filas.

## Operaciones disponibles (funciones de Postgres)

| Función | Uso |
| --- | --- |
| `registrar_compra(jsonb)` | Compra con rango de asientos, lista o cantidad; genera y prorratea los boletos |
| `confirmar_compra(id)` | Convierte un borrador en compra y crea sus boletos |
| `registrar_venta(jsonb)` | Venta de boletos de una o varias compras, con pago completo, crédito o abono |
| `registrar_venta_por_conseguir(jsonb)` / `asignar_boletos(compromiso, ids)` | Venta antes de tener boletos y su asignación posterior |
| `registrar_pago(venta, monto, fecha)` | Abonos; rechaza pagos mayores al saldo |
| `apartar` / `revisar_apartados` / `extender_apartado` / `liberar_apartado` | Apartados; al vencer pasan a revisión, nunca se liberan solos |
| `marcar_entrega(venta, ids?)` | Entrega total o parcial |
| `anular_venta` / `anular_compra` / `registrar_perdida` | Cancelaciones y reembolsos |
| `cerrar_funcion(id)` | Marca como no vendidos los boletos que sobraron |
| `registrar_recarga(linea, monto, fecha)` | Recarga que cuenta como gasto una sola vez |
| `resumen_financiero(desde, hasta, por_fecha_real?)` | Inversión, ventas, gastos, resultado, recuperación, margen y promedio diario |
| `serie_diaria(desde, hasta)` | Resultado por día, acumulado y promedio acumulado |
| `margen_realizado` / `costo_inventario_sin_vender` | Vista mensual y su conciliación |
| `buscar_eventos(texto)` | Búsqueda tolerante a acentos, errores y abreviaturas |

## Desarrollo

```bash
npm install
npm test          # pruebas (no requieren Supabase)
npm run dev       # requiere .env.local, ver .env.example
```

## Aplicar la base de datos en Supabase

Con la [CLI de Supabase](https://supabase.com/docs/guides/cli):

```bash
supabase link --project-ref TU-PROYECTO
supabase db push
```

El primer usuario que se registre queda como administrador.
