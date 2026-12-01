begin;

create schema if not exists workshop_private;
revoke all on schema workshop_private from public, anon, authenticated;

create table public.workshop_survey_forms (
  phase text primary key check (phase in ('before', 'after')),
  definition jsonb not null
);
alter table public.workshop_survey_forms enable row level security;
revoke all on public.workshop_survey_forms from public, anon, authenticated;
grant select on public.workshop_survey_forms to anon, authenticated;
create policy workshop_forms_read on public.workshop_survey_forms for select to anon, authenticated using (true);

create table public.workshop_survey_responses (
  id uuid primary key,
  phase text not null references public.workshop_survey_forms (phase),
  source text not null default 'web' check (source in ('web', 'excel')),
  source_row integer,
  received_at timestamptz not null default now(),
  fields jsonb not null check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) < 64000),
  check ((source = 'excel' and source_row >= 2 and source_row is not null)
      or (source = 'web' and source_row is null))
);
create unique index workshop_survey_excel_row on public.workshop_survey_responses (phase, source_row)
  where source = 'excel';
alter table public.workshop_survey_responses enable row level security;
revoke all on public.workshop_survey_responses from public, anon, authenticated;
grant insert (id, phase, fields) on public.workshop_survey_responses to anon, authenticated;

create function public.workshop_survey_valid(payload jsonb, survey_phase text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce((
    select jsonb_typeof(payload) = 'object'
      and not exists (
        select 1 from jsonb_object_keys(payload) as k(key)
        where not exists (select 1 from jsonb_array_elements(f.definition) q where q->>'key' = k.key)
      )
      and not exists (
        select 1 from jsonb_array_elements(f.definition) q
        cross join lateral (select payload -> (q->>'key') as value) v
        where case q->>'kind'
          when 'timestamp' then v.value is not null
          when 'text' then not (
            coalesce(jsonb_typeof(v.value) = 'string'
              and char_length(btrim(v.value #>> '{}')) between 1 and (q->>'limit')::int, false)
            or (not (q->>'required')::boolean and v.value is null)
          )
          when 'single' then not coalesce(jsonb_typeof(v.value) = 'string'
              and (q->'options') ? (v.value #>> '{}'), false)
          when 'multiple' then case when jsonb_typeof(v.value) = 'array' then
            jsonb_array_length(v.value) not between 1 and (q->>'limit')::int
            or exists (select 1 from jsonb_array_elements(v.value) a
              where jsonb_typeof(a) <> 'string' or not ((q->'options') ? (a #>> '{}')))
            or (select count(distinct a) from jsonb_array_elements(v.value) a) <> jsonb_array_length(v.value)
            or (jsonb_array_length(v.value) > 1 and v.value ? 'Không gặp khó khăn đáng kể.')
            else true end
          else true end
      )
    from public.workshop_survey_forms f where f.phase = survey_phase
  ), false);
$$;
revoke all on function public.workshop_survey_valid(jsonb, text) from public;
grant execute on function public.workshop_survey_valid(jsonb, text) to anon, authenticated;
create policy workshop_responses_insert on public.workshop_survey_responses for insert to anon, authenticated
  with check (source = 'web' and source_row is null and public.workshop_survey_valid(fields, phase));

create table public.workshop_survey_totals (
  phase text primary key references public.workshop_survey_forms (phase),
  responses integer not null,
  decided integer not null,
  decided_n integer not null,
  verify integer not null,
  verify_n integer not null,
  backup integer not null,
  backup_n integer not null
);
alter table public.workshop_survey_totals enable row level security;
revoke all on public.workshop_survey_totals from public, anon, authenticated;
grant select on public.workshop_survey_totals to anon, authenticated;
create policy workshop_totals_read on public.workshop_survey_totals for select to anon, authenticated using (true);

create function workshop_private.workshop_count_responses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workshop_survey_totals as totals
    (phase, responses, decided, decided_n, verify, verify_n, backup, backup_n)
  select phase, count(*),
    count(*) filter (where rtrim(btrim(fields->>'E'), '.') = 'Đã xác định tương đối chắc chắn một ngành, nghề phù hợp'),
    count(*) filter (where nullif(btrim(fields->>'E'), '') is not null),
    count(*) filter (where rtrim(btrim(fields->>'AC'), '.') = 'Kiểm chứng thông tin qua nhiều nguồn đáng tin cậy, đối chiếu với năng lực và định hướng của bản thân'),
    count(*) filter (where nullif(btrim(fields->>'AC'), '') is not null),
    count(*) filter (where rtrim(btrim(fields->>'AI'), '.') = 'Đã xây dựng phương án dự phòng cụ thể'),
    count(*) filter (where nullif(btrim(fields->>'AI'), '') is not null)
  from submitted group by phase
  on conflict (phase) do update set
    responses = totals.responses + excluded.responses,
    decided = totals.decided + excluded.decided,
    decided_n = totals.decided_n + excluded.decided_n,
    verify = totals.verify + excluded.verify,
    verify_n = totals.verify_n + excluded.verify_n,
    backup = totals.backup + excluded.backup,
    backup_n = totals.backup_n + excluded.backup_n;
  return null;
end;
$$;
revoke all on function workshop_private.workshop_count_responses() from public, anon, authenticated;
create trigger workshop_totals_on_insert after insert on public.workshop_survey_responses
  referencing new table as submitted for each statement execute function workshop_private.workshop_count_responses();
commit;
