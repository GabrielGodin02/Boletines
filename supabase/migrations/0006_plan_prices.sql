-- Precios de los planes (COP / mes). Para cambiarlos: update public.plans set price_cop = ... where id = '...';
update public.plans set price_cop = 39000 where id = 'basico';
update public.plans set price_cop = 79000 where id = 'estandar';
update public.plans set price_cop = 129000 where id = 'premium';
update public.plans set max_teachers = 10, price_cop = 59000 where id = 'estandar';
update public.plans set max_teachers = 30 where id = 'premium';
