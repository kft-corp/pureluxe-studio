/**
 * Human-authored advisor_take writes via SECURITY DEFINER RPCs that
 * SET LOCAL kb.writer_kind = 'human' (see migration 042).
 *
 * Uses the Supabase client only — do not import pg here; this module is
 * reachable from the @pureluxe/db package root used by client components.
 */
import { AppError, messages } from "@pureluxe/shared";

import { getServiceClient, runSupabaseQuery } from "../../client";
import { dbQueryError } from "../../errors/db-errors";

/** Set / clear kb_entities.advisor_take as a signed-in human author. */
export async function writeKbEntityAdvisorTake(input: {
  entity_id: string;
  advisor_take: string | null;
  author_id: string;
}): Promise<void> {
  const authorId = input.author_id.trim();
  if (!authorId) {
    throw new AppError({
      userMessage: messages.warn.advisorTakeSkipped,
      code: "kb.advisor_take_author_required",
      status: 400,
    });
  }

  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.rpc("kb_write_entity_advisor_take", {
      p_entity_id: input.entity_id,
      p_advisor_take: input.advisor_take,
      p_author_id: authorId,
    }),
  );

  if (error) {
    throw dbQueryError(error);
  }
}

/** Set / clear kb_country_facts.advisor_take as a signed-in human author. */
export async function writeKbCountryFactsAdvisorTake(input: {
  country_id: string;
  advisor_take: string | null;
  author_id: string;
}): Promise<void> {
  const authorId = input.author_id.trim();
  if (!authorId) {
    throw new AppError({
      userMessage: messages.warn.advisorTakeSkipped,
      code: "kb.advisor_take_author_required",
      status: 400,
    });
  }

  const supabase = getServiceClient();
  const { error } = await runSupabaseQuery(() =>
    supabase.rpc("kb_write_country_facts_advisor_take", {
      p_country_id: input.country_id,
      p_advisor_take: input.advisor_take,
      p_author_id: authorId,
    }),
  );

  if (error) {
    throw dbQueryError(error);
  }
}
