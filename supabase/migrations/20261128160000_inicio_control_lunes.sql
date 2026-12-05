-- El control del inventario en proceso arranca el lunes 2026-11-30 (la semana empieza el lunes).
-- El saldo inicial (Mono 556 y Policolor 535 por picar; Termo 16 y Mono Limpio 54 por aglutinar)
-- pasa a esa misma fecha y se muestra como "Inicio" de la semana del 30/11.
--
-- Es seguro correrla dos veces.

begin;

update public.configuracion_planta
set valor = '2026-11-30', updated_at = now()
where clave = 'fecha_inicio_inventario';

update public.ajustes_inventario
set fecha = date '2026-11-30'
where tipo = 'ajuste'
  and motivo = 'Saldo inicial del control'
  and fecha = date '2026-11-29';

-- Verifica que quedaron los 4 saldos iniciales el 30/11.
do $$
declare
  total integer;
begin
  select count(*) into total
  from public.ajustes_inventario
  where fecha = date '2026-11-30' and motivo = 'Saldo inicial del control';
  if total <> 4 then
    raise exception 'Se esperaban 4 saldos iniciales el 2026-11-30 y hay %.', total;
  end if;
end $$;

commit;
