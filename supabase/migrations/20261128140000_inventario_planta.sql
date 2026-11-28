-- Inventario en proceso entre etapas, merma y desperdicio.
--
-- Inventarios por material (se acumulan desde la fecha de inicio del control):
--   por picar      = camión − picado
--   por aglutinar  = picado − (aglutinado − soplado) − merma de aglutinado
--   por peletizar  = aglutinado (incluye soplado) + reproceso − peletizado − desperdicio − merma de peletizado
--   desperdicio    = desperdicio de peletizado − reproceso
--   por extruir    = peletizado − extrusión
-- Los materiales que no continúan a peletizado (Termo) salen como venta de materia prima al aglutinarse.

begin;

-- Configuración general del control de planta (solo el admin la cambia).
create table if not exists public.configuracion_planta (
  clave text primary key,
  valor text not null,
  updated_at timestamptz not null default now()
);

insert into public.configuracion_planta (clave, valor)
values ('fecha_inicio_inventario', '2026-11-23')
on conflict (clave) do nothing;

comment on table public.configuracion_planta is
  'Parámetros del control de planta. fecha_inicio_inventario: desde cuándo se acumulan los inventarios en proceso.';

alter table public.configuracion_planta enable row level security;
drop policy if exists "lectura configuracion planta" on public.configuracion_planta;
drop policy if exists "admin gestiona configuracion planta" on public.configuracion_planta;
create policy "lectura configuracion planta"
  on public.configuracion_planta for select
  using (auth.role() = 'authenticated');
create policy "admin gestiona configuracion planta"
  on public.configuracion_planta for all
  using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');
grant select, insert, update, delete on public.configuracion_planta to authenticated;

-- Merma, desperdicio, reproceso y ajustes de inventario (solo admin).
create table if not exists public.ajustes_inventario (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  tipo text not null,
  -- Solo para tipo = 'ajuste': inventario que se corrige.
  inventario text null,
  material text not null references public.materiales(codigo) on update cascade,
  -- Positivo siempre, excepto en 'ajuste' donde el signo indica sumar (+) o restar (−).
  peso_kg numeric(12, 2) not null,
  motivo text null,
  creado_por uuid references public.usuarios_sistema(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint ajustes_inventario_tipo_check check (tipo in ('merma_aglutinado', 'merma_peletizado', 'desperdicio', 'reproceso', 'ajuste')),
  constraint ajustes_inventario_inventario_check check (
    (tipo = 'ajuste' and inventario in ('por_picar', 'por_aglutinar', 'por_peletizar', 'desperdicio', 'por_extruir'))
    or (tipo <> 'ajuste' and inventario is null)
  ),
  constraint ajustes_inventario_peso_check check (
    (tipo = 'ajuste' and peso_kg <> 0) or (tipo <> 'ajuste' and peso_kg > 0)
  )
);

create index if not exists ajustes_inventario_fecha_idx on public.ajustes_inventario (fecha);

comment on table public.ajustes_inventario is
  'Merma (aglutinado/peletizado), desperdicio de peletizado, reproceso del desperdicio y ajustes manuales del inventario en proceso.';

alter table public.ajustes_inventario enable row level security;
drop policy if exists "lectura ajustes inventario" on public.ajustes_inventario;
drop policy if exists "admin gestiona ajustes inventario" on public.ajustes_inventario;
create policy "lectura ajustes inventario"
  on public.ajustes_inventario for select
  using (auth.role() = 'authenticated');
create policy "admin gestiona ajustes inventario"
  on public.ajustes_inventario for all
  using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');
grant select, insert, update, delete on public.ajustes_inventario to authenticated;

commit;

notify pgrst, 'reload schema';
