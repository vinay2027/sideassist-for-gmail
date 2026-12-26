-- SideAssist for Gmail: tables for Supabase (Postgres).
-- Run once in the Supabase SQL Editor. Only n8n uses these tables, with the service role key.

create schema if not exists extensions;
create extension if not exists vector with schema extensions;

-- 1. People who can use the assistant
create table if not exists public.assistant_users (
  email      text primary key check (email = lower(email)),
  name       text not null,
  team       text not null default 'success',
  access     text not null default 'own' check (access in ('own', 'all')),
  crm_name   text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
comment on column public.assistant_users.team is 'Matches a team name in the Settings node of the Front door';
comment on column public.assistant_users.access is 'all = every client. own = only clients where the person is owner or account manager';
comment on column public.assistant_users.crm_name is 'Exact value used for this person in the HubSpot company property account_manager. Must be unique to the person';

-- 2. Writing skills: how the assistant writes
create table if not exists public.assistant_skills (
  name       text not null,
  category   text not null default 'all',
  skill_text text not null,
  active     boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (name, category)
);
comment on table public.assistant_skills is 'The row with category all is always used. A row with a client category is added after it';

-- 3. Knowledge base for RAG: what the assistant knows
create table if not exists public.assistant_knowledge (
  id         bigint generated always as identity primary key,
  category   text not null default 'all',
  title      text not null,
  section    text not null default '',
  body       text not null,
  embedding  extensions.vector(1536),
  updated_at timestamptz not null default now(),
  search     tsvector generated always as (
    to_tsvector('english'::regconfig, title || ' ' || section || ' ' || body)
  ) stored
);
create index if not exists assistant_knowledge_search_idx on public.assistant_knowledge using gin (search);
create index if not exists assistant_knowledge_document_idx on public.assistant_knowledge (category, title);

-- 4. Run history and AI cost. Holds no email text
create table if not exists public.assistant_runs (
  id                 bigint generated always as identity primary key,
  created_at         timestamptz not null default now(),
  person_email       text,
  action             text,
  status             text,
  hubspot_company_id text,
  ai_calls           jsonb not null default '[]',
  cost_usd           numeric not null default 0
);
create index if not exists assistant_runs_created_idx on public.assistant_runs (created_at);

-- RAG search. Makes two ranked lists, one by meaning and one by words, and joins them.
-- A passage that is high in both lists comes first. Without p_embedding it searches by words only.
create or replace function public.assistant_search_knowledge(
  p_question text, p_embedding text default null, p_category text default 'all',
  p_limit int default 6, p_min_similarity float8 default 0.25
)
returns table (title text, section text, body text, score float8)
language sql stable
set search_path = ''
as $$
  with asked as (
    select
      (select string_agg('''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || '''', ' | ')::tsquery
       from unnest(to_tsvector('english'::regconfig, left(coalesce(p_question, ''), 2000)))) as words,
      p_embedding::extensions.vector(1536) as meaning
  ),
  by_words as (
    select k.id, row_number() over (order by ts_rank(k.search, a.words) desc, k.id) as place
    from public.assistant_knowledge k, asked a
    where k.category in ('all', p_category) and k.search @@ a.words
    order by place limit 30
  ),
  close as (
    select k.id, k.embedding operator(extensions.<=>) a.meaning as distance
    from public.assistant_knowledge k, asked a
    where k.category in ('all', p_category) and k.embedding is not null and a.meaning is not null
  ),
  by_meaning as (
    select c.id, row_number() over (order by c.distance, c.id) as place
    from close c where 1 - c.distance >= p_min_similarity
    order by place limit 30
  )
  select k.title, k.section, left(k.body, 2000),
    (coalesce(1.0 / (60 + m.place), 0) + coalesce(1.0 / (60 + w.place), 0))::float8
  from by_meaning m
  full join by_words w on w.id = m.id
  join public.assistant_knowledge k on k.id = coalesce(m.id, w.id)
  order by 4 desc, k.id
  limit least(greatest(coalesce(p_limit, 6), 1), 10);
$$;

-- Saves one document. The old passages with the same title and category are replaced in the same step
create or replace function public.assistant_save_document(p_title text, p_category text, p_chunks jsonb)
returns int
language plpgsql
set search_path = ''
as $$
declare saved int;
begin
  if coalesce(trim(p_title), '') = '' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'A title and at least one passage are needed';
  end if;
  delete from public.assistant_knowledge k where k.title = p_title and k.category = p_category;
  insert into public.assistant_knowledge (category, title, section, body, embedding)
  select p_category, p_title, coalesce(c.value ->> 'section', ''), c.value ->> 'body', (c.value ->> 'embedding')::extensions.vector(1536)
  from jsonb_array_elements(p_chunks) with ordinality as c(value, n)
  order by c.n;
  get diagnostics saved = row_count;
  return saved;
end;
$$;

-- No access for browsers or signed-in app users: row level security is on and has no policies
alter table public.assistant_users enable row level security;
alter table public.assistant_skills enable row level security;
alter table public.assistant_knowledge enable row level security;
alter table public.assistant_runs enable row level security;
revoke all on public.assistant_users, public.assistant_skills, public.assistant_knowledge, public.assistant_runs from anon, authenticated;
revoke all on function public.assistant_search_knowledge(text, text, text, int, float8) from public, anon, authenticated;
revoke all on function public.assistant_save_document(text, text, jsonb) from public, anon, authenticated;
grant select on public.assistant_users, public.assistant_skills to service_role;
grant select, insert, delete on public.assistant_knowledge to service_role;
grant insert on public.assistant_runs to service_role;
grant execute on function public.assistant_search_knowledge(text, text, text, int, float8) to service_role;
grant execute on function public.assistant_save_document(text, text, jsonb) to service_role;
