-- =====================================================================
-- Boletines escolares · esquema multi-colegio con RLS (Supabase / Postgres)
-- Cada colegio es un "tenant". Nadie ve datos de un colegio al que no pertenece.
-- Los estudiantes son menores de edad: todo está cerrado por defecto.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- tipos ----------
create type public.member_role as enum ('owner', 'admin', 'teacher');

-- ---------- tablas ----------
create table public.schools (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 200),
  info        text not null default '' check (char_length(info) <= 1000),
  logo_path   text,
  color       text not null default '#0f766e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  anio        text not null default to_char(now(), 'YYYY'),
  titulo      text not null default 'Boletín de Calificaciones',
  rector      text not null default '',
  firma_izq   text not null default 'Director(a) de grupo',
  firma_der   text not null default 'Rector(a)',
  scale       jsonb not null default '{"preset":"co5","min":1,"max":5,"superior":4.6,"alto":4,"basico":3,"step":0.1,"dec":1}',
  periods     jsonb not null default '["Periodo 1","Periodo 2","Periodo 3","Periodo 4"]',
  template_id text not null default 'clasico',
  created_by  uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.school_members (
  school_id  uuid not null references public.schools(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.member_role not null default 'teacher',
  created_at timestamptz not null default now(),
  primary key (school_id, user_id)
);
create index on public.school_members (user_id);

create table public.groups (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references public.schools(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  jornada      text not null default 'Mañana',
  teacher_name text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, school_id)
);
create index on public.groups (school_id);

-- Qué docentes (usuarios) pueden trabajar en cada grupo
create table public.group_teachers (
  group_id  uuid not null,
  school_id uuid not null,
  user_id   uuid not null,
  primary key (group_id, user_id),
  foreign key (group_id, school_id) references public.groups (id, school_id) on delete cascade,
  foreign key (school_id, user_id) references public.school_members (school_id, user_id) on delete cascade
);
create index on public.group_teachers (user_id);

create table public.students (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null,
  group_id   uuid not null,
  first_name text not null default '' check (char_length(first_name) <= 120),
  last_name  text not null default '' check (char_length(last_name) <= 120),
  doc        text not null default '' check (char_length(doc) <= 40),
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, school_id),
  foreign key (group_id, school_id) references public.groups (id, school_id) on delete cascade
);
create index on public.students (school_id, group_id);

create table public.subjects (
  id        uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  group_id  uuid not null,
  name      text not null check (char_length(name) between 1 and 120),
  position  int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, school_id),
  foreign key (group_id, school_id) references public.groups (id, school_id) on delete cascade
);
create index on public.subjects (school_id, group_id);

create table public.competencies (
  subject_id   uuid not null,
  school_id    uuid not null,
  period_index int  not null check (period_index between 0 and 7),
  body         text not null default '' check (char_length(body) <= 4000), -- una competencia por línea
  primary key (subject_id, period_index),
  foreign key (subject_id, school_id) references public.subjects (id, school_id) on delete cascade
);
create index on public.competencies (school_id);

create table public.grades (
  student_id   uuid not null,
  subject_id   uuid not null,
  school_id    uuid not null,
  period_index int  not null check (period_index between 0 and 7),
  value        numeric(6,2) not null check (value >= 0 and value <= 100),
  updated_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  primary key (student_id, subject_id, period_index),
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade,
  foreign key (subject_id, school_id) references public.subjects (id, school_id) on delete cascade
);
create index on public.grades (school_id);
create index on public.grades (subject_id);

create table public.bulletin_notes (
  student_id   uuid not null,
  school_id    uuid not null,
  period_index int  not null check (period_index between 0 and 7),
  obs          text not null default '' check (char_length(obs) <= 3000),
  fallas       int  not null default 0 check (fallas between 0 and 999),
  updated_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  primary key (student_id, period_index),
  foreign key (student_id, school_id) references public.students (id, school_id) on delete cascade
);
create index on public.bulletin_notes (school_id);

