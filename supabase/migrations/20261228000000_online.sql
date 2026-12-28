-- How many people have the site open ("12 online" on the home page, src/ui/online.ts). The only thing a visitor can do here is call online().
-- A row is a random number that lives as long as the browser tab and is deleted 100 seconds after its last call: no name, no army, no address.
create schema private;
create unlogged table private.online (id uuid primary key, seen timestamptz not null default now());
alter table private.online enable row level security;

create function public.online(me uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from private.online where id in (select id from private.online where seen < now() - interval '100 seconds' for update skip locked);
  select count(*) into n from private.online;
  -- the lid keeps the table small when somebody calls it with made-up numbers
  if me is not null and n < 5000 then
    insert into private.online (id) values (me) on conflict (id) do update set seen = now();
  end if;
  select count(*) into n from private.online;
  return n;
end $$;
revoke execute on function public.online(uuid) from public, authenticated;
grant execute on function public.online(uuid) to anon;
