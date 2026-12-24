-- 013_align_poi_schema.sql
-- Forward-only reconciliation of the POI catalogue and user POI selections.
--
-- Migration-history note:
--   Remote Elixer-Dev migration versions 004-015 are occupied by capacity and
--   workload migrations. This reconciliation was originally renumbered
--   forward-only as local migration 013, but fresh remote inspection on
--   2026-12-22 found remote versions 013-015 are now also occupied by different
--   capacity migrations. This file therefore requires renumbering/reconciliation
--   before remote application; do not apply it to Elixer-Dev as version 013.
--   It preserves those capacity/workload objects, including the user_pois
--   capacity evaluation lock trigger and the selected/active status behavior
--   they depend on.
--
-- This migration:
--   * never recreates, truncates, or deletes POI tables or records;
--   * preserves existing identifiers and stored status values;
--   * aligns the catalogue updated_at column, name uniqueness, and trigger;
--   * aligns status/priority checks with the combined five-status model;
--   * normalizes the active status default for new selections;
--   * verifies the unique (user_id, poi_id) protection and indexes;
--   * reconciles ownership RLS policies without weakening authorization;
--   * validates and normalizes least-privilege table grants without touching
--     service_role. Known non-data privileges granted by Supabase default
--     privileges to authenticated (MAINTAIN, REFERENCES, TRIGGER, TRUNCATE)
--     are normalized away instead of being treated as unexpected access.
--
-- It is intentionally conservative: when an unexpected policy, constraint,
-- index, trigger, foreign key, or privilege configuration is found, it aborts
-- with an explanation instead of silently removing or rewriting it.
--
-- Transaction note:
--   Supabase CLI migration runs execute each migration file in their own
--   transaction. This file intentionally has no explicit BEGIN/COMMIT.
--   If applying it manually with psql, wrap it externally, for example:
--     psql --single-transaction -f 013_align_poi_schema.sql

-- ---------------------------------------------------------------------------
-- 0. Session-local expression normalization helper
-- ---------------------------------------------------------------------------
-- Used only to compare known policy/constraint expressions. It never creates a
-- permanent database object.
create or replace function pg_temp.elixer_normalize_expr(p_input text)
returns text
language sql
immutable
set search_path = ''
as $function$
  select regexp_replace(
    regexp_replace(
      regexp_replace(
        lower(coalesce(p_input, '')),
        '::(text|character varying|bpchar|name)',
        '',
        'g'
      ),
      '(public|pg_catalog)[.]',
      '',
      'g'
    ),
    '[\s()"]',
    '',
    'g'
  );
$function$;

-- ---------------------------------------------------------------------------
-- 1. Preconditions: required tables, columns, and column types
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_relkind "char";
  v_expected record;
begin
  select c.relkind
  into v_relkind
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'poi_catalogue';

  if v_relkind is null then
    raise exception
      'Migration 013 requires public.poi_catalogue. Create the POI tables before running it.';
  end if;

  if v_relkind not in ('r', 'p') then
    raise exception
      'Migration 013 requires public.poi_catalogue to be a table or partitioned table; found relkind %.',
      v_relkind;
  end if;

  select c.relkind
  into v_relkind
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'user_pois';

  if v_relkind is null then
    raise exception
      'Migration 013 requires public.user_pois. Create the POI tables before running it.';
  end if;

  if v_relkind not in ('r', 'p') then
    raise exception
      'Migration 013 requires public.user_pois to be a table or partitioned table; found relkind %.',
      v_relkind;
  end if;

  for v_expected in
    select *
    from (
      values
        ('id', 'uuid'),
        ('name', 'text'),
        ('description', 'text'),
        ('category', 'text'),
        ('is_active', 'boolean'),
        ('created_at', 'timestamp with time zone')
    ) as expected(column_name, data_type)
  loop
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'poi_catalogue'
        and column_name = v_expected.column_name
    ) then
      raise exception
        'Migration 013 requires public.poi_catalogue.% but the column is missing.',
        v_expected.column_name;
    end if;

    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'poi_catalogue'
        and column_name = v_expected.column_name
        and data_type = v_expected.data_type
    ) then
      raise exception
        'Migration 013 requires public.poi_catalogue.% to have type %, but it has a different type.',
        v_expected.column_name,
        v_expected.data_type;
    end if;
  end loop;

  for v_expected in
    select *
    from (
      values
        ('id', 'uuid'),
        ('user_id', 'uuid'),
        ('poi_id', 'uuid'),
        ('baseline', 'text'),
        ('target', 'text'),
        ('priority', 'text'),
        ('status', 'text'),
        ('created_at', 'timestamp with time zone'),
        ('updated_at', 'timestamp with time zone')
    ) as expected(column_name, data_type)
  loop
    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'user_pois'
        and column_name = v_expected.column_name
    ) then
      raise exception
        'Migration 013 requires public.user_pois.% but the column is missing.',
        v_expected.column_name;
    end if;

    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'user_pois'
        and column_name = v_expected.column_name
        and data_type = v_expected.data_type
    ) then
      raise exception
        'Migration 013 requires public.user_pois.% to have type %, but it has a different type.',
        v_expected.column_name,
        v_expected.data_type;
    end if;
  end loop;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'poi_catalogue'
      and column_name = 'updated_at'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'poi_catalogue'
      and column_name = 'updated_at'
      and data_type = 'timestamp with time zone'
  ) then
    raise exception
      'Migration 013 requires public.poi_catalogue.updated_at to be timestamptz when it already exists.';
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 2. poi_catalogue.updated_at
-- ---------------------------------------------------------------------------
alter table public.poi_catalogue
  add column if not exists updated_at timestamptz;

