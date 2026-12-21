-- Flowlane database. Already applied to the Supabase project; kept here for reference
-- and for setting up a fresh project (run it once in the SQL Editor).
-- Every table is keyed by user_id, and row level security limits each account to its own rows.

create table public.user_settings (
  user_id         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  active_board_id text,
  theme           text not null default 'light' check (theme in ('light','dark')),
  me              text not null default 'u1',
  updated_at      timestamptz not null default now()
);

create table public.members (
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id       text not null,
  name     text not null check (name <> ''),
  color    text not null default '#6C5CE7' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  position integer not null default 0,
  primary key (user_id, id)
);

create table public.boards (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  name       text not null,
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.board_columns (
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id        text not null,
  board_id  text not null,
  title     text not null,
  position  integer not null default 0,
  collapsed boolean not null default false,
  primary key (user_id, id),
  foreign key (user_id, board_id) references public.boards (user_id, id) on delete cascade
);
create index board_columns_board_idx on public.board_columns (user_id, board_id);

create table public.tasks (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id          text not null,
  board_id    text not null,
  column_id   text not null,
  title       text not null,
  description text not null default '',
  priority    text not null default 'medium' check (priority in ('urgent','high','medium','low')),
  assignee_id text,
  due_date    date,
  labels      text[] not null default '{}',
  archived    boolean not null default false,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, board_id)    references public.boards (user_id, id) on delete cascade,
  foreign key (user_id, column_id)   references public.board_columns (user_id, id) on delete cascade,
  foreign key (user_id, assignee_id) references public.members (user_id, id) on delete set null (assignee_id)
);
create index tasks_board_idx    on public.tasks (user_id, board_id);
create index tasks_column_idx   on public.tasks (user_id, column_id);
create index tasks_assignee_idx on public.tasks (user_id, assignee_id);

create table public.checklist_items (
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id       text not null,
  task_id  text not null,
  text     text not null,
  done     boolean not null default false,
  position integer not null default 0,
  primary key (user_id, id),
  foreign key (user_id, task_id) references public.tasks (user_id, id) on delete cascade
);
create index checklist_items_task_idx on public.checklist_items (user_id, task_id);

create table public.comments (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  task_id    text not null,
  author_id  text,
  body       text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, task_id)   references public.tasks (user_id, id) on delete cascade,
  foreign key (user_id, author_id) references public.members (user_id, id) on delete set null (author_id)
);
create index comments_task_idx   on public.comments (user_id, task_id);
create index comments_author_idx on public.comments (user_id, author_id);

-- File names only; the app does not upload the files themselves.
create table public.attachments (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  task_id    text not null,
  name       text not null,
  size_bytes bigint not null default 0,
  position   integer not null default 0,
  primary key (user_id, id),
  foreign key (user_id, task_id) references public.tasks (user_id, id) on delete cascade
);
create index attachments_task_idx on public.attachments (user_id, task_id);

create table public.activity (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  board_id   text not null,
  member_id  text,
  message    text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, board_id)  references public.boards (user_id, id) on delete cascade,
  foreign key (user_id, member_id) references public.members (user_id, id) on delete set null (member_id)
);
create index activity_board_idx  on public.activity (user_id, board_id);
create index activity_member_idx on public.activity (user_id, member_id);

-- One row per account, touched on every change. Open copies of the app listen to it.
create table public.sync_state (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  changed_at timestamptz not null default now()
);

create function public.touch_sync_state() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- update only: the account itself may be the thing being deleted
    update public.sync_state set changed_at = now()
      where user_id = old.user_id and changed_at is distinct from now();
  else
    insert into public.sync_state as s (user_id, changed_at) values (new.user_id, now())
      on conflict (user_id) do update set changed_at = excluded.changed_at
      where s.changed_at is distinct from excluded.changed_at;
  end if;
  return null;
end $$;

-- Row level security, grants, policies and change triggers, the same for every table.
do $$
declare t text;
begin
  foreach t in array array['user_settings','members','boards','board_columns','tasks',
                           'checklist_items','comments','attachments','activity','sync_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "Owners read"   on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owners add"    on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owners edit"   on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "Owners delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    if t not in ('user_settings','sync_state') then
      execute format('create trigger touch_sync after insert or update or delete on public.%I for each row execute function public.touch_sync_state()', t);
    end if;
  end loop;
end $$;

-- Everything the signed-in account owns, read in one consistent snapshot.
create function public.load_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'settings',        (select to_jsonb(x) from public.user_settings x where x.user_id = (select auth.uid())),
    'members',         (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.members x where x.user_id = (select auth.uid())),
    'boards',          (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.boards x where x.user_id = (select auth.uid())),
    'board_columns',   (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.board_columns x where x.user_id = (select auth.uid())),
    'tasks',           (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.tasks x where x.user_id = (select auth.uid())),
    'checklist_items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.checklist_items x where x.user_id = (select auth.uid())),
    'comments',        (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at, x.id), '[]') from public.comments x where x.user_id = (select auth.uid())),
    'attachments',     (select coalesce(jsonb_agg(to_jsonb(x) order by x.position, x.id), '[]') from public.attachments x where x.user_id = (select auth.uid())),
    'activity',        (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from public.activity x where x.user_id = (select auth.uid()))
  )
$$;

-- Applies a list of row changes together: either all of them are stored or none.
-- Runs with the caller's own rights, so row level security still applies.
create function public.save_changes(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me      uuid := auth.uid();
  c       jsonb;
  t       text;
  cols    text;
  sets    text;
  hit     integer;
  missing jsonb := '[]';
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  for c in select value from jsonb_array_elements(changes) with ordinality order by ordinality loop
    t := c->>'table';
    if t is null or t <> all (array['members','boards','board_columns','tasks','checklist_items','comments','attachments','activity']) then
      raise exception 'Unknown table %', t;
    end if;
    if c->>'op' = 'delete' then
      execute format('delete from public.%I where user_id = $1 and id = $2', t) using me, c->>'id';
      continue;
    end if;
    select string_agg(format('%I', k), ', ' order by k),
           string_agg(format('%1$I = r.%1$I', k), ', ' order by k)
      into cols, sets
      from jsonb_object_keys(c->'values') k where k not in ('id', 'user_id');
    if c->>'op' = 'insert' then
      -- a repeated insert (its first reply was lost) becomes an update
      execute format('update public.%1$I x set %2$s from jsonb_populate_record(null::public.%1$I, $3) r where x.user_id = $1 and x.id = $2', t, sets)
        using me, c->>'id', c->'values';
      get diagnostics hit = row_count;
      if hit = 0 then
        execute format('insert into public.%1$I (user_id, id, %2$s) select $1, $2, %2$s from jsonb_populate_record(null::public.%1$I, $3)', t, cols)
          using me, c->>'id', c->'values';
      end if;
    elsif c->>'op' = 'update' then
      execute format('update public.%1$I x set %2$s from jsonb_populate_record(null::public.%1$I, $3) r where x.user_id = $1 and x.id = $2', t, sets)
        using me, c->>'id', c->'values';
      get diagnostics hit = row_count;
      if hit = 0 then
        missing := missing || jsonb_build_array(t || ':' || (c->>'id'));
      end if;
    else
      raise exception 'Unknown operation %', c->>'op';
    end if;
  end loop;
  return jsonb_build_object('at', now(), 'missing', missing);
end $$;

revoke execute on function public.load_workspace(), public.save_changes(jsonb), public.touch_sync_state() from public, anon;
grant  execute on function public.load_workspace(), public.save_changes(jsonb) to authenticated;

alter publication supabase_realtime add table public.sync_state;