create table public.templates (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references public.schools(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  table_style text not null default 'clasico' check (table_style in ('clasico', 'colombia', 'descriptivo')),
  html        text not null check (char_length(html) <= 200000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.templates (school_id);

-- ---------- updated_at automático ----------
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['schools','groups','students','grades','bulletin_notes','templates'] loop
    execute format('create trigger touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ---------- funciones auxiliares para RLS ----------
-- SECURITY DEFINER para poder leer school_members sin recursión de políticas.
-- search_path vacío y nombres calificados: evita secuestro de funciones.
create function public.is_member(p_school uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.school_members m where m.school_id = p_school and m.user_id = (select auth.uid()));
$$;

create function public.is_admin(p_school uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.school_members m
                 where m.school_id = p_school and m.user_id = (select auth.uid()) and m.role in ('owner','admin'));
$$;

-- Admin del colegio o docente asignado a ese grupo
create function public.can_work_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.groups g
    where g.id = p_group
      and (public.is_admin(g.school_id)
           or exists (select 1 from public.group_teachers gt where gt.group_id = g.id and gt.user_id = (select auth.uid())))
  );
$$;

create function public.can_work_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s where s.id = p_student and public.can_work_group(s.group_id));
$$;

create function public.can_work_subject(p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.subjects s where s.id = p_subject and public.can_work_group(s.group_id));
$$;

-- Crear un colegio y quedar como dueño en un solo paso (el cliente NO inserta membresías)
create function public.create_school(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  insert into public.schools (name, created_by) values (p_name, (select auth.uid())) returning id into v_id;
  insert into public.school_members (school_id, user_id, role) values (v_id, (select auth.uid()), 'owner');
  return v_id;
end $$;

-- Permisos de ejecución: nada para anon; solo usuarios con sesión
revoke all on function public.is_member(uuid), public.is_admin(uuid), public.can_work_group(uuid),
  public.can_work_student(uuid), public.can_work_subject(uuid), public.create_school(text) from public, anon;
grant execute on function public.is_member(uuid), public.is_admin(uuid), public.can_work_group(uuid),
  public.can_work_student(uuid), public.can_work_subject(uuid), public.create_school(text) to authenticated;

-- ---------- RLS: todo activado y sin permisos para anon ----------
alter table public.schools        enable row level security;
alter table public.school_members enable row level security;
alter table public.groups         enable row level security;
alter table public.group_teachers enable row level security;
alter table public.students       enable row level security;
alter table public.subjects       enable row level security;
alter table public.competencies   enable row level security;
alter table public.grades         enable row level security;
alter table public.bulletin_notes enable row level security;
alter table public.templates      enable row level security;

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- La creación de colegios y membresías solo ocurre por create_school() y la edge function
-- (un REVOKE de columna no sirve si hay GRANT de tabla: se quita el permiso de tabla y se concede por columnas)
revoke insert, update on public.school_members from authenticated;
revoke insert, update on public.schools from authenticated;
grant update (name, info, logo_path, color, anio, titulo, rector, firma_izq, firma_der, scale, periods, template_id)
  on public.schools to authenticated;

-- schools
create policy schools_select on public.schools for select to authenticated using (public.is_member(id));
create policy schools_update on public.schools for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
create policy schools_delete on public.schools for delete to authenticated
  using (exists (select 1 from public.school_members m where m.school_id = id and m.user_id = (select auth.uid()) and m.role = 'owner'));

-- school_members: cada miembro ve a los de su colegio; solo admins quitan (altas y cambios de rol: edge function)
create policy members_select on public.school_members for select to authenticated using (public.is_member(school_id));
create policy members_delete on public.school_members for delete to authenticated
  using (public.is_admin(school_id) and role <> 'owner');

-- groups / group_teachers: ve el colegio completo sus grupos, solo admins los administran
create policy groups_select on public.groups for select to authenticated
  using (public.is_admin(school_id) or exists (select 1 from public.group_teachers gt where gt.group_id = id and gt.user_id = (select auth.uid())));
create policy groups_write on public.groups for all to authenticated using (public.is_admin(school_id)) with check (public.is_admin(school_id));

create policy gteachers_select on public.group_teachers for select to authenticated
  using (public.is_admin(school_id) or user_id = (select auth.uid()));
create policy gteachers_write on public.group_teachers for all to authenticated
  using (public.is_admin(school_id)) with check (public.is_admin(school_id));

-- students: docentes ven solo los de sus grupos
create policy students_select on public.students for select to authenticated using (public.can_work_group(group_id));
create policy students_write on public.students for all to authenticated
  using (public.can_work_group(group_id)) with check (public.can_work_group(group_id));

-- subjects / competencies
create policy subjects_select on public.subjects for select to authenticated using (public.can_work_group(group_id));
create policy subjects_write on public.subjects for all to authenticated
  using (public.can_work_group(group_id)) with check (public.can_work_group(group_id));

create policy comp_select on public.competencies for select to authenticated using (public.can_work_subject(subject_id));
create policy comp_write on public.competencies for all to authenticated
  using (public.can_work_subject(subject_id)) with check (public.can_work_subject(subject_id));

-- grades / bulletin_notes
create policy grades_select on public.grades for select to authenticated using (public.can_work_student(student_id));
create policy grades_write on public.grades for all to authenticated
  using (public.can_work_student(student_id)) with check (public.can_work_student(student_id) and public.can_work_subject(subject_id));

create policy notes_select on public.bulletin_notes for select to authenticated using (public.can_work_student(student_id));
create policy notes_write on public.bulletin_notes for all to authenticated
  using (public.can_work_student(student_id)) with check (public.can_work_student(student_id));

-- templates: todos los miembros las usan, admins las editan
create policy tpl_select on public.templates for select to authenticated using (public.is_member(school_id));
create policy tpl_write on public.templates for all to authenticated using (public.is_admin(school_id)) with check (public.is_admin(school_id));

-- ---------- Storage: logos y fotos en un bucket PRIVADO ----------
-- Rutas:  {school_id}/logo.webp   y   {school_id}/students/{student_id}.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-assets', 'school-assets', false, 2097152, array['image/webp','image/png','image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = excluded.allowed_mime_types;

create function public.safe_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin return p::uuid; exception when others then return null; end $$;
revoke all on function public.safe_uuid(text) from public, anon;
grant execute on function public.safe_uuid(text) to authenticated;

create policy assets_select on storage.objects for select to authenticated
  using (bucket_id = 'school-assets' and public.is_member(public.safe_uuid((storage.foldername(name))[1])));
create policy assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'school-assets' and public.is_admin(public.safe_uuid((storage.foldername(name))[1])));
create policy assets_update on storage.objects for update to authenticated
  using (bucket_id = 'school-assets' and public.is_admin(public.safe_uuid((storage.foldername(name))[1])));
create policy assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'school-assets' and public.is_admin(public.safe_uuid((storage.foldername(name))[1])));
