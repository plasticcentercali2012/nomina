begin;

drop policy if exists "encargado actualiza registros del dia" on public.registros_diarios;
create policy "encargado actualiza registros del dia"
  on public.registros_diarios for update
  using (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
  )
  with check (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
  );

drop policy if exists "encargado elimina registros del dia" on public.registros_diarios;
create policy "encargado elimina registros del dia"
  on public.registros_diarios for delete
  using (
    public.current_app_role() = 'encargado'
    and fecha = (now() at time zone 'America/Bogota')::date
  );

commit;

notify pgrst, 'reload schema';
