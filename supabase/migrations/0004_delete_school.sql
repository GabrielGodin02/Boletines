-- Eliminar un colegio completo (solo el propietario). Borra en cascada grupos,
-- estudiantes, notas, plantillas y miembros. Los archivos del Storage los borra el cliente antes.
create or replace function public.delete_school(p_school uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  if not exists (select 1 from public.school_members m
                 where m.school_id = p_school and m.user_id = (select auth.uid()) and m.role = 'owner') then
    raise exception 'Solo el propietario puede eliminar el colegio' using errcode = '42501';
  end if;
  delete from public.schools where id = p_school;
end $$;
revoke all on function public.delete_school(uuid) from public, anon;
grant execute on function public.delete_school(uuid) to authenticated;
