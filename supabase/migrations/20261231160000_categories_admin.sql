-- Catégories gérées dans l'admin : ajouter, renommer, déplacer, ordonner, supprimer.
grant insert, update, delete on public.categories to authenticated;
drop policy admin_read on public.categories;
create policy admin_all on public.categories for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
-- Les catégories de départ avaient déjà leur numéro : la suite reprend après elles.
select setval(pg_get_serial_sequence('public.categories', 'id'), (select coalesce(max(id), 0) + 1 from public.categories), false);

-- Trois niveaux au plus, et jamais de boucle.
create function private.category_place() returns trigger
language plpgsql set search_path = ''
as $$
declare v_up integer := new.parent_id; v_above integer := 0; v_below integer;
begin
  while v_up is not null loop
    if v_up = new.id or v_above > 3 then raise check_violation; end if;
    v_above := v_above + 1;
    select parent_id into v_up from public.categories where id = v_up;
  end loop;
  with recursive down as (
    select new.id as id, 1 as depth
    union all select c.id, d.depth + 1 from public.categories c join down d on c.parent_id = d.id where d.depth < 5
  ) select max(depth) into v_below from down;
  if v_above + v_below > 3 then raise check_violation; end if;
  return new;
end $$;
revoke all on function private.category_place() from public;
create trigger categories_place before insert or update of parent_id on public.categories
for each row execute function private.category_place();

-- Un produit garde ses catégories les plus précises : leurs parentes sont comprises d'office.
create function private.product_categories() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.category_ids) x where not exists (select 1 from public.categories where id = x)) then
    raise foreign_key_violation;
  end if;
  with recursive up as (
    select parent_id as id from public.categories where id = any (new.category_ids) and parent_id is not null
    union select c.parent_id from public.categories c join up on c.id = up.id where c.parent_id is not null
  )
  select coalesce(array_agg(x order by o), '{}') into new.category_ids
  from (select x, min(o) as o from unnest(new.category_ids) with ordinality u (x, o) group by x) d
  where not exists (select 1 from up where up.id = d.x);
  return new;
end $$;
revoke all on function private.product_categories() from public;
create trigger products_categories before insert or update of category_ids on public.products
for each row execute function private.product_categories();
update public.products set category_ids = category_ids where cardinality(category_ids) > 1;

-- Aucun produit ne perd sa catégorie : elle ne part que vide.
create function private.category_unused() returns trigger
language plpgsql set search_path = ''
as $$ begin
  if exists (select 1 from public.products where old.id = any (category_ids)) then raise foreign_key_violation; end if;
  return old;
end $$;
revoke all on function private.category_unused() from public;
create trigger categories_unused before delete on public.categories
for each row execute function private.category_unused();

-- Supprime une catégorie. Ses produits passent d'abord dans « p_to ».
create function public.delete_category(p_id integer, p_to integer default null) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  if p_to = p_id then raise check_violation; end if;
  if p_to is not null then
    update public.products set category_ids = array_replace(category_ids, p_id, p_to) where p_id = any (category_ids);
  end if;
  delete from public.categories where id = p_id;
  if not found then raise no_data_found; end if;
end $$;
revoke all on function public.delete_category(integer, integer) from public, anon;
grant execute on function public.delete_category(integer, integer) to authenticated;

create function public.order_categories(p_ids integer[]) returns void
language sql security invoker set search_path = ''
as $$ update public.categories set position = array_position(p_ids, id) where id = any (p_ids) $$;
revoke all on function public.order_categories(integer[]) from public, anon;
grant execute on function public.order_categories(integer[]) to authenticated;
