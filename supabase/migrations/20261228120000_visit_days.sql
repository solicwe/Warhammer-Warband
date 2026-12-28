-- How many visits a day and how long they last (tap "12 online" on the home page). One row of totals a day: nothing here says who came, or which visit was whose.
-- A day is a day in Thailand. Time counts only while the page is on the screen; a tab away for over 100 seconds that comes back is a new visit.
create table private.days (day date primary key, visits integer not null default 0, seconds bigint not null default 0, peak integer not null default 0);
alter table private.days enable row level security;

create or replace function public.online(me uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; before timestamptz;
begin
  delete from private.online where id in (select id from private.online where seen < now() - interval '100 seconds' for update skip locked);
  select count(*) into n from private.online;
  -- the lid keeps the table small when somebody calls it with made-up numbers
  if me is not null and n < 5000 then
    select seen into before from private.online where id = me;
    insert into private.online (id) values (me) on conflict (id) do update set seen = now();
    select count(*) into n from private.online;
    insert into private.days as d (day, visits, seconds, peak)
      values ((now() at time zone 'Asia/Bangkok')::date, (before is null)::int, coalesce(round(extract(epoch from now() - before)), 0), n)
      on conflict (day) do update set visits = d.visits + excluded.visits, seconds = d.seconds + excluded.seconds, peak = greatest(d.peak, excluded.peak);
  end if;
  return n;
end $$;

-- today, the last 7 days, all of it: [visits, minutes a visit, most at once]
create function public.visits() returns json
language sql stable security definer set search_path = '' as $$
  select json_agg(json_build_array(t.visits, t.minutes, t.peak) order by t.span)
  from (
    select s.span, coalesce(sum(d.visits), 0) visits, coalesce(round(sum(d.seconds) / 60.0 / nullif(sum(d.visits), 0), 1), 0) minutes, coalesce(max(d.peak), 0) peak
    from (values (1), (7), (1000000)) s(span)
    left join private.days d on d.day > (now() at time zone 'Asia/Bangkok')::date - s.span
    group by s.span
  ) t
$$;
revoke execute on function public.visits() from public, authenticated;
grant execute on function public.visits() to anon;
