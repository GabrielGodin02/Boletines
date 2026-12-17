-- Tope de estudiantes por plan (por colegio). Se hace cumplir en la base de datos.
alter table public.plans add column max_students int not null default 120 check (max_students > 0);
update public.plans set max_students = case id when 'free' then 120 when 'basico' then 250 when 'estandar' then 450 else 1200 end;

create or replace function public.student_limit(p_school uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.max_students from public.schools s
    join public.plans p on p.id = case when s.plan_until is not null and s.plan_until > now() then s.plan else 'free' end
    where s.id = p_school), 120);
$$;
revoke all on function public.student_limit(uuid) from public, anon, authenticated;

create index if not exists students_school_idx on public.students (school_id);

create or replace function public.students_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- un upsert de un estudiante que ya existe no suma al total
  if exists (select 1 from public.students where id = new.id) then return new; end if;
  if (select count(*) from public.students where school_id = new.school_id) >= public.student_limit(new.school_id) then
    raise exception 'LIMITE_ESTUDIANTES' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger students_bi before insert on public.students for each row execute function public.students_before_insert();
revoke all on function public.students_before_insert() from public, anon, authenticated;

-- Uso de estudiantes del colegio, visible para cualquier integrante (el docente solo ve los suyos por RLS)
create or replace function public.student_usage(p_school uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_school) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return json_build_object('students', (select count(*) from public.students where school_id = p_school),
                           'max', public.student_limit(p_school));
end $$;
revoke all on function public.student_usage(uuid) from public, anon;
grant execute on function public.student_usage(uuid) to authenticated;

-- team_usage ahora incluye los estudiantes
create or replace function public.team_usage(p_school uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin(p_school) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return json_build_object(
    'teachers', (select count(*) from public.school_members where school_id = p_school and role = 'teacher'),
    'pending',  (select count(*) from public.invites where school_id = p_school and used_at is null and expires_at > now()),
    'max',      public.school_limit(p_school),
    'students', (select count(*) from public.students where school_id = p_school),
    'max_students', public.student_limit(p_school),
    'plan',     (select case when plan_until > now() then plan else 'free' end from public.schools where id = p_school),
    'plan_until', (select plan_until from public.schools where id = p_school));
end $$;