-- Only NULL values are backfilled. Existing timestamps are preserved.
update public.poi_catalogue
set updated_at = coalesce(created_at, now())
where updated_at is null;

alter table public.poi_catalogue
  alter column updated_at set default now();

alter table public.poi_catalogue
  alter column updated_at set not null;

-- ---------------------------------------------------------------------------
-- 3. Catalogue updated_at function and trigger
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_function_exists boolean;
  v_function_valid boolean;
begin
  select exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'set_poi_catalogue_updated_at'
      and p.pronargs = 0
  ) into v_function_exists;

  if not v_function_exists then
    execute $ddl$
      create function public.set_poi_catalogue_updated_at()
      returns trigger
      language plpgsql
      set search_path = ''
      as $body$
      begin
        new.updated_at = now();
        return new;
      end;
      $body$
    $ddl$;
  else
    select
      p.prokind = 'f'
      and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
      and p.prorettype = 'trigger'::regtype
      and pg_temp.elixer_normalize_expr(p.prosrc) in (
        'beginnew.updated_at=now;returnnew;end;',
        'beginnew.updated_at:=now;returnnew;end;'
      )
    into v_function_valid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'set_poi_catalogue_updated_at'
      and p.pronargs = 0;

    if not coalesce(v_function_valid, false) then
      raise exception
        'public.set_poi_catalogue_updated_at() already exists but is not the expected canonical trigger function. Resolve it manually before rerunning migration 013.';
    end if;
  end if;
end
$migration$;

do $migration$
declare
  v_trigger record;
  v_trigger_exists boolean;
begin
  for v_trigger in
    select
      t.tgname,
      t.tgenabled,
      t.tgtype,
      t.tgqual,
      coalesce(
        t.tgfoid = to_regprocedure('public.set_poi_catalogue_updated_at()'),
        false
      ) as is_canonical_function
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public'
      and c.relname = 'poi_catalogue'
      and not t.tgisinternal
      and (
        t.tgname = 'update_poi_catalogue_updated_at'
        or t.tgname ilike '%updated_at%'
        or p.proname = 'set_poi_catalogue_updated_at'
        or pg_temp.elixer_normalize_expr(p.prosrc) like '%updated_at%'
      )
  loop
    if v_trigger.tgname <> 'update_poi_catalogue_updated_at'
      or not v_trigger.is_canonical_function
      or v_trigger.tgtype <> 19
      or v_trigger.tgenabled not in ('O', 'A')
      or v_trigger.tgqual is not null
    then
      raise exception
        'Unexpected updated_at trigger "%" on public.poi_catalogue. Migration 013 requires exactly one enabled BEFORE ROW UPDATE trigger using public.set_poi_catalogue_updated_at() with no WHEN clause. Resolve the trigger manually before rerunning.',
        v_trigger.tgname;
    end if;
  end loop;

  select exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'poi_catalogue'
      and not t.tgisinternal
      and t.tgname = 'update_poi_catalogue_updated_at'
  ) into v_trigger_exists;

  if not v_trigger_exists then
    execute
      'create trigger update_poi_catalogue_updated_at '
      'before update on public.poi_catalogue '
      'for each row execute function public.set_poi_catalogue_updated_at()';
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 4. Catalogue name uniqueness
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_duplicate_groups integer;
  v_has_exact boolean;
  v_name_taken boolean;
  v_name_exact boolean;
begin
  select count(*)
  into v_duplicate_groups
  from (
    select name
    from public.poi_catalogue
    group by name
    having count(*) > 1
  ) duplicates;

  if v_duplicate_groups > 0 then
    raise exception
      'Cannot enforce unique poi_catalogue.name: % duplicate name group(s) exist. Resolve duplicates manually before running migration 013.',
      v_duplicate_groups;
  end if;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'poi_catalogue'
      and i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'name'
  ) into v_has_exact;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'poi_catalogue_name_key'
  ) into v_name_taken;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'poi_catalogue'
      and ic.relname = 'poi_catalogue_name_key'
      and i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'name'
  ) into v_name_exact;

  if v_name_taken and not v_name_exact then
    raise exception
      'Index/constraint name poi_catalogue_name_key already exists but is not the expected unique btree index on public.poi_catalogue(name). Resolve it manually before rerunning migration 013.';
  end if;

  if not v_has_exact then
    alter table public.poi_catalogue
      add constraint poi_catalogue_name_key unique (name);
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 5. Status and priority contract
-- ---------------------------------------------------------------------------
do $migration$
begin
  if exists (
    select 1
    from public.user_pois
    where status is null
      or status not in (
        'selected',
        'active',
        'paused',
        'completed',
        'archived'
      )
  ) then
    raise exception
      'public.user_pois contains status values outside the supported set (selected, active, paused, completed, archived). Migration 013 will not convert stored statuses; resolve them manually.';
  end if;

  if exists (
    select 1
    from public.user_pois
    where priority is null
      or priority not in ('low', 'medium', 'high')
  ) then
    raise exception
      'public.user_pois contains priority values outside the supported set (low, medium, high). Resolve them manually before running migration 013.';
  end if;
