-- Prix facultatif, en dirhams. Vide pour tous : seul l'admin en met un.
alter table public.products add column price numeric(10, 2) check (price > 0);

create or replace function public.catalogue() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'banners', (
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'image', image, 'link', link) order by position, id), '[]')
      from public.banners where active),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'parent', parent_id, 'name', name, 'slug', slug) order by position, id), '[]')
      from public.categories),
    'products', (
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'slug', slug, 'name', name, 'brand', brand,
        'options', options, 'images', images, 'cats', category_ids)
        || case when price is null then '{}'::jsonb else jsonb_build_object('price', price) end order by id desc), '[]')
      from public.products where active)
  )
$$;

-- Range plusieurs produits d'un coup : les sort de « p_from » (et de ses sous-catégories), puis les met dans « p_to ».
-- Aucun produit n'est supprimé.
create function public.arrange_products(p_ids integer[], p_from integer, p_to integer) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare v_out integer[]; v_count integer;
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  with recursive down as (
    select id from public.categories where id = p_from
    union select c.id from public.categories c join down on c.parent_id = down.id
  ) select coalesce(array_agg(id), '{}') into v_out from down;
  update public.products set category_ids =
    (select coalesce(array_agg(x order by o), '{}') from unnest(category_ids) with ordinality u (x, o) where x <> all (v_out))
    || case when p_to is null then '{}'::integer[] else array[p_to] end
  where id = any (p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.arrange_products(integer[], integer, integer) from public, anon;
grant execute on function public.arrange_products(integer[], integer, integer) to authenticated;
