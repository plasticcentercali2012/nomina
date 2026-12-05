-- Arranque del inventario en proceso en cero, con saldo inicial.
--
-- El control empieza el domingo 2026-11-29: todo lo registrado antes (picado, aglutinado,
-- camiones del 28) NO cuenta. Como saldo inicial solo quedan:
--   Por picar:     Mono 556 kg y Policolor 535 kg (camión del 28/11)
--   Por aglutinar: Termo 16 kg y Mono Limpio 54 kg (lo que sobró)
-- El lunes 2026-11-30 la semana arranca con esos kilos como "Inicio".
--
-- Es seguro correrla dos veces: no duplica los saldos.

begin;

update public.configuracion_planta
set valor = '2026-11-29', updated_at = now()
where clave = 'fecha_inicio_inventario';

insert into public.configuracion_planta (clave, valor)
values ('fecha_inicio_inventario', '2026-11-29')
on conflict (clave) do nothing;

with saldo(nombre, inventario, peso_kg) as (
  values
    ('mono', 'por_picar', 556::numeric),
    ('policolor', 'por_picar', 535::numeric),
    ('termo', 'por_aglutinar', 16::numeric),
    ('mono limpio', 'por_aglutinar', 54::numeric)
)
insert into public.ajustes_inventario (fecha, tipo, inventario, material, peso_kg, motivo)
select date '2026-11-29', 'ajuste', saldo.inventario, m.codigo, saldo.peso_kg, 'Saldo inicial del control'
from saldo
join public.materiales m on lower(trim(m.nombre)) = saldo.nombre
where not exists (
  select 1 from public.ajustes_inventario a
  where a.fecha = date '2026-11-29'
    and a.tipo = 'ajuste'
    and a.motivo = 'Saldo inicial del control'
    and a.material = m.codigo
    and a.inventario = saldo.inventario
);

-- Verifica que se encontraron los 4 materiales por nombre.
do $$
declare
  total integer;
begin
  select count(*) into total
  from public.ajustes_inventario
  where fecha = date '2026-11-29' and motivo = 'Saldo inicial del control';
  if total <> 4 then
    raise exception 'Se esperaban 4 saldos iniciales y hay %. Revisa los nombres de los materiales (Mono, Policolor, Termo, Mono Limpio).', total;
  end if;
end $$;

commit;
