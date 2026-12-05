-- Phase 0 Stage C: database foundations for Brain + Doors.
-- Same Supabase project. No second KB database.
-- Additive and re-runnable where practical.
--
-- Adds:
--   studio_roles.studio_login + signed 9 roles
--   audit / approvals Studio permissions and grants
--   change_requests (proposal queue)
--   tool_calls (door / MCP audit; does not replace client_audit_log or booking_audit_log)
--   client-safe views (gross only; no internal money or KB internals)
--   RLS + service_role grants

-- =============================================================================
-- 1. studio_roles — signed roles, Studio login flag
-- =============================================================================

ALTER TABLE public.studio_roles
  ADD COLUMN IF NOT EXISTS studio_login boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.studio_roles.studio_login IS
  'true = may sign in to Studio. client / assistant / partner / companion stay false.';

UPDATE public.studio_roles
SET
  label = 'Advisor',
  description = 'Agency / PureLuxe planner. Assigned trips in that agency.',
  studio_login = true,
  sort_order = 30
WHERE slug = 'advisor';

UPDATE public.studio_roles
SET
  label = 'Operations',
  description = 'Agency / PureLuxe operations. Bookings, suppliers, KB curation.',
  studio_login = true,
  sort_order = 40
WHERE slug = 'ops';

UPDATE public.studio_roles
SET
  label = 'Finance',
  description = 'Agency / PureLuxe money review. Pricing, margins, commissions, payments.',
  studio_login = true,
  sort_order = 50
WHERE slug = 'finance';

UPDATE public.studio_roles
SET
  label = 'Admin',
  description = 'B2B agency admin. Invite staff, agency roles, branding, agency settings.',
  studio_login = true,
  sort_order = 20
WHERE slug = 'admin';

INSERT INTO public.studio_roles (slug, label, description, studio_login, sort_order)
VALUES
  (
    'super_admin',
    'Super Admin',
    'PureLuxe platform owner. Agencies, plans, packages, keys, suspend, support.',
    true,
    10
  ),
  (
    'client',
    'Client',
    'Guest login mapped to one client record. Own trips only. Not a Studio login.',
    false,
    60
  ),
  (
    'client_assistant',
    'Client Assistant',
    'Delegated helper for a client. Not a Studio login.',
    false,
    70
  ),
  (
    'partner',
    'Partner',
    'External travel AI / partner org. Metered tools. Not a Studio login.',
    false,
    80
  ),
  (
    'companion',
    'Companion',
    'Magic-link travelling guest. No Studio or MCP login.',
    false,
    90
  )
ON CONFLICT (slug) DO UPDATE
SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  studio_login = EXCLUDED.studio_login,
  sort_order = EXCLUDED.sort_order,
  active = true;

-- =============================================================================
-- 2. studio_permissions — Studio grants only (not MCP tool names)
-- =============================================================================

INSERT INTO public.studio_permissions (slug, module, action, label, description, sort_order)
VALUES
  (
    'audit.read',
    'audit',
    'read',
    'View audit logs',
    'Read tool_calls and related Studio audit history.',
    120
  ),
  (
    'approvals.read',
    'approvals',
    'read',
    'View change requests',
    'See the client proposal queue.',
    130
  ),
  (
    'approvals.write',
    'approvals',
    'write',
    'Approve or reject change requests',
    'Advisor write on the approval resource. Not a separate approve mode.',
    131
  )
ON CONFLICT (slug) DO NOTHING;

-- =============================================================================
-- 3. studio_role_permissions — seed grants
-- =============================================================================

-- Super Admin: every active Studio permission.
INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT 'super_admin', slug
FROM public.studio_permissions
WHERE active = true
ON CONFLICT DO NOTHING;

-- Admin: every active Studio permission (agency workspace).
INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT 'admin', slug
FROM public.studio_permissions
WHERE active = true
ON CONFLICT DO NOTHING;

INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT 'advisor', slug
FROM public.studio_permissions
WHERE slug IN ('approvals.read', 'approvals.write')
ON CONFLICT DO NOTHING;

INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT 'ops', slug
FROM public.studio_permissions
WHERE slug IN ('audit.read', 'approvals.read', 'approvals.write')
ON CONFLICT DO NOTHING;

INSERT INTO public.studio_role_permissions (role_slug, permission_slug)
SELECT 'finance', slug
FROM public.studio_permissions
WHERE slug IN ('audit.read')
ON CONFLICT DO NOTHING;

-- Identity-only roles get no Studio grants.
DELETE FROM public.studio_role_permissions
WHERE role_slug IN ('client', 'client_assistant', 'partner', 'companion');

-- =============================================================================
-- 4. change_requests — proposal queue
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.change_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id             uuid REFERENCES public.trips (id) ON DELETE CASCADE,
  client_id           uuid REFERENCES public.clients (id) ON DELETE SET NULL,
  requested_by_role   text NOT NULL,
  requested_by_id     uuid,
  door                text NOT NULL,
  action              text NOT NULL,
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb,
  status              text NOT NULL DEFAULT 'pending',
  review_note         text,
  reviewed_by_id      uuid REFERENCES public.team_members (id) ON DELETE SET NULL,
  reviewed_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT change_requests_role_not_blank
    CHECK (length(trim(requested_by_role)) > 0),
  CONSTRAINT change_requests_action_not_blank
    CHECK (length(trim(action)) > 0),
  CONSTRAINT change_requests_door_check
    CHECK (door IN ('studio', 'team_mcp', 'client_mcp', 'partner_mcp', 'whatsapp')),
  CONSTRAINT change_requests_status_check
    CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT change_requests_payload_object
    CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT change_requests_review_when_closed
    CHECK (
      status = 'pending'
      OR (reviewed_at IS NOT NULL AND reviewed_by_id IS NOT NULL)
    )
);

COMMENT ON TABLE public.change_requests IS
  'Proposal queue. Client / assistant mutations land here as pending. Trip stays unchanged until an advisor write.';
COMMENT ON COLUMN public.change_requests.payload IS
  'Proposed change only. Never store passport numbers, card data, or other secrets.';
COMMENT ON COLUMN public.change_requests.status IS
  'pending | approved | rejected. Approve / reject is advisor write on this row.';

DROP TRIGGER IF EXISTS change_requests_set_updated_at ON public.change_requests;
CREATE TRIGGER change_requests_set_updated_at
  BEFORE UPDATE ON public.change_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS change_requests_status_created_idx
  ON public.change_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS change_requests_trip_id_idx
  ON public.change_requests (trip_id, created_at DESC)
  WHERE trip_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS change_requests_client_id_idx
  ON public.change_requests (client_id, created_at DESC)
  WHERE client_id IS NOT NULL;

-- =============================================================================
-- 5. tool_calls — door / MCP audit (keep existing domain audit tables)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.tool_calls (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      text NOT NULL,
  actor_kind      text NOT NULL,
  actor_id        uuid,
  actor_role      text NOT NULL,
  door            text NOT NULL,
  tool_name       text NOT NULL,
  mode            text NOT NULL,
  trip_id         uuid REFERENCES public.trips (id) ON DELETE SET NULL,
  result          text NOT NULL,
  error_code      text,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tool_calls_request_id_not_blank
    CHECK (length(trim(request_id)) > 0),
  CONSTRAINT tool_calls_actor_kind_check
    CHECK (actor_kind IN (
      'team_member',
      'client',
      'client_assistant',
      'partner',
      'companion',
      'system'
    )),
  CONSTRAINT tool_calls_actor_role_not_blank
    CHECK (length(trim(actor_role)) > 0),
  CONSTRAINT tool_calls_door_check
    CHECK (door IN ('studio', 'team_mcp', 'client_mcp', 'partner_mcp', 'whatsapp')),
  CONSTRAINT tool_calls_tool_name_not_blank
    CHECK (length(trim(tool_name)) > 0),
  CONSTRAINT tool_calls_mode_check
    CHECK (mode IN ('read', 'write', 'propose', 'delete', 'manage', 'forbidden')),
  CONSTRAINT tool_calls_result_check
    CHECK (result IN ('ok', 'error', 'denied'))
);

