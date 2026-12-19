-- Docentes por materia (muchos a muchos).
-- Regla: si una materia NO tiene docentes asignados, funciona como siempre (quien tiene el grupo la trabaja).
-- Si SÍ tiene docentes asignados, solo ellos (y los administradores) escriben sus notas y competencias.
-- Quien tiene el grupo (director de grupo) ve todas las notas del grupo pero no edita las de materias asignadas a otros.
create table public.subject_teachers (
  subject_id uuid not null,
  school_id  uuid not null,
  user_id    uuid not null,
  group_id   uuid not null,
  created_at timestamptz not null default now(),
  primary key (subject_id, user_id),
  foreign key (subject_id, school_id) references public.subjects(id, school_id) on delete cascade,
  foreign key (school_id, user_id) references public.school_members(school_id, user_id) on delete cascade
);
create index subject_teachers_user_idx on public.subject_teachers(user_id);
create index subject_teachers_group_idx on public.subject_teachers(group_id);
alter table public.subject_teachers enable row level security;

-- group_id siempre sale de la materia (el cliente no lo decide)
create or replace function public.subject_teachers_bi() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select s.group_id into new.group_id from public.subjects s where s.id = new.subject_id and s.school_id = new.school_id;
  if new.group_id is null then raise exception 'Materia no encontrada'; end if;
  return new;
end $$;
revoke execute on function public.subject_teachers_bi() from public, anon, authenticated;
create trigger subject_teachers_bi before insert or update on public.subject_teachers
  for each row execute function public.subject_teachers_bi();

-- ¿Puede ver el grupo? (director, administrador o docente de alguna de sus materias)
create or replace function public.can_see_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_work_group(p_group)
      or exists (select 1 from public.subject_teachers st where st.group_id = p_group and st.user_id = (select auth.uid()));
$$;

create or replace function public.can_see_student(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s where s.id = p_student and public.can_see_group(s.group_id));
$$;

-- ¿Puede escribir las notas/competencias de la materia?
create or replace function public.can_edit_subject(p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subjects s
    where s.id = p_subject
      and (public.is_admin(s.school_id)
           or exists (select 1 from public.subject_teachers st where st.subject_id = s.id and st.user_id = (select auth.uid()))
           or (not exists (select 1 from public.subject_teachers st where st.subject_id = s.id)
               and public.can_work_group(s.group_id)))
  );
$$;

-- ¿Puede ver la materia y sus notas? (quien la edita o el director del grupo)
create or replace function public.can_view_subject(p_subject uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_edit_subject(p_subject)
      or exists (select 1 from public.subjects s where s.id = p_subject and public.can_work_group(s.group_id));
$$;

revoke execute on function public.can_see_group(uuid), public.can_see_student(uuid), public.can_edit_subject(uuid), public.can_view_subject(uuid) from public, anon;
grant execute on function public.can_see_group(uuid), public.can_see_student(uuid), public.can_edit_subject(uuid), public.can_view_subject(uuid) to authenticated;

-- subject_teachers: ve el administrador, el director del grupo y cada docente sus propias filas; solo el administrador asigna
create policy st_select on public.subject_teachers for select to authenticated
  using (public.is_admin(school_id) or user_id = (select auth.uid()) or public.can_work_group(group_id));
create policy st_write on public.subject_teachers for all to authenticated
  using (public.is_admin(school_id)) with check (public.is_admin(school_id));

-- Políticas nuevas
drop policy groups_select on public.groups;
create policy groups_select on public.groups for select to authenticated using (
  public.is_admin(school_id)
  or (created_by = (select auth.uid()) and public.is_member(school_id))
  or exists (select 1 from public.group_teachers gt where gt.group_id = groups.id and gt.user_id = (select auth.uid()))
  or exists (select 1 from public.subject_teachers st where st.group_id = groups.id and st.user_id = (select auth.uid()))
);

drop policy students_select on public.students;
create policy students_select on public.students for select to authenticated using (public.can_see_group(group_id));

drop policy subjects_select on public.subjects;
create policy subjects_select on public.subjects for select to authenticated using (public.can_view_subject(id));

drop policy comp_select on public.competencies;
drop policy comp_write on public.competencies;
create policy comp_select on public.competencies for select to authenticated using (public.can_view_subject(subject_id));
create policy comp_write on public.competencies for all to authenticated
  using (public.can_edit_subject(subject_id)) with check (public.can_edit_subject(subject_id));

drop policy grades_select on public.grades;
drop policy grades_write on public.grades;
create policy grades_select on public.grades for select to authenticated
  using (public.can_see_student(student_id) and public.can_view_subject(subject_id));
create policy grades_write on public.grades for all to authenticated
  using (public.can_see_student(student_id) and public.can_edit_subject(subject_id))
  with check (public.can_see_student(student_id) and public.can_edit_subject(subject_id));
