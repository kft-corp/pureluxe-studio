import { completeClaudeText } from "@pureluxe/ai";
import {
  proposeOptionsQuoteEdit as proposeDomainOptionsQuoteEdit,
  type OptionsQuoteEditProposal,
} from "@pureluxe/domain";

export type { OptionsQuoteEditProposal };

/** Studio wires Claude into the domain quote-edit reader. */
export async function proposeOptionsQuoteEdit(
  tripId: string,
  message: string,
  actor: { memberId: string },
): Promise<OptionsQuoteEditProposal> {
  return proposeDomainOptionsQuoteEdit(tripId, message, actor, (input) =>
    completeClaudeText({
      maxTokens: input.maxTokens,
      system: input.system,
      user: input.user,
    }),
  );
}
