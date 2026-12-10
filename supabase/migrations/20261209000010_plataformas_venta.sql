-- Don Boletero · Plataformas de venta separadas de las de compra.
-- Boletomóvil se usa para comprar y para vender.

update plataformas set uso = 'ambas' where nombre = 'Boletomóvil';
insert into plataformas (nombre, uso) values ('Viagogo', 'venta'), ('Stadibox', 'venta')
on conflict (nombre) do nothing;
