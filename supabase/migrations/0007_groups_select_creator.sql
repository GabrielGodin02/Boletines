-- Corrección: al guardar con upsert, Postgres exige que la fila nueva pase también la política SELECT.
-- Como el docente se asigna a su grupo con un trigger posterior, el creador debe poder verlo por created_by.
drop policy groups_select on public.groups;
create policy groups_select on public.groups for select to authenticated
  using (
    public.is_admin(school_id)
    or (created_by = (select auth.uid()) and public.is_member(school_id))
    or exists (select 1 from public.group_teachers gt where gt.group_id = id and gt.user_id = (select auth.uid()))
  );
