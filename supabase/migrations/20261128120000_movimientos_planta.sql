-- Control del ciclo completo de planta.
-- Registra las etapas que NO forman parte de la nómina por kilo:
--   recepcion  -> kilos descargados del camión
--   peletizado -> kilos peletizados en el día
--   extrusion  -> kilos extruidos (lo que se vende)
-- Picado, lavado y aglutinado siguen en public.registros_diarios.
-- El encargado solo registra camión y peletizado del día; la extrusión es solo del admin.

begin;

-- Indica si el material sigue a peletizado y extrusión después del aglutinado.
-- Termo termina en aglutinado: se vende como materia prima.
alter table public.materiales
  add column if not exists continua_peletizado boolean not null default true;

update public.materiales
set continua_peletizado = false
where codigo = 'T' or lower(trim(nombre)) = 'termo';

comment on column public.materiales.continua_peletizado is
  'Falso si el material termina en aglutinado y se vende como materia prima (ej. Termo).';

create table if not exists public.movimientos_planta (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  etapa text not null,
  material text not null references public.materiales(codigo) on update cascade,
  peso_kg numeric(12, 2) not null,
  observacion text null,
  creado_por uuid references public.usuarios_sistema(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint movimientos_planta_etapa_check check (etapa in ('recepcion', 'peletizado', 'extrusion')),
  constraint movimientos_planta_peso_check check (peso_kg > 0)
);

create index if not exists movimientos_planta_fecha_idx on public.movimientos_planta (fecha);
create index if not exists movimientos_planta_etapa_fecha_idx on public.movimientos_planta (etapa, fecha);

comment on table public.movimientos_planta is
  'Kilos de descarga de camión, peletizado y extrusión por fecha y material.';
comment on column public.movimientos_planta.etapa is
  'recepcion = descarga de camión; peletizado; extrusion = material vendido.';

alter table public.movimientos_planta enable row level security;

drop policy if exists "lectura movimientos planta autenticados" on public.movimientos_planta;
drop policy if exists "admin gestiona movimientos planta" on public.movimientos_planta;
drop policy if exists "encargado inserta movimientos planta del dia" on public.movimientos_planta;
drop policy if exists "encargado actualiza movimientos planta del dia" on public.movimientos_planta;
drop policy if exists "encargado elimina movimientos planta del dia" on public.movimientos_planta;

create policy "lectura movimientos planta autenticados"
  on public.movimientos_planta for select
  using (auth.role() = 'authenticated');

create policy "admin gestiona movimientos planta"
  on public.movimientos_planta for all
  using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');

create policy "encargado inserta movimientos planta del dia"
  on public.movimientos_planta for insert
  with check (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
    and etapa in ('recepcion', 'peletizado')
  );

create policy "encargado actualiza movimientos planta del dia"
  on public.movimientos_planta for update
  using (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
    and etapa in ('recepcion', 'peletizado')
  )
  with check (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
    and etapa in ('recepcion', 'peletizado')
  );

create policy "encargado elimina movimientos planta del dia"
  on public.movimientos_planta for delete
  using (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
    and etapa in ('recepcion', 'peletizado')
  );

grant select, insert, update, delete on public.movimientos_planta to authenticated;

commit;

notify pgrst, 'reload schema';
