-- 0100 Views that are kept (docs/05 SEC-2.1, SEC-5.1 and SEC-5.3, decision 0041 D31): the filters
-- in the address of a page under a name, for the person who keeps them or for the whole team, and
-- the view each person has a page show first.
-- Rollback note: drop table ops.first_view, then ops.kept_view (their policies and grants go with
-- them). Every view that was kept is lost with the tables; no record of the book is.

----------------------------------------------------------------------------------------------
-- ops.kept_view: one row per view. It holds what the address says and never what the list holds:
-- whoever opens it reads the list with their own rights. A filter may name a record by its id, and
-- a shared view reaches people outside that record's wall, so the API leaves out of a view each
-- filter whose record its reader may not see and only says how many it left out
-- (apps/api/src/views).
----------------------------------------------------------------------------------------------
create table ops.kept_view (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references core.app_user (id),
  -- The page the view is of, as its address has it: "/portfolio/vehicles".
  page text not null check (page ~ '^(/[a-z-]+)+$' and char_length(page) <= 100),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  -- The filters by the names the address has for them: {"status": "all", "sort": "-nav"}.
  filters jsonb not null check (jsonb_typeof(filters) = 'object'),
  is_shared boolean not null default false,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  row_version integer not null default 1,
  -- What the first view of a page refers to, so it is always a view of that page.
  constraint kept_view_page_key unique (id, page)
);
-- A person tells their own views of a page apart by name.
create unique index kept_view_name_key on ops.kept_view (owner_id, page, lower(name));
create index kept_view_shared_idx on ops.kept_view (page) where is_shared;
call pb.add_standard_columns_trigger('ops.kept_view');

comment on table ops.kept_view is
  'A view of a list that a person keeps: the filters of its page under a name, their own or shared with the team.';

----------------------------------------------------------------------------------------------
-- ops.first_view: the view a page shows a person first, their own or one shared with them. The row
-- goes with the view.
----------------------------------------------------------------------------------------------
create table ops.first_view (
  user_id uuid not null references core.app_user (id),
  page text not null,
  view_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, page),
  foreign key (view_id, page) references ops.kept_view (id, page) on delete cascade
);
create index first_view_view_idx on ops.first_view (view_id);

comment on table ops.first_view is 'The kept view a page shows a person first.';

----------------------------------------------------------------------------------------------
-- Grants and row-level security (SEC-5.1): a person's own views and the shared ones are read, and
-- only its owner changes or removes a view. The first view of a page is its person's alone. Who is
-- asking is the same for every row, so it is asked once for a query (migration 0068).
----------------------------------------------------------------------------------------------
grant select, insert, delete on ops.kept_view to pb_app;
grant update (name, filters, is_shared) on ops.kept_view to pb_app;
alter table ops.kept_view enable row level security;
alter table ops.kept_view force row level security;
create policy read_own_or_shared on ops.kept_view for select to pb_app
  using ((select pb.is_authenticated())
    and (is_shared or owner_id = (select pb.current_user_id())));
create policy keep_own on ops.kept_view for insert to pb_app
  with check ((select pb.is_authenticated()) and owner_id = (select pb.current_user_id()));
create policy change_own on ops.kept_view for update to pb_app
  using ((select pb.is_authenticated()) and owner_id = (select pb.current_user_id()))
  with check (owner_id = (select pb.current_user_id()));
create policy remove_own on ops.kept_view for delete to pb_app
  using ((select pb.is_authenticated()) and owner_id = (select pb.current_user_id()));

grant select, insert, delete on ops.first_view to pb_app;
grant update (view_id) on ops.first_view to pb_app;
alter table ops.first_view enable row level security;
alter table ops.first_view force row level security;
create policy read_own on ops.first_view for select to pb_app
  using ((select pb.is_authenticated()) and user_id = (select pb.current_user_id()));
-- The view has to be one the person may read: a reference alone would answer for any that exists.
create policy choose_own on ops.first_view for insert to pb_app
  with check ((select pb.is_authenticated()) and user_id = (select pb.current_user_id())
    and exists (select 1 from ops.kept_view v where v.id = first_view.view_id));
create policy change_own on ops.first_view for update to pb_app
  using ((select pb.is_authenticated()) and user_id = (select pb.current_user_id()))
  with check (user_id = (select pb.current_user_id())
    and exists (select 1 from ops.kept_view v where v.id = first_view.view_id));
create policy remove_own on ops.first_view for delete to pb_app
  using ((select pb.is_authenticated()) and user_id = (select pb.current_user_id()));
