-- =============================================================================
-- 054_rate_price_checks.sql
-- Slim price-check tickets for MCP rates_search / rates_price_check.
-- One row per shown plan. id is rate_ref. RateKey stays on the server.
-- Studio trip shops still use rate_search_events + rate_search_results.
-- Depends on: 012 (trips), 001 (team_members), 018 (agent_cleanup).
-- Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.rate_price_checks (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id            uuid NOT NULL,
  requested_by_id    uuid REFERENCES public.team_members (id) ON DELETE SET NULL,
  trip_id            uuid REFERENCES public.trips (id) ON DELETE CASCADE,
  destination_text   text,
  sabre_hotel_code   text,
  hotel_name         text NOT NULL,
  room_title         text NOT NULL,
  rate_plan_name     text,
  rate_key           text,
  combo_rate_keys    jsonb NOT NULL DEFAULT '[]'::jsonb,
  currency           text NOT NULL,
  cost_on_file       numeric NOT NULL,
  check_in           date NOT NULL,
  check_out          date NOT NULL,
  adults             integer NOT NULL,
  children           integer NOT NULL DEFAULT 0,
  rooms              integer NOT NULL,
  child_ages         integer[] NOT NULL DEFAULT '{}'::integer[],
  rate_source_code   text NOT NULL,
  booking_key        text,
  cost_today         numeric,
  price_checked_at   timestamptz,
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  hotel_index        integer NOT NULL DEFAULT 0,
  option_index       integer NOT NULL DEFAULT 0,

  CONSTRAINT rate_price_checks_hotel_name_not_blank
    CHECK (length(trim(hotel_name)) > 0),
  CONSTRAINT rate_price_checks_room_title_not_blank
    CHECK (length(trim(room_title)) > 0),
  CONSTRAINT rate_price_checks_cost_on_file_non_negative
    CHECK (cost_on_file >= 0),
  CONSTRAINT rate_price_checks_cost_today_non_negative
    CHECK (cost_today IS NULL OR cost_today >= 0),
  CONSTRAINT rate_price_checks_party_valid
    CHECK (adults >= 1 AND children >= 0 AND rooms >= 1),
  CONSTRAINT rate_price_checks_dates_ordered
    CHECK (check_out > check_in),
  CONSTRAINT rate_price_checks_combo_array
    CHECK (jsonb_typeof(combo_rate_keys) = 'array'),
  CONSTRAINT rate_price_checks_currency_iso
    CHECK (currency ~ '^[A-Z]{3}$')
);

COMMENT ON TABLE public.rate_price_checks IS
  'One MCP shop plan. The row id is rate_ref for rates_price_check. RateKey stays server-side.';
COMMENT ON COLUMN public.rate_price_checks.shop_id IS
  'Groups every plan from one rates_search call. Not a second table.';
COMMENT ON COLUMN public.rate_price_checks.rate_key IS
  'Sabre RateKey for Price Check. Never returned to the host.';
COMMENT ON COLUMN public.rate_price_checks.combo_rate_keys IS
  'Per-room RateKeys when one shown rate covers mixed occupancy.';
COMMENT ON COLUMN public.rate_price_checks.expires_at IS
  'Price check reads this ticket until then. A new shop for the same stay closes earlier tickets.';

CREATE INDEX IF NOT EXISTS rate_price_checks_shop_idx
  ON public.rate_price_checks (shop_id, hotel_index, option_index);

CREATE INDEX IF NOT EXISTS rate_price_checks_member_open_idx
  ON public.rate_price_checks (requested_by_id, expires_at DESC)
  WHERE requested_by_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS rate_price_checks_trip_open_idx
  ON public.rate_price_checks (trip_id, expires_at DESC)
  WHERE trip_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS rate_price_checks_created_idx
  ON public.rate_price_checks (created_at DESC);

ALTER TABLE public.rate_price_checks ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_price_checks TO service_role;

CREATE OR REPLACE FUNCTION public.agent_cleanup()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_turns           integer;
  v_idempotency     integer;
  v_undo            integer;
  v_confirms_closed integer;
  v_confirms_old    integer;
  v_rate_searches   integer;
  v_price_checks    integer;
  v_run_locks       integer;
  v_threads         integer := 0;
BEGIN
  DELETE FROM public.agent_turns
  WHERE created_at < now() - interval '180 days';
  GET DIAGNOSTICS v_turns = ROW_COUNT;

  DELETE FROM public.trip_idempotency_keys
  WHERE expires_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_idempotency = ROW_COUNT;

  DELETE FROM public.trip_undo_actions
  WHERE (consumed_at IS NOT NULL AND consumed_at < now() - interval '30 days')
     OR expires_at < now() - interval '30 days';
  GET DIAGNOSTICS v_undo = ROW_COUNT;

  UPDATE public.trip_pending_confirms
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at < now();
  GET DIAGNOSTICS v_confirms_closed = ROW_COUNT;

  DELETE FROM public.trip_pending_confirms
  WHERE status <> 'pending'
    AND created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_confirms_old = ROW_COUNT;

  DELETE FROM public.rate_search_events
  WHERE created_at < now() - interval '14 days';
  GET DIAGNOSTICS v_rate_searches = ROW_COUNT;

  DELETE FROM public.rate_price_checks
  WHERE created_at < now() - interval '14 days';
  GET DIAGNOSTICS v_price_checks = ROW_COUNT;

  UPDATE public.trips
  SET agent_run_id = NULL,
      agent_run_expires_at = NULL
  WHERE agent_run_id IS NOT NULL
    AND (agent_run_expires_at IS NULL OR agent_run_expires_at < now());
  GET DIAGNOSTICS v_run_locks = ROW_COUNT;

  IF to_regclass('agent.checkpoints') IS NOT NULL THEN
    WITH stale AS (
      SELECT thread_id
      FROM agent.checkpoints
      GROUP BY thread_id
      HAVING max((checkpoint ->> 'ts')::timestamptz) < now() - interval '90 days'
    ),
    writes AS (
      DELETE FROM agent.checkpoint_writes
      WHERE thread_id IN (SELECT thread_id FROM stale)
    ),
    blobs AS (
      DELETE FROM agent.checkpoint_blobs
      WHERE thread_id IN (SELECT thread_id FROM stale)
    ),
    removed AS (
      DELETE FROM agent.checkpoints
      WHERE thread_id IN (SELECT thread_id FROM stale)
      RETURNING thread_id
    )
    SELECT count(DISTINCT thread_id) INTO v_threads FROM removed;
  END IF;

  RETURN jsonb_build_object(
    'agent_turns_deleted', v_turns,
    'idempotency_keys_deleted', v_idempotency,
    'undo_actions_deleted', v_undo,
    'pending_confirms_expired', v_confirms_closed,
    'pending_confirms_deleted', v_confirms_old,
    'rate_searches_deleted', v_rate_searches,
    'rate_price_checks_deleted', v_price_checks,
    'run_locks_cleared', v_run_locks,
    'agent_threads_deleted', v_threads
  );
END;
$$;

COMMENT ON FUNCTION public.agent_cleanup() IS
  'Daily retention: agent_turns 180d; idempotency keys 24h past expiry; undo rows 30d after use or expiry; pending confirms expired, then deleted 30d later; rate searches 14d; rate price-check tickets 14d; stale run locks cleared; agent threads 90d after last activity. Returns row counts.';

REVOKE ALL ON FUNCTION public.agent_cleanup() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.agent_cleanup() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_cleanup() TO service_role;
