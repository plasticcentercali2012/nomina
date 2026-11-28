-- Soplado por material.
-- Antes: un solo ajuste de soplado por fecha y proceso (sin importar el material).
-- Ahora: un ajuste por fecha, proceso y material de referencia, porque el mismo día
-- se puede aglutinar Policolor con soplado y Mono con soplado.

begin;

drop index if exists public.registros_soplado_unico_fecha_proceso;

create unique index if not exists registros_soplado_unico_fecha_proceso_material
  on public.registros_diarios (fecha, proceso, (coalesce(material_referencia, material)))
  where es_ajuste_soplado = true;

comment on column public.registros_diarios.es_ajuste_soplado is
  'Ajuste negativo de soplado. Solo admite un registro por fecha, proceso y material de referencia.';

commit;

notify pgrst, 'reload schema';
