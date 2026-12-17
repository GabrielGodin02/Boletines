-- =====================================================================
-- 0005 · invitaciones por enlace, planes con límite de docentes,
--        grupos propios de cada docente y pedidos/pagos (Wompi)
-- =====================================================================

-- ---------- Planes ----------
create table public.plans (
  id           text primary key,
  name         text not null,
  max_teachers int  not null check (max_teachers > 0),
  price_cop    bigint not null check (price_cop >= 0),
  sort         int  not null default 0
);
insert into public.plans (id, name, max_teachers, price_cop, sort) values
  ('free',     'Gratis',   3,    0,     0),
  ('basico',   'Básico',   6,    29000, 1),
  ('estandar', 'Estándar', 15,   59000, 2),
  ('premium',  'Premium',  1000, 99000, 3);
alter table public.plans enable row level security;
create policy plans_select on public.plans for select to authenticated using (true);
revoke all on public.plans from anon, authenticated;
grant select on public.plans to authenticated;

alter table public.schools
  add column plan text not null default 'free' references public.plans(id),
  add column plan_until timestamptz;
-- (la concesión de UPDATE de 0001 es por columnas: plan y plan_until NO son editables desde el cliente)

-- Límite vigente de docentes del colegio (plan pagado solo mientras no venza)
create or replace function public.school_limit(p_school uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.max_teachers from public.schools s
    join public.plans p on p.id = case when s.plan_until is not null and s.plan_until > now() then s.plan else 'free' end
    where s.id = p_school), 3);
$$;
revoke all on function public.school_limit(uuid) from public, anon;
grant execute on function public.school_limit(uuid) to authenticated;