end
$migration$;

do $migration$
declare
  v_constraint record;
  v_column text;
  v_normalized text;
  v_drop_names text[] := array[]::text[];
  v_name text;
begin
  for v_constraint in
    select
      con.conname::text as conname,
      con.conkey,
      pg_get_expr(con.conbin, con.conrelid) as expression
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'user_pois'
      and con.contype = 'c'
      and exists (
        select 1
        from pg_attribute att
        where att.attrelid = con.conrelid
          and att.attnum = any (con.conkey)
          and att.attname in ('status', 'priority')
      )
  loop
    if coalesce(array_length(v_constraint.conkey, 1), 0) <> 1 then
      raise exception
        'Check constraint "%" on public.user_pois spans multiple columns. Migration 013 will not replace composite status/priority constraints automatically.',
        v_constraint.conname;
    end if;

    select att.attname
    into v_column
    from pg_attribute att
    where att.attrelid = 'public.user_pois'::regclass
      and att.attnum = v_constraint.conkey[1];

    v_normalized := pg_temp.elixer_normalize_expr(v_constraint.expression);

    if v_column = 'status' then
      if v_normalized not in (
        'status=anyarray[''selected'',''active'',''paused'',''completed'']',
        'status=anyarray[''active'',''paused'',''completed'',''archived'']',
        'status=anyarray[''selected'',''active'',''paused'',''completed'',''archived'']'
      ) then
        raise exception
          'Check constraint "%" is not a recognized status constraint: %. Migration 013 will not replace a custom status check automatically.',
          v_constraint.conname,
          v_constraint.expression;
      end if;
    elsif v_column = 'priority' then
      if v_normalized <> 'priority=anyarray[''low'',''medium'',''high'']' then
        raise exception
          'Check constraint "%" is not a recognized priority constraint: %. Migration 013 will not replace a custom priority check automatically.',
          v_constraint.conname,
          v_constraint.expression;
      end if;
    else
      raise exception
        'Check constraint "%" unexpectedly references column "%". Resolve it manually before running migration 013.',
        v_constraint.conname,
        v_column;
    end if;

    v_drop_names := array_append(v_drop_names, v_constraint.conname);
  end loop;

  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.user_pois'::regclass
      and conname::text = 'user_pois_status_valid'
      and conname::text <> all (v_drop_names)
  ) then
    raise exception
      'Constraint name user_pois_status_valid is already used by an unrelated constraint on public.user_pois. Resolve it manually before running migration 013.';
  end if;

  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.user_pois'::regclass
      and conname::text = 'user_pois_priority_valid'
      and conname::text <> all (v_drop_names)
  ) then
    raise exception
      'Constraint name user_pois_priority_valid is already used by an unrelated constraint on public.user_pois. Resolve it manually before running migration 013.';
  end if;

  foreach v_name in array v_drop_names
  loop
    execute format(
      'alter table public.user_pois drop constraint %I',
      v_name
    );
  end loop;

  alter table public.user_pois
    add constraint user_pois_status_valid
    check (
      status in ('selected', 'active', 'paused', 'completed', 'archived')
    );

  alter table public.user_pois
    add constraint user_pois_priority_valid
    check (priority in ('low', 'medium', 'high'));
end
$migration$;

do $migration$
declare
  v_default text;
begin
  select pg_get_expr(ad.adbin, ad.adrelid)
  into v_default
  from pg_attrdef ad
  join pg_attribute a
    on a.attrelid = ad.adrelid
    and a.attnum = ad.adnum
  where ad.adrelid = 'public.user_pois'::regclass
    and a.attname = 'status';

  if v_default is not null
    and pg_temp.elixer_normalize_expr(v_default) not in (
      '''selected''',
      '''active'''
    )
  then
    raise exception
      'public.user_pois.status has an unexpected default (%): %. Migration 013 will not silently replace it.',
      v_default,
      pg_temp.elixer_normalize_expr(v_default);
  end if;

  alter table public.user_pois
    alter column status set default 'active';

  select pg_get_expr(ad.adbin, ad.adrelid)
  into v_default
  from pg_attrdef ad
  join pg_attribute a
    on a.attrelid = ad.adrelid
    and a.attnum = ad.adnum
  where ad.adrelid = 'public.user_pois'::regclass
    and a.attname = 'priority';

  if v_default is null then
    alter table public.user_pois
      alter column priority set default 'medium';
  elsif pg_temp.elixer_normalize_expr(v_default) <> '''medium''' then
    raise exception
      'public.user_pois.priority has an unexpected default (%): %. Migration 013 will not silently replace it.',
      v_default,
      pg_temp.elixer_normalize_expr(v_default);
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 6. Unique (user_id, poi_id) protection
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_duplicate_groups integer;
  v_has_exact boolean;
  v_name_taken boolean;
  v_name_exact boolean;
