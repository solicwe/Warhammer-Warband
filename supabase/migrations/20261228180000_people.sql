-- How many people came, not only how many visits. No number of a person is kept: the browser remembers the day of its last visit and says it, and here is only
-- "on this day, this many people whose last visit was that day". Somebody is new in a span of days when their visit before was before the span began.
create table private.people (day date, before date, n integer not null, primary key (day, before));
alter table private.people enable row level security;

create function public.came(last date) returns date
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  if last is distinct from today then
    insert into private.people as p (day, before, n)
      values (today, case when last between '2026-12-28' and today then last else '-infinity' end, 1)
      on conflict (day, before) do update set n = p.n + 1;
  end if;
  return today;
end $$;
revoke execute on function public.came(date) from public, authenticated;
grant execute on function public.came(date) to anon;

-- today, the last 7 days, all of it: [visits, minutes a visit, people]
create or replace function public.visits() returns json
language sql stable security definer set search_path = '' as $$
  select json_agg(json_build_array(t.visits, t.minutes, t.people) order by t.span)
  from (
    select s.span, coalesce(sum(d.visits), 0) visits, coalesce(round(sum(d.seconds) / 60.0 / nullif(sum(d.visits), 0), 1), 0) minutes,
      (select coalesce(sum(p.n), 0) from private.people p where p.day >= s.start and p.before < s.start) people
    from (select n span, (now() at time zone 'Asia/Bangkok')::date - n + 1 start from (values (1), (7), (1000000)) v(n)) s
    left join private.days d on d.day >= s.start
    group by s.span, s.start
  ) t
$$;
