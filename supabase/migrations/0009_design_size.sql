-- Amplía el límite del diseño del colegio (ahora guarda también la configuración de "Mi boletín").
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid='public.schools'::regclass and contype='c' and pg_get_constraintdef(oid) ilike '%design%' loop
    execute format('alter table public.schools drop constraint %I', c);
  end loop;
end $$;
alter table public.schools add constraint schools_design_check
  check (jsonb_typeof(design)='object' and pg_column_size(design)<4000);
