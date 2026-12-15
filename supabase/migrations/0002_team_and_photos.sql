-- =====================================================================
-- 0002 · equipo, límite de colegios por usuario y fotos de estudiantes
-- =====================================================================

-- 1) Listar integrantes con su correo (solo administradores del colegio).
--    Es una función SECURITY DEFINER para no exponer auth.users al cliente.
create or replace function public.list_members(p_school uuid)
returns table (user_id uuid, email text, role public.member_role, group_ids uuid[])
language sql stable security definer set search_path = '' as $$
  select m.user_id,
         u.email::text,
         m.role,
         coalesce((select array_agg(gt.group_id) from public.group_teachers gt
                   where gt.school_id = m.school_id and gt.user_id = m.user_id), '{}'::uuid[])
  from public.school_members m
  join auth.users u on u.id = m.user_id
  where m.school_id = p_school and public.is_admin(p_school)
  order by m.role, u.email;
$$;
revoke all on function public.list_members(uuid) from public, anon;
grant execute on function public.list_members(uuid) to authenticated;

-- 2) create_school con tope por usuario (evita crear colegios sin límite)
create or replace function public.create_school(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  if (select count(*) from public.schools where created_by = v_uid) >= 5 then
    raise exception 'Límite de colegios alcanzado' using errcode = '54000';
  end if;
  insert into public.schools (name, created_by) values (trim(p_name), v_uid) returning id into v_id;
  insert into public.school_members (school_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

-- 3) Fotos de estudiantes: además de los admins, el docente asignado al grupo puede subirlas.
--    Ruta exacta: {school_id}/students/{student_id}.jpg  (el estudiante debe pertenecer a ese colegio).
create or replace function public.can_work_student_in(p_school uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.students s
    where s.id = p_student and s.school_id = p_school and public.can_work_group(s.group_id)
  );
$$;
revoke all on function public.can_work_student_in(uuid, uuid) from public, anon;
grant execute on function public.can_work_student_in(uuid, uuid) to authenticated;

create or replace function public.can_write_asset(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_name, '/');
  v_school uuid := public.safe_uuid(parts[1]);
  v_student uuid;
begin
  if v_school is null then return false; end if;
  if public.is_admin(v_school) then return true; end if;
  if array_length(parts, 1) = 3 and parts[2] = 'students' and parts[3] ~ '^[0-9a-fA-F-]{36}\.jpg$' then
    v_student := public.safe_uuid(split_part(parts[3], '.', 1));
    return v_student is not null and public.can_work_student_in(v_school, v_student);
  end if;
  return false;
end $$;
revoke all on function public.can_write_asset(text) from public, anon;
grant execute on function public.can_write_asset(text) to authenticated;

drop policy if exists assets_insert on storage.objects;
drop policy if exists assets_update on storage.objects;
drop policy if exists assets_delete on storage.objects;
create policy assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'school-assets' and public.can_write_asset(name));
create policy assets_update on storage.objects for update to authenticated
  using (bucket_id = 'school-assets' and public.can_write_asset(name));
create policy assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'school-assets' and public.can_write_asset(name));