-- ---------- Invitaciones por enlace ----------
create table public.invites (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references public.schools(id) on delete cascade,
  token_hash text not null unique,
  label      text not null default '' check (char_length(label) <= 80),
  group_ids  uuid[] not null default '{}',
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz,
  used_by    uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.invites (school_id);
alter table public.invites enable row level security;
create policy invites_select on public.invites for select to authenticated using (public.is_admin(school_id));
create policy invites_delete on public.invites for delete to authenticated using (public.is_admin(school_id) and used_at is null);
revoke all on public.invites from anon, authenticated;
grant select, delete on public.invites to authenticated;

-- Crear invitación: devuelve el token UNA sola vez (en la base solo queda su hash)
create or replace function public.create_invite(p_school uuid, p_group_ids uuid[] default '{}', p_label text default '')
returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text; v_teachers int; v_pending int; v_limit int;
begin
  if (select auth.uid()) is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  if not public.is_admin(p_school) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if exists (select 1 from unnest(coalesce(p_group_ids, '{}')) g
             where not exists (select 1 from public.groups x where x.id = g and x.school_id = p_school)) then
    raise exception 'Grupo no válido' using errcode = '22023';
  end if;
  select count(*) into v_teachers from public.school_members where school_id = p_school and role = 'teacher';
  select count(*) into v_pending from public.invites where school_id = p_school and used_at is null and expires_at > now();
  v_limit := public.school_limit(p_school);
  if v_teachers + v_pending >= v_limit then
    raise exception 'LIMITE_DOCENTES' using errcode = '54000';
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.invites (school_id, token_hash, label, group_ids)
  values (p_school, encode(sha256(convert_to(v_token, 'utf8')), 'hex'), left(coalesce(p_label, ''), 80), coalesce(p_group_ids, '{}'));
  return v_token;
end $$;
revoke all on function public.create_invite(uuid, uuid[], text) from public, anon;
grant execute on function public.create_invite(uuid, uuid[], text) to authenticated;

-- Ver a qué colegio invitan (solo con el token; se llama antes de iniciar sesión)
create or replace function public.peek_invite(p_token text)
returns table (school_name text)
language sql stable security definer set search_path = '' as $$
  select s.name from public.invites i join public.schools s on s.id = i.school_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex')
    and i.used_at is null and i.expires_at > now();
$$;
revoke all on function public.peek_invite(text) from public;
grant execute on function public.peek_invite(text) to anon, authenticated;

-- Canje (interno): agrega al usuario como docente y le asigna los grupos de la invitación
create or replace function public.redeem_invite(p_token text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.invites; v_teachers int;
begin
  select * into v from public.invites
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  if not found or v.used_at is not null or v.expires_at <= now() then
    raise exception 'INVITACION_INVALIDA' using errcode = '22023';
  end if;
  if exists (select 1 from public.school_members where school_id = v.school_id and user_id = p_user) then
    raise exception 'YA_ES_MIEMBRO' using errcode = '23505';
  end if;
  select count(*) into v_teachers from public.school_members where school_id = v.school_id and role = 'teacher';
  if v_teachers >= public.school_limit(v.school_id) then raise exception 'LIMITE_DOCENTES' using errcode = '54000'; end if;
  insert into public.school_members (school_id, user_id, role) values (v.school_id, p_user, 'teacher');
  insert into public.group_teachers (group_id, school_id, user_id)
    select g.id, v.school_id, p_user from public.groups g where g.school_id = v.school_id and g.id = any (v.group_ids)
    on conflict do nothing;
  update public.invites set used_at = now(), used_by = p_user where id = v.id;
  return v.school_id;
end $$;
revoke all on function public.redeem_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.redeem_invite(text, uuid) to service_role;

-- Para quien ya tiene cuenta: canjea con su propia sesión
create or replace function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  return public.redeem_invite(p_token, (select auth.uid()));
end $$;
revoke all on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;

-- Uso del plan (solo administradores)
create or replace function public.team_usage(p_school uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin(p_school) then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return json_build_object(
    'teachers', (select count(*) from public.school_members where school_id = p_school and role = 'teacher'),
    'pending',  (select count(*) from public.invites where school_id = p_school and used_at is null and expires_at > now()),
    'max',      public.school_limit(p_school),
    'plan',     (select case when plan_until > now() then plan else 'free' end from public.schools where id = p_school),
    'plan_until', (select plan_until from public.schools where id = p_school));
end $$;
revoke all on function public.team_usage(uuid) from public, anon;
grant execute on function public.team_usage(uuid) to authenticated;

-- ---------- Los docentes crean sus propios grupos ----------
alter table public.groups add column created_by uuid references auth.users(id) on delete set null default auth.uid();

drop policy groups_write on public.groups;
create policy groups_admin on public.groups for all to authenticated
  using (public.is_admin(school_id)) with check (public.is_admin(school_id));
create policy groups_ins_member on public.groups for insert to authenticated
  with check (public.is_member(school_id) and created_by = (select auth.uid()));
create policy groups_upd_own on public.groups for update to authenticated
  using (created_by = (select auth.uid()) and public.is_member(school_id))
  with check (created_by = (select auth.uid()) and public.is_member(school_id));
create policy groups_del_own on public.groups for delete to authenticated
  using (created_by = (select auth.uid()) and public.is_member(school_id));

-- El creador (si es docente) queda asignado a su grupo; y un tope razonable de grupos por docente
create or replace function public.groups_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null and exists (
       select 1 from public.school_members m where m.school_id = new.school_id and m.user_id = new.created_by and m.role = 'teacher') then
    insert into public.group_teachers (group_id, school_id, user_id) values (new.id, new.school_id, new.created_by) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger groups_ai after insert on public.groups for each row execute function public.groups_after_insert();
revoke all on function public.groups_after_insert() from public, anon, authenticated;

create or replace function public.groups_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null and
     (select count(*) from public.groups where school_id = new.school_id and created_by = new.created_by) >= 60 then
    raise exception 'Límite de grupos alcanzado' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger groups_bi before insert on public.groups for each row execute function public.groups_before_insert();
revoke all on function public.groups_before_insert() from public, anon, authenticated;

-- ---------- Pedidos y pagos (solo la edge function con service_role los toca) ----------
create table public.orders (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references public.schools(id) on delete cascade,
  plan       text not null references public.plans(id),
  amount_cop bigint not null check (amount_cop > 0),
  reference  text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.payments (
  wompi_id   text primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  school_id  uuid not null references public.schools(id) on delete cascade,
  amount_cop bigint not null,
  status     text not null,
  created_at timestamptz not null default now()
);
alter table public.orders enable row level security;
alter table public.payments enable row level security;
revoke all on public.orders, public.payments from anon, authenticated;
grant all on public.orders, public.payments to service_role;

-- Aplica un pago aprobado de forma idempotente (el webhook la llama con service_role)
create or replace function public.apply_payment(p_wompi_id text, p_reference text, p_amount bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_until timestamptz;
begin
  select * into o from public.orders where reference = p_reference for update;
  if not found then return false; end if;
  if o.amount_cop <> p_amount then return false; end if;
  insert into public.payments (wompi_id, order_id, school_id, amount_cop, status) values (p_wompi_id, o.id, o.school_id, p_amount, 'APPROVED')
    on conflict do nothing;
  if not found then return true; end if; -- ya aplicado
  select greatest(coalesce(case when plan = o.plan then plan_until end, now()), now()) + interval '30 days' into v_until
    from public.schools where id = o.school_id;
  update public.schools set plan = o.plan, plan_until = v_until where id = o.school_id;
  return true;
end $$;
revoke all on function public.apply_payment(text, text, bigint) from public, anon, authenticated;
grant execute on function public.apply_payment(text, text, bigint) to service_role;

-- school_limit solo la usan otras funciones SECURITY DEFINER; el cliente no necesita ejecutarla
revoke execute on function public.school_limit(uuid) from authenticated;