begin
  select count(*)
  into v_duplicate_groups
  from (
    select user_id, poi_id
    from public.user_pois
    group by user_id, poi_id
    having count(*) > 1
  ) duplicates;

  if v_duplicate_groups > 0 then
    raise exception
      'Cannot enforce unique (user_id, poi_id) on public.user_pois: % duplicate group(s) exist. Resolve duplicates manually before running migration 013.',
      v_duplicate_groups;
  end if;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a1
      on a1.attrelid = t.oid
      and a1.attnum = i.indkey[0]
    join pg_attribute a2
      on a2.attrelid = t.oid
      and a2.attnum = i.indkey[1]
    where n.nspname = 'public'
      and t.relname = 'user_pois'
      and i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 2
      and i.indnatts = 2
      and i.indkey[0] > 0
      and i.indkey[1] > 0
      and am.amname = 'btree'
      and a1.attname = 'user_id'
      and a2.attname = 'poi_id'
  ) into v_has_exact;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'user_pois_unique_selection'
  ) into v_name_taken;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a1
      on a1.attrelid = t.oid
      and a1.attnum = i.indkey[0]
    join pg_attribute a2
      on a2.attrelid = t.oid
      and a2.attnum = i.indkey[1]
    where n.nspname = 'public'
      and t.relname = 'user_pois'
      and ic.relname = 'user_pois_unique_selection'
      and i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 2
      and i.indnatts = 2
      and i.indkey[0] > 0
      and i.indkey[1] > 0
      and am.amname = 'btree'
      and a1.attname = 'user_id'
      and a2.attname = 'poi_id'
  ) into v_name_exact;

  if v_name_taken and not v_name_exact then
    raise exception
      'Index/constraint name user_pois_unique_selection already exists but is not the expected unique btree index on public.user_pois(user_id, poi_id). Resolve it manually before rerunning migration 013.';
  end if;

  if not v_has_exact then
    alter table public.user_pois
      add constraint user_pois_unique_selection unique (user_id, poi_id);
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 7. Indexes
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_has_exact boolean;
  v_name_taken boolean;
  v_name_exact boolean;
begin
  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'poi_catalogue'
      and not i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is not null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'category'
      and pg_temp.elixer_normalize_expr(
        pg_get_expr(i.indpred, i.indrelid)
      ) = 'is_active=true'
  ) into v_has_exact;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'idx_poi_catalogue_active_category'
  ) into v_name_taken;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'poi_catalogue'
      and ic.relname = 'idx_poi_catalogue_active_category'
      and not i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is not null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'category'
      and pg_temp.elixer_normalize_expr(
        pg_get_expr(i.indpred, i.indrelid)
      ) = 'is_active=true'
  ) into v_name_exact;

  if v_name_taken and not v_name_exact then
    raise exception
      'Index idx_poi_catalogue_active_category exists but is not the expected btree index on public.poi_catalogue(category) WHERE is_active = true. Resolve it manually before rerunning migration 013.';
  end if;

  if not v_has_exact then
    execute
      'create index idx_poi_catalogue_active_category '
      'on public.poi_catalogue (category) '
      'where is_active = true';
  end if;
end
$migration$;

do $migration$
declare
  v_has_exact boolean;
  v_name_taken boolean;
  v_name_exact boolean;
begin
  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'user_pois'
      and not i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'poi_id'
  ) into v_has_exact;

  select exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'idx_user_pois_poi_id'
  ) into v_name_taken;

  select exists (
    select 1
    from pg_index i
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_class ic on ic.oid = i.indexrelid
    join pg_am am on am.oid = ic.relam
    join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
    where n.nspname = 'public'
      and t.relname = 'user_pois'
      and ic.relname = 'idx_user_pois_poi_id'
      and not i.indisunique
      and i.indisvalid
      and i.indisready
      and i.indislive
      and i.indpred is null
      and i.indnkeyatts = 1
      and i.indnatts = 1
      and i.indkey[0] > 0
      and am.amname = 'btree'
      and a.attname = 'poi_id'
  ) into v_name_exact;

  if v_name_taken and not v_name_exact then
    raise exception
      'Index idx_user_pois_poi_id exists but is not the expected btree index on public.user_pois(poi_id). Resolve it manually before rerunning migration 013.';
  end if;

  if not v_has_exact then
    execute
      'create index idx_user_pois_poi_id on public.user_pois (poi_id)';
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 8. user_pois.updated_at function and trigger
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_function_exists boolean;
  v_function_valid boolean;
begin
  select exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'set_user_pois_updated_at'
      and p.pronargs = 0
  ) into v_function_exists;

  if not v_function_exists then
    execute $ddl$
      create function public.set_user_pois_updated_at()
      returns trigger
      language plpgsql
      set search_path = ''
      as $body$
      begin
        new.updated_at = now();
        return new;
      end;
      $body$
    $ddl$;
  else
    select
      p.prokind = 'f'
      and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
      and p.prorettype = 'trigger'::regtype
      and pg_temp.elixer_normalize_expr(p.prosrc) in (
        'beginnew.updated_at=now;returnnew;end;',
        'beginnew.updated_at:=now;returnnew;end;'
      )
    into v_function_valid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'set_user_pois_updated_at'
      and p.pronargs = 0;

    if not coalesce(v_function_valid, false) then
      raise exception
        'public.set_user_pois_updated_at() already exists but is not the expected canonical trigger function. Resolve it manually before rerunning migration 013.';
    end if;
  end if;