COMMENT ON TABLE public.tool_calls IS
  'Append-only door audit: who, role, door, tool, trip, when, result, request id. Not a replacement for client_audit_log, booking_audit_log, or agent_turns.';
COMMENT ON COLUMN public.tool_calls.request_id IS
  'Caller request id. Same id can group retries of one tool call.';

CREATE INDEX IF NOT EXISTS tool_calls_created_idx
  ON public.tool_calls (created_at DESC);

CREATE INDEX IF NOT EXISTS tool_calls_request_id_idx
  ON public.tool_calls (request_id);

CREATE INDEX IF NOT EXISTS tool_calls_trip_id_idx
  ON public.tool_calls (trip_id, created_at DESC)
  WHERE trip_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tool_calls_actor_idx
  ON public.tool_calls (actor_kind, actor_id, created_at DESC);

-- =============================================================================
-- 6. Client-safe views — explicit columns, never SELECT *
-- =============================================================================

CREATE OR REPLACE VIEW public.client_trips_safe
WITH (security_invoker = true) AS
SELECT
  id,
  primary_client_id,
  title,
  starts_on,
  ends_on,
  status,
  client_visibility,
  sell_total,
  sell_currency,
  published_at,
  created_at,
  updated_at
FROM public.trips
WHERE client_visibility = 'shared';

COMMENT ON VIEW public.client_trips_safe IS
  'Client / partner trip projection. Gross sell totals only. Hides cost_total_internal and margin_internal.';

CREATE OR REPLACE VIEW public.client_trip_line_items_safe
WITH (security_invoker = true) AS
SELECT
  li.id,
  li.trip_id,
  li.leg_id,
  li.category,
  li.title,
  li.subtitle,
  li.details,
  li.property_id,
  li.property_name,
  li.kb_entity_id,
  li.kb_tier,
  li.unit,
  li.quantity,
  li.unit_count,
  li.rate_per_unit,
  li.tax_percentage,
  li.currency,
  li.sell_amount,
  li.inclusions,
  li.cancellation_policy,
  li.payment_policy,
  li.status,
  li.selected,
  li.guest_leaning,
  li.availability_status
FROM public.trip_line_items li
INNER JOIN public.trips t ON t.id = li.trip_id
WHERE t.client_visibility = 'shared';

COMMENT ON VIEW public.client_trip_line_items_safe IS
  'Client / partner quote lines. sell_amount only. Hides cost_internal, raw_input, extracted_json, and supplier internals.';

CREATE OR REPLACE VIEW public.client_kb_entities_safe
WITH (security_invoker = true) AS
SELECT
  id,
  entity_type,
  name,
  brand,
  description,
  kb_tier,
  provenance,
  region_id,
  country_id,
  city_id,
  address_line_1,
  address_line_2,
  latitude,
  longitude,
  website_url,
  property_id,
  client_ready,
  active
FROM public.kb_entities
WHERE active = true
  AND client_ready = true
  AND placeholder = false;

COMMENT ON VIEW public.client_kb_entities_safe IS
  'Client-ready KB entities. Includes kb_tier provenance. Excludes advisor_take, legacy_notes, and internal note tables.';

-- =============================================================================
-- 7. RLS + service_role grants
--    Studio / MCP servers use service_role (BYPASSRLS).
--    anon / authenticated have no policies, so they see no rows.
--    Client MCP must never run as service_role; Phase 3 adds scoped policies.
-- =============================================================================

ALTER TABLE public.change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tool_calls ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.change_requests TO service_role;
GRANT SELECT, INSERT ON public.tool_calls TO service_role;
GRANT SELECT ON public.client_trips_safe TO service_role;
GRANT SELECT ON public.client_trip_line_items_safe TO service_role;
GRANT SELECT ON public.client_kb_entities_safe TO service_role;

REVOKE ALL ON public.change_requests FROM anon, authenticated;
REVOKE ALL ON public.tool_calls FROM anon, authenticated;
REVOKE ALL ON public.client_trips_safe FROM anon, authenticated;
REVOKE ALL ON public.client_trip_line_items_safe FROM anon, authenticated;
REVOKE ALL ON public.client_kb_entities_safe FROM anon, authenticated;
