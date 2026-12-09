begin;

drop function public.steam_stats_sync(text, text, uuid, uuid, bigint, jsonb) restrict;

drop table public.steam_stat_observations restrict;
drop table public.steam_stat_definitions restrict;
drop table public.steam_player_stats restrict;

-- The statistics lease and cursor lived in this checkpoint. Dropping the
-- columns also removes their column grants and the checkpoint check constraint.
alter table public.steam_profile
  drop column stats_checkpoint restrict,
  drop column stats_sweep_completed_at restrict;

commit;