end
$migration$;

do $migration$
declare
  v_trigger record;
  v_trigger_exists boolean;
begin
  for v_trigger in
    select
      t.tgname,
      t.tgenabled,
      t.tgtype,
      t.tgqual,
      coalesce(
        t.tgfoid = to_regprocedure('public.set_user_pois_updated_at()'),
        false
      ) as is_canonical_function
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public'
      and c.relname = 'user_pois'
      and not t.tgisinternal
      and (
        t.tgname = 'update_user_pois_updated_at'
        or t.tgname ilike '%updated_at%'
        or p.proname = 'set_user_pois_updated_at'
        or pg_temp.elixer_normalize_expr(p.prosrc) like '%updated_at%'
      )
  loop
    if v_trigger.tgname <> 'update_user_pois_updated_at'
      or not v_trigger.is_canonical_function
      or v_trigger.tgtype <> 19
      or v_trigger.tgenabled not in ('O', 'A')
      or v_trigger.tgqual is not null
    then
      raise exception
        'Unexpected updated_at trigger "%" on public.user_pois. Migration 013 requires exactly one enabled BEFORE ROW UPDATE trigger using public.set_user_pois_updated_at() with no WHEN clause. Resolve the trigger manually before rerunning.',
        v_trigger.tgname;
    end if;
  end loop;

  select exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'user_pois'
      and not t.tgisinternal
      and t.tgname = 'update_user_pois_updated_at'
  ) into v_trigger_exists;

  if not v_trigger_exists then
    execute
      'create trigger update_user_pois_updated_at '
      'before update on public.user_pois '
      'for each row execute function public.set_user_pois_updated_at()';
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 8a. Active catalogue guard for new or changed POI selections
-- ---------------------------------------------------------------------------
-- Existing selections whose catalogue entry later became inactive remain
-- readable/updateable (status, baseline, target), but a user cannot insert or
-- repoint a selection to an inactive catalogue entry.
create or replace function public.elixer_validate_user_poi_catalogue_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1
      from public.poi_catalogue pc
      where pc.id = new.poi_id
        and pc.is_active = true
    ) then
      raise exception 'Cannot select an inactive POI catalogue entry.';
    end if;
  elsif new.poi_id is distinct from old.poi_id then
    if not exists (
      select 1
      from public.poi_catalogue pc
      where pc.id = new.poi_id
        and pc.is_active = true
    ) then
      raise exception 'Cannot select an inactive POI catalogue entry.';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public.elixer_validate_user_poi_catalogue_active()
  from public, anon, authenticated;

drop trigger if exists user_pois_validate_active_catalogue on public.user_pois;

create trigger user_pois_validate_active_catalogue
before insert or update of poi_id on public.user_pois
for each row execute function public.elixer_validate_user_poi_catalogue_active();

-- ---------------------------------------------------------------------------
-- 9. Foreign-key relationships and delete behavior
-- ---------------------------------------------------------------------------
do $migration$
declare
  v_fk record;
  v_column text;
  v_user_fk_count integer := 0;
  v_poi_fk_count integer := 0;
