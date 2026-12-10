-- Don Boletero · Un teléfono solo puede estar en una cuenta por plataforma.
-- El mismo número sí puede usarse en cuentas de plataformas distintas.

create unique index cuentas_linea_unica_por_plataforma
  on cuentas_plataforma (plataforma_id, linea_id) where linea_id is not null;
