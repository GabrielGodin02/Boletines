-- Diseño del boletín (fuente, color, tamaño de hoja) por colegio
alter table public.schools
  add column if not exists design jsonb not null default '{}'::jsonb
  check (jsonb_typeof(design) = 'object' and pg_column_size(design) < 1000);

grant update (design) on public.schools to authenticated;