begin
  for v_fk in
    select
      con.conname::text as conname,
      con.conkey,
      con.confkey,
      con.confrelid,
      con.convalidated,
      con.confdeltype,
      con.confupdtype,
      frel_ns.nspname as frel_schema,
      frel.relname as frel_table
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace rel_ns on rel_ns.oid = rel.relnamespace
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace frel_ns on frel_ns.oid = frel.relnamespace
    where rel_ns.nspname = 'public'
      and rel.relname = 'user_pois'
      and con.contype = 'f'
      and exists (
        select 1
        from pg_attribute att
        where att.attrelid = con.conrelid
          and att.attnum = any (con.conkey)
          and att.attname in ('user_id', 'poi_id')
      )
  loop
    if coalesce(array_length(v_fk.conkey, 1), 0) <> 1
      or coalesce(array_length(v_fk.confkey, 1), 0) <> 1
    then
      raise exception
        'Foreign key "%" on public.user_pois uses a composite key. Migration 013 requires single-column user_id and poi_id relationships.',
        v_fk.conname;
    end if;

    select att.attname
    into v_column
    from pg_attribute att
    where att.attrelid = 'public.user_pois'::regclass
      and att.attnum = v_fk.conkey[1];

    if v_column = 'user_id' then
      if v_fk.frel_schema <> 'auth'
        or v_fk.frel_table <> 'users'
        or v_fk.confdeltype <> 'c'
        or v_fk.confupdtype <> 'a'
        or not v_fk.convalidated
        or not exists (
          select 1
          from pg_attribute refatt
          where refatt.attrelid = v_fk.confrelid
            and refatt.attnum = v_fk.confkey[1]
            and refatt.attname = 'id'
        )
      then
        raise exception
          'Foreign key "%" does not match public.user_pois.user_id -> auth.users(id) ON UPDATE NO ACTION ON DELETE CASCADE as a validated constraint. Resolve it manually before running migration 013.',
          v_fk.conname;
      end if;

      v_user_fk_count := v_user_fk_count + 1;
    elsif v_column = 'poi_id' then
      if v_fk.frel_schema <> 'public'
        or v_fk.frel_table <> 'poi_catalogue'
        or v_fk.confdeltype <> 'r'
        or v_fk.confupdtype <> 'a'
        or not v_fk.convalidated
        or not exists (
          select 1
          from pg_attribute refatt
          where refatt.attrelid = v_fk.confrelid
            and refatt.attnum = v_fk.confkey[1]
            and refatt.attname = 'id'
        )
      then
        raise exception
          'Foreign key "%" does not match public.user_pois.poi_id -> public.poi_catalogue(id) ON UPDATE NO ACTION ON DELETE RESTRICT as a validated constraint. Resolve it manually before running migration 013.',
          v_fk.conname;
      end if;

      v_poi_fk_count := v_poi_fk_count + 1;
    else
      raise exception
        'Foreign key "%" unexpectedly references column "%". Resolve it manually before running migration 013.',
        v_fk.conname,
        v_column;
    end if;
  end loop;

  if v_user_fk_count <> 1 then
    raise exception
      'Expected exactly one foreign key from public.user_pois.user_id to auth.users(id), found %. Resolve it manually before running migration 013.',
      v_user_fk_count;
  end if;

  if v_poi_fk_count <> 1 then
    raise exception
      'Expected exactly one foreign key from public.user_pois.poi_id to public.poi_catalogue(id), found %. Resolve it manually before running migration 013.',
      v_poi_fk_count;
  end if;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 10. Row Level Security (enable only; FORCE ROW LEVEL SECURITY is untouched)
-- ---------------------------------------------------------------------------
alter table public.poi_catalogue enable row level security;
alter table public.user_pois enable row level security;

-- ---------------------------------------------------------------------------
-- 11. Policy reconciliation
-- ---------------------------------------------------------------------------
-- Validate every existing policy against the known historical/canonical
-- definitions before dropping anything. Unknown names, restrictive policies,
-- unexpected roles, or changed expressions abort the migration.
do $migration$
declare
  v_policy record;
begin
  for v_policy in
    select
      p.policyname::text as policyname,
      p.permissive,
      p.roles,
      upper(p.cmd) as cmd,
      p.qual,
      p.with_check,
      e.expected_cmd,
      e.expected_quals,
      e.expected_checks
    from pg_policies p
    left join (
      values
        (
          'Authenticated users can read active POIs',
          'SELECT',
          array['is_active=true']::text[],
          array[]::text[]
        ),
        (
          'Authenticated users can view active POIs',
          'SELECT',
          array['is_active=true']::text[],
          array[]::text[]
        ),
        (
          'Authenticated users can read active POI catalogue',
          'SELECT',
          array['is_active=true']::text[],
          array[]::text[]
        )
    ) as e(policyname, expected_cmd, expected_quals, expected_checks)
      on e.policyname = p.policyname::text
    where p.schemaname = 'public'
      and p.tablename = 'poi_catalogue'
  loop
    if v_policy.expected_cmd is null then
      raise exception
        'Unexpected policy "%" (command %) on public.poi_catalogue. Migration 013 will not remove unknown policies automatically; resolve it manually.',
        v_policy.policyname,
        v_policy.cmd;
    end if;

    if upper(v_policy.permissive) <> 'PERMISSIVE' then
      raise exception
        'Policy "%" on public.poi_catalogue is %, but only known PERMISSIVE read policies are supported. Resolve it manually.',
        v_policy.policyname,
        v_policy.permissive;
    end if;

    if v_policy.roles <> array['authenticated']::name[] then
      raise exception
        'Policy "%" on public.poi_catalogue applies to roles other than authenticated. Resolve it manually before running migration 013.',
        v_policy.policyname;
    end if;

    if v_policy.cmd <> v_policy.expected_cmd then
      raise exception
        'Policy "%" on public.poi_catalogue has command %, expected %. Resolve it manually before running migration 013.',
        v_policy.policyname,
        v_policy.cmd,
        v_policy.expected_cmd;
    end if;

    if v_policy.qual is null then
      if array_length(v_policy.expected_quals, 1) is not null then
        raise exception
          'Policy "%" on public.poi_catalogue is missing its expected USING expression. Resolve it manually.',
          v_policy.policyname;
      end if;
    elsif not (
      pg_temp.elixer_normalize_expr(v_policy.qual)
        = any (v_policy.expected_quals)
    ) then
      raise exception
        'Policy "%" on public.poi_catalogue has an unexpected USING expression: %. Resolve it manually.',
        v_policy.policyname,
        v_policy.qual;
    end if;

    if v_policy.with_check is null then
      if array_length(v_policy.expected_checks, 1) is not null then
        raise exception
          'Policy "%" on public.poi_catalogue is missing its expected WITH CHECK expression. Resolve it manually.',
          v_policy.policyname;
      end if;
    elsif not (
      pg_temp.elixer_normalize_expr(v_policy.with_check)
        = any (v_policy.expected_checks)
    ) then
      raise exception
        'Policy "%" on public.poi_catalogue has an unexpected WITH CHECK expression: %. Resolve it manually.',
        v_policy.policyname,
        v_policy.with_check;
    end if;
  end loop;

  for v_policy in
    select p.policyname::text as policyname
    from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'poi_catalogue'
  loop
    execute format(
      'drop policy %I on public.poi_catalogue',
      v_policy.policyname
    );
  end loop;

  execute $policy$
    create policy "Authenticated users can read active POI catalogue"
    on public.poi_catalogue
    for select
    to authenticated
    using (is_active = true)
  $policy$;
