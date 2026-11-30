begin;

create table if not exists public.redi_entrepreneur_photos (
  entrepreneur_id text primary key,
  collection text not null default 'entrepreneurs' check (collection = 'entrepreneurs'),
  photo_url text,
  image_data bytea,
  image_type text,
  updated_at timestamptz not null default now(),
  foreign key (collection, entrepreneur_id) references public.redi_records(collection, id) on delete cascade,
  check ((photo_url is not null and image_data is null and image_type is null)
      or (photo_url is null and image_data is not null and image_type in ('image/jpeg', 'image/png', 'image/webp')))
);
alter table public.redi_entrepreneur_photos enable row level security;
revoke all on public.redi_entrepreneur_photos from public, anon, authenticated;

create or replace function public.redi_set_entrepreneur_photo(p_id text, p_url text, p_base64 text, p_type text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  record_data jsonb;
  bytes bytea;
  revision timestamptz;
begin
  if public.redi_role() not in ('gis_editor', 'administrator') then
    raise exception 'GIS editor required' using errcode = '42501';
  end if;
  select data into record_data from public.redi_records
    where collection = 'entrepreneurs' and id = p_id and deleted_at is null for update;
  if not found then raise exception 'Record not found' using errcode = 'P0002'; end if;
  if not public.redi_in_scope(record_data) or
     (record_data->>'visibility' = 'confidential' and public.redi_role() <> 'administrator') then
    raise exception 'Outside geographic scope' using errcode = '42501';
  end if;
  if p_url is not null and p_base64 is not null then
    raise exception 'Choose one photo source' using errcode = '22023';
  end if;
  if p_url is not null then
    if length(p_url) > 2048 or p_url !~* '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$' then
      raise exception 'Invalid photo URL' using errcode = '22023';
    end if;
  elsif p_base64 is not null then
    if length(p_base64) > 1400000 or p_type is null or p_type not in ('image/jpeg', 'image/png', 'image/webp')
       or p_base64 !~ '^[A-Za-z0-9+/]*={0,2}$' then
      raise exception 'Invalid photo' using errcode = '22023';
    end if;
    begin
      bytes := decode(p_base64, 'base64');
    exception when invalid_parameter_value then
      raise exception 'Invalid photo' using errcode = '22023';
    end;
    if octet_length(bytes) > 1048576 or octet_length(bytes) < 12 or not (
      (p_type = 'image/jpeg' and substring(bytes from 1 for 3) = decode('ffd8ff', 'hex')) or
      (p_type = 'image/png' and substring(bytes from 1 for 8) = decode('89504e470d0a1a0a', 'hex')) or
      (p_type = 'image/webp' and substring(bytes from 1 for 4) = decode('52494646', 'hex') and substring(bytes from 9 for 4) = decode('57454250', 'hex'))
    ) then raise exception 'Invalid photo' using errcode = '22023'; end if;
  end if;

  if p_url is null and p_base64 is null then
    delete from public.redi_entrepreneur_photos where entrepreneur_id = p_id;
  else
    insert into public.redi_entrepreneur_photos(entrepreneur_id, photo_url, image_data, image_type)
    values(p_id, p_url, bytes, case when bytes is null then null else p_type end)
    on conflict (entrepreneur_id) do update
      set photo_url = excluded.photo_url, image_data = excluded.image_data,
          image_type = excluded.image_type, updated_at = now()
    returning updated_at into revision;
  end if;
  insert into public.redi_audit_events(actor_id, entity_type, entity_id, action)
    values(auth.uid(), 'entrepreneurs', p_id, 'photo_updated');
  return revision;
end;
$$;

create or replace function public.redi_get_entrepreneur_photo(p_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  select jsonb_build_object('url', p.photo_url, 'type', p.image_type, 'data', encode(p.image_data, 'base64'))
    into result from public.redi_records r join public.redi_entrepreneur_photos p on p.entrepreneur_id = r.id
    where r.collection = 'entrepreneurs' and r.id = p_id and r.deleted_at is null
      and (r.public_view is not null or public.redi_role() = 'administrator' or
        (public.redi_role() <> 'public_viewer' and coalesce(r.data->>'visibility', 'restricted') <> 'confidential'
         and public.redi_in_scope(r.data)));
  if not found then raise exception 'Photo not found' using errcode = 'P0002'; end if;
  return result;
end;
$$;

-- Add only a photo-presence flag; image bytes never travel in workspace pages.
create or replace function public.redi_workspace_page(p_offset integer, p_limit integer) returns jsonb language sql stable security definer set search_path='' as $$
 with me as (select public.redi_role() as role),
 page as (
  select r.collection,r.created_at,r.id
  from public.redi_records r cross join me
  where r.deleted_at is null and case
    when me.role='public_viewer' then r.public_view is not null
    when me.role='administrator' then true
    else r.public_view is not null or (coalesce(r.data->>'visibility','restricted')<>'confidential' and public.redi_in_scope(r.data)) end
  order by r.collection,r.created_at,r.id
  offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,500),1),2000)
 ), visible as (
  select p.collection,p.created_at,p.id,coalesce(
   case when me.role='administrator' then r.data-'publicRecord'-'publicGeometry'
        when me.role='public_viewer' then null
        when coalesce(r.data->>'visibility','restricted')<>'confidential' and public.redi_in_scope(r.data) then r.data-'publicRecord'-'publicGeometry'
   end, r.public_view) || case when p.collection='entrepreneurs' then
     jsonb_build_object('photoUpdatedAt', (select photo.updated_at from public.redi_entrepreneur_photos photo where photo.entrepreneur_id=p.id))
     else '{}'::jsonb end as data
  from page p join public.redi_records r on r.collection=p.collection and r.id=p.id cross join me
 ) select jsonb_build_object('communities',coalesce(jsonb_agg(data order by created_at,id) filter(where collection='communities'),'[]'::jsonb),'entrepreneurs',coalesce(jsonb_agg(data order by created_at,id) filter(where collection='entrepreneurs'),'[]'::jsonb),'clients',coalesce(jsonb_agg(data order by created_at,id) filter(where collection='clients'),'[]'::jsonb),'localities',coalesce(jsonb_agg(data order by created_at,id) filter(where collection='localities'),'[]'::jsonb),'count',count(*)) from visible;
$$;
revoke all on function public.redi_set_entrepreneur_photo(text,text,text,text), public.redi_get_entrepreneur_photo(text) from public, anon, authenticated;
grant execute on function public.redi_set_entrepreneur_photo(text,text,text,text) to authenticated;
grant execute on function public.redi_get_entrepreneur_photo(text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
