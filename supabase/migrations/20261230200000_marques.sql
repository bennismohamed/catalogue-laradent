-- Marques : une liste gérée dans l'admin. Le produit garde le nom de sa marque.
create table public.brands (
  name text primary key check (name = trim(name) and length(name) between 1 and 80)
);
-- « bisco » et « BISCO » sont une seule marque.
create unique index brands_lower_idx on public.brands (lower(name));

insert into public.brands (name)
select distinct on (lower(trim(brand))) trim(brand) from public.products where trim(brand) <> '' order by lower(trim(brand)), trim(brand);
update public.products p set brand = b.name from public.brands b where lower(trim(p.brand)) = lower(b.name) and p.brand <> b.name;

revoke all on public.brands from anon, authenticated;
grant all on public.brands to service_role;
grant select, insert, update, delete on public.brands to authenticated;
alter table public.brands enable row level security;
create policy admin_all on public.brands for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Un produit enregistré avec une marque inconnue l'ajoute à la liste.
create function private.keep_brand() returns trigger
language plpgsql set search_path = ''
as $$
declare v_name text;
begin
  new.brand = trim(new.brand);
  if new.brand <> '' then
    insert into public.brands (name) values (new.brand) on conflict do nothing;
    select name into v_name from public.brands where lower(name) = lower(new.brand);
    new.brand = coalesce(v_name, new.brand);
  end if;
  return new;
end $$;
revoke all on function private.keep_brand() from public;
create trigger products_brand before insert or update of brand on public.products
for each row execute function private.keep_brand();

-- Renomme une marque sur tous ses produits. Si le nouveau nom existe déjà, les deux sont réunies
-- seulement si « p_merge » est vrai.
create function public.rename_brand(p_old text, p_new text, p_merge boolean default false) returns text
language plpgsql security invoker set search_path = ''
as $$
declare v_new text := trim(p_new); v_same text;
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  select name into v_same from public.brands where lower(name) = lower(v_new) and name <> p_old;
  if v_same is not null then
    if not p_merge then raise unique_violation; end if;
    update public.products set brand = v_same where brand = p_old;
    delete from public.brands where name = p_old;
    return v_same;
  end if;
  update public.brands set name = v_new where name = p_old;
  if not found then raise no_data_found; end if;
  update public.products set brand = v_new where brand = p_old;
  return v_new;
end $$;
revoke all on function public.rename_brand(text, text, boolean) from public, anon;
grant execute on function public.rename_brand(text, text, boolean) to authenticated;

-- Une marque encore utilisée ne se supprime pas.
create function private.brand_unused() returns trigger
language plpgsql set search_path = ''
as $$ begin
  if exists (select 1 from public.products where brand = old.name) then raise foreign_key_violation; end if;
  return old;
end $$;
revoke all on function private.brand_unused() from public;
create trigger brands_unused before delete on public.brands
for each row execute function private.brand_unused();