end
$migration$;

do $migration$
declare
  v_policy record;
begin
  for v_policy in
    select
      p.policyname::text as policyname,
      p.permissive,
      p.roles,
      upper(p.cmd) as cmd,
      p.qual,
      p.with_check,
      e.expected_cmd,
      e.expected_quals,
      e.expected_checks
    from pg_policies p
    left join (
      values
        (
          'Users can read their own POI selections',
          'SELECT',
          array['auth.uid=user_id']::text[],
          array[]::text[]
        ),
        (
          'Users can insert their own POI selections',
          'INSERT',
          array[]::text[],
          array['auth.uid=user_id']::text[]
        ),
        (
          'Users can update their own POI selections',
          'UPDATE',
          array['auth.uid=user_id']::text[],
          array['auth.uid=user_id']::text[]
        ),
        (
          'Users can delete their own POI selections',
          'DELETE',
          array['auth.uid=user_id']::text[],
          array[]::text[]
        ),
        (
          'Users can read their own POIs',
          'SELECT',
          array['auth.uid=user_id']::text[],
          array[]::text[]
        ),
        (
          'Users can insert their own active POIs',
          'INSERT',
          array[]::text[],
          array[
            'auth.uid=user_idandexistsselect1frompoi_cataloguewherepoi_catalogue.id=user_pois.poi_idandpoi_catalogue.is_active=true'
          ]::text[]
        ),
        (
          'Users can update their own POIs',
          'UPDATE',
          array['auth.uid=user_id']::text[],
          array['auth.uid=user_id']::text[]
        ),
        (
          'Users can view their own POI selections',
          'SELECT',
          array['auth.uid=user_id']::text[],
          array[]::text[]
        ),
        (
          'Users can create their own POI selections',
          'INSERT',
          array[]::text[],
          array[
            'auth.uid=user_idandexistsselect1frompoi_cataloguewherepoi_catalogue.id=user_pois.poi_idandpoi_catalogue.is_active=true'
          ]::text[]
        )
    ) as e(policyname, expected_cmd, expected_quals, expected_checks)
      on e.policyname = p.policyname::text
    where p.schemaname = 'public'
      and p.tablename = 'user_pois'
  loop
    if v_policy.expected_cmd is null then
      raise exception
        'Unexpected policy "%" (command %) on public.user_pois. Migration 013 will not remove unknown policies automatically; resolve it manually.',
        v_policy.policyname,
        v_policy.cmd;
    end if;

    if upper(v_policy.permissive) <> 'PERMISSIVE' then
      raise exception
        'Policy "%" on public.user_pois is %, but only known PERMISSIVE ownership policies are supported. Resolve it manually.',
        v_policy.policyname,
        v_policy.permissive;
    end if;

    if v_policy.roles <> array['authenticated']::name[] then
      raise exception
        'Policy "%" on public.user_pois applies to roles other than authenticated. Resolve it manually before running migration 013.',
        v_policy.policyname;
    end if;

    if v_policy.cmd <> v_policy.expected_cmd then
      raise exception
        'Policy "%" on public.user_pois has command %, expected %. Resolve it manually before running migration 013.',
        v_policy.policyname,
        v_policy.cmd,
        v_policy.expected_cmd;
    end if;

    if v_policy.qual is null then
      if array_length(v_policy.expected_quals, 1) is not null then
        raise exception
          'Policy "%" on public.user_pois is missing its expected USING expression. Resolve it manually.',
          v_policy.policyname;
      end if;
    elsif not (
      pg_temp.elixer_normalize_expr(v_policy.qual)
        = any (v_policy.expected_quals)
    ) then
      raise exception
        'Policy "%" on public.user_pois has an unexpected USING expression: %. Resolve it manually.',
        v_policy.policyname,
        v_policy.qual;
    end if;

    if v_policy.with_check is null then
      if array_length(v_policy.expected_checks, 1) is not null then
        raise exception
          'Policy "%" on public.user_pois is missing its expected WITH CHECK expression. Resolve it manually.',
          v_policy.policyname;
      end if;
    elsif not (
      pg_temp.elixer_normalize_expr(v_policy.with_check)
        = any (v_policy.expected_checks)
    ) then
      raise exception
        'Policy "%" on public.user_pois has an unexpected WITH CHECK expression: %. Resolve it manually.',
        v_policy.policyname,
        v_policy.with_check;
    end if;
  end loop;

  for v_policy in
    select p.policyname::text as policyname
    from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'user_pois'
  loop
    execute format(
      'drop policy %I on public.user_pois',
      v_policy.policyname
    );
  end loop;

  execute $policy$
    create policy "Users can view their own POI selections"
    on public.user_pois
    for select
    to authenticated
    using (auth.uid() = user_id)
  $policy$;

  execute $policy$
    create policy "Users can create their own POI selections"
    on public.user_pois
    for insert
    to authenticated
    with check (
      auth.uid() = user_id
      and exists (
        select 1
        from public.poi_catalogue
        where poi_catalogue.id = user_pois.poi_id
          and poi_catalogue.is_active = true
      )
    )
  $policy$;

  execute $policy$
    create policy "Users can update their own POI selections"
    on public.user_pois
    for update
    to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id)
  $policy$;

  execute $policy$
    create policy "Users can delete their own POI selections"
    on public.user_pois
    for delete
    to authenticated
    using (auth.uid() = user_id)
  $policy$;
