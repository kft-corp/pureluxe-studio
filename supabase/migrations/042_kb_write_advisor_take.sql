-- Human-authored advisor_take writes for Excel import / Studio.
-- Sets kb.writer_kind=human on the same connection as the UPDATE so
-- kb_guard_advisor_take allows the change. Called via service_role RPC
-- (avoids pulling node-postgres into the Next.js client bundle).

CREATE OR REPLACE FUNCTION public.kb_write_entity_advisor_take(
  p_entity_id uuid,
  p_advisor_take text,
  p_author_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_advisor_take IS NOT NULL AND p_author_id IS NULL THEN
    RAISE EXCEPTION 'advisor_take requires an author'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('kb.writer_kind', 'human', true);

  UPDATE public.kb_entities
  SET
    advisor_take = p_advisor_take,
    advisor_take_updated_by_id = CASE
      WHEN p_advisor_take IS NULL THEN NULL
      ELSE p_author_id
    END,
    advisor_take_updated_at = CASE
      WHEN p_advisor_take IS NULL THEN NULL
      ELSE now()
    END
  WHERE id = p_entity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'kb_entities row not found'
      USING ERRCODE = 'P0002';
  END IF;
END;
$$;

COMMENT ON FUNCTION public.kb_write_entity_advisor_take(uuid, text, uuid) IS
  'Studio/import human write of kb_entities.advisor_take (sets kb.writer_kind=human).';

CREATE OR REPLACE FUNCTION public.kb_write_country_facts_advisor_take(
  p_country_id uuid,
  p_advisor_take text,
  p_author_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_advisor_take IS NOT NULL AND p_author_id IS NULL THEN
    RAISE EXCEPTION 'advisor_take requires an author'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('kb.writer_kind', 'human', true);

  UPDATE public.kb_country_facts
  SET
    advisor_take = p_advisor_take,
    advisor_take_updated_by_id = CASE
      WHEN p_advisor_take IS NULL THEN NULL
      ELSE p_author_id
    END,
    advisor_take_updated_at = CASE
      WHEN p_advisor_take IS NULL THEN NULL
      ELSE now()
    END
  WHERE country_id = p_country_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'kb_country_facts row not found'
      USING ERRCODE = 'P0002';
  END IF;
END;
$$;

COMMENT ON FUNCTION public.kb_write_country_facts_advisor_take(uuid, text, uuid) IS
  'Studio/import human write of kb_country_facts.advisor_take (sets kb.writer_kind=human).';

REVOKE ALL ON FUNCTION public.kb_write_entity_advisor_take(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kb_write_country_facts_advisor_take(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.kb_write_entity_advisor_take(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.kb_write_country_facts_advisor_take(uuid, text, uuid) TO service_role;
