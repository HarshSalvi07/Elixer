-- 016_seed_coins_streaks_config.sql
-- Initial authoritative task configuration for Elixer's daily task engine.
--
-- The codebase had no pre-existing task catalogue or reward configuration
-- before migration 014. These rows establish the initial task definitions and
-- approved app settings (price, weekly limit, expiry window, reminder offsets).
--
-- Task reward amounts have not been approved. reward_coins is therefore NULL
-- for every seeded task: tasks still generate and affect streaks, but completing
-- an unconfigured task awards no coins. Rewards remain independently
-- configurable in task_definitions, with mandatory rewards required to be
-- strictly higher than optional rewards when both are configured.

insert into public.app_settings (key, value)
values
  ('protected_break_price_coins', '300'::jsonb),
  ('weekly_protected_break_limit', '2'::jsonb),
  ('coin_expiry_days', '14'::jsonb),
  ('coin_expiry_notification_days', '[3, 2, 1, 0]'::jsonb)
on conflict (key) do nothing;

-- Preserve any reward amounts that were approved after the initial seed.
insert into public.task_definitions (
  code,
  poi_id,
  title,
  description,
  is_mandatory,
  reward_coins,
  is_active
)
values
  (
    'diet.mandatory.daily_nutrition_plan',
    '860c0f14-7e47-5f11-83ef-b15064e7fdae',
    'Follow today''s nutrition plan',
    'Complete your core daily dietary commitment for Diet.',
    true,
    null,
    true
  ),
  (
    'diet.optional.hydration_note',
    '860c0f14-7e47-5f11-83ef-b15064e7fdae',
    'Log a hydration or mindful eating note',
    'Optional extra growth activity for Diet.',
    false,
    null,
    true
  ),
  (
    'sports.mandatory.daily_session',
    '1abdbde8-fb6d-5815-bce5-c47c39b73a13',
    'Complete today''s sports session',
    'Complete your core daily sports commitment.',
    true,
    null,
    true
  ),
  (
    'sports.optional.mobility_drill',
    '1abdbde8-fb6d-5815-bce5-c47c39b73a13',
    'Add a short mobility or recovery drill',
    'Optional extra growth activity for Sports.',
    false,
    null,
    true
  ),
  (
    'self_learning.mandatory.focused_block',
    '759abce1-bb8a-5c75-8131-ab997466728b',
    'Complete today''s focused learning block',
    'Complete your core daily learning commitment.',
    true,
    null,
    true
  ),
  (
    'self_learning.optional.bonus_resource',
    '759abce1-bb8a-5c75-8131-ab997466728b',
    'Explore one bonus learning resource',
    'Optional extra growth activity for Self Learning.',
    false,
    null,
    true
  ),
  (
    'physique.mandatory.daily_training',
    'fd9ff314-0bdc-5420-80b9-d880dfe0b10a',
    'Complete today''s physique training',
    'Complete your core daily physical training commitment.',
    true,
    null,
    true
  ),
  (
    'physique.optional.form_check',
    'fd9ff314-0bdc-5420-80b9-d880dfe0b10a',
    'Log a recovery or form check',
    'Optional extra growth activity for Physique.',
    false,
    null,
    true
  ),
  (
    'psychology.mandatory.mindset_practice',
    'a0048224-e8b8-5070-94e6-518c6a9c6b19',
    'Complete today''s mindset practice',
    'Complete your core daily psychological wellbeing practice.',
    true,
    null,
    true
  ),
  (
    'psychology.optional.reflection_note',
    'a0048224-e8b8-5070-94e6-518c6a9c6b19',
    'Record a short reflection or gratitude note',
    'Optional extra growth activity for Psychology.',
    false,
    null,
    true
  ),
  (
    'academics.mandatory.study_target',
    '11939299-ed13-5517-aad0-da616ac52378',
    'Finish today''s study target',
    'Complete your core daily academic commitment.',
    true,
    null,
    true
  ),
  (
    'academics.optional.extra_review',
    '11939299-ed13-5517-aad0-da616ac52378',
    'Review one extra concept or practice question',
    'Optional extra growth activity for Academics.',
    false,
    null,
    true
  ),
  (
    'personal_finance.mandatory.budget_tracking',
    'a7c3650d-c224-57c4-b876-a997a73d5e75',
    'Track today''s spending and follow your budget',
    'Complete your core daily personal finance commitment.',
    true,
    null,
    true
  ),
  (
    'personal_finance.optional.finance_tip',
    'a7c3650d-c224-57c4-b876-a997a73d5e75',
    'Review one financial literacy tip',
    'Optional extra growth activity for Personal Finance.',
    false,
    null,
    true
  )
on conflict (code) do update
set
  poi_id = excluded.poi_id,
  title = excluded.title,
  description = excluded.description,
  is_mandatory = excluded.is_mandatory,
  is_active = excluded.is_active,
  updated_at = now();