end
$migration$;

-- ---------------------------------------------------------------------------
-- 12. Least-privilege grants
-- ---------------------------------------------------------------------------
-- Validate the current table and column ACLs first. Unexpected PUBLIC, anon,
-- authenticated DML, or other-role access aborts instead of being silently
-- revoked. Existing service_role grants are preserved. Supabase's default
-- non-data table privileges for authenticated (MAINTAIN, REFERENCES, TRIGGER,
-- TRUNCATE) are recognized as normal defaults and removed by the REVOKE below.
do $migration$
declare
  v_table text;
  v_required text[];
  v_acl record;
begin
  foreach v_table in array array['poi_catalogue', 'user_pois']
  loop
    if v_table = 'poi_catalogue' then
      v_required := array['SELECT'];
    else
      v_required := array['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
    end if;

    for v_acl in
      select
        coalesce(r.rolname, 'PUBLIC') as grantee,
        pg_get_userbyid(c.relowner) as owner,
        acl.privilege_type,
        acl.is_grantable
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(
        coalesce(c.relacl, array[]::aclitem[])
      ) acl
      left join pg_roles r on r.oid = acl.grantee
      where n.nspname = 'public'
        and c.relname = v_table
    loop
      if v_acl.grantee = v_acl.owner then
        continue;
      end if;

      if v_acl.grantee = 'service_role' then
        continue;
      end if;

      if v_acl.grantee = 'PUBLIC' then
        raise exception
          'Public schema object public.% has a PUBLIC table privilege (%). Migration 013 will not silently revoke it; resolve it manually.',
          v_table,
          v_acl.privilege_type;
      end if;

      if v_acl.grantee = 'anon' then
        raise exception
          'Public schema object public.% has an anon table privilege (%). Migration 013 will not silently revoke it; resolve it manually.',
          v_table,
          v_acl.privilege_type;
      end if;

      if v_acl.grantee = 'authenticated' then
        if v_acl.is_grantable then
          raise exception
            'Role authenticated has grant option (%) on public.%. Resolve it manually before running migration 013.',
            v_acl.privilege_type,
            v_table;
        end if;

        if upper(v_acl.privilege_type) = any (v_required) then
          continue;
        end if;

        -- Supabase default privileges grant these non-data privileges on
        -- tables created by the migration role. They are not data access and
        -- are normalized away by the REVOKE below.
        if upper(v_acl.privilege_type) in (
          'MAINTAIN',
          'REFERENCES',
          'TRIGGER',
          'TRUNCATE'
        ) then
          continue;
        end if;

        raise exception
          'Role authenticated has unexpected privilege % on public.%. Resolve it manually before running migration 013.',
          v_acl.privilege_type,
          v_table;
      end if;

      raise exception
        'Unexpected role "%" has privilege % on public.%. Migration 013 will not silently revoke it; resolve it manually.',
        v_acl.grantee,
        v_acl.privilege_type,
        v_table;
    end loop;

    for v_acl in
      select
        coalesce(r.rolname, 'PUBLIC') as grantee,
        pg_get_userbyid(c.relowner) as owner,
        a.attname,
        acl.privilege_type
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(
        coalesce(a.attacl, array[]::aclitem[])
      ) acl
      left join pg_roles r on r.oid = acl.grantee
      where n.nspname = 'public'
        and c.relname = v_table
        and not a.attisdropped
        and a.attacl is not null
    loop
      if v_acl.grantee = v_acl.owner then
        continue;
      end if;

      if v_acl.grantee = 'service_role' then
        continue;
      end if;

      raise exception
        'Unexpected column privilege % for role "%" on public.%.% . Migration 013 will not silently revoke it; resolve it manually.',
        v_acl.privilege_type,
        v_acl.grantee,
        v_table,
        v_acl.attname;
    end loop;

    execute format(
      'revoke all on table public.%I from public',
      v_table
    );
    execute format(
      'revoke all on table public.%I from anon',
      v_table
    );
    execute format(
      'revoke all on table public.%I from authenticated',
      v_table
    );

    if v_table = 'poi_catalogue' then
      execute format(
        'grant select on table public.%I to authenticated',
        v_table
      );
    else
      execute format(
        'grant select, insert, update, delete on table public.%I to authenticated',
        v_table
      );
    end if;
  end loop;
end
$migration$;






