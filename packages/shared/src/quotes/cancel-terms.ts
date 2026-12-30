/**
 * What a saved cancellation rule means today.
 * The saved rate keeps the supplier's own flag and deadline. These helpers only
 * read them against the clock, so a deadline that has passed is stated as passed.
 * A passed deadline is a fact to show. It is never a reason to drop or refuse a rate.
 */

export type CancelState = "free" | "ended" | "non_refundable" | "unknown";

export type CancelFacts = {
  /** Supplier flag. Null when the supplier sent none. */
  refundable?: boolean | null;
  /** YYYY-MM-DD, or a date and time as the supplier sent it. */
  deadline?: string | null;
  /** Saved cancellation text. */
  summary?: string | null;
  /** Nights charged after the deadline, when known. */
  penaltyNights?: number | null;
};

export type CancelTerms = {
  state: CancelState;
  deadline: string | null;
  /** Supplier flag corrected for today. False once free cancellation has ended. */
  refundable: boolean | null;
};

/**
 * Suppliers often send a deadline with no time zone. The team works in India,
 * so such a deadline is read on the India clock.
 */
const TEAM_UTC_OFFSET = "+05:30";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const NON_REFUNDABLE = /non[\s-]*refund|no refund|no changes|no credit/i;
const REFUNDABLE = /free cancel|refundable|cancel(?:lation)? free/i;
const ENDED = /free cancellation ended/i;

/** "17 December 2026" from an ISO date. Null when the text is not a date. */
export function formatCancelDay(value: string | null | undefined): string | null {
  const match = value?.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${Number(match[3])} ${month} ${match[1]}` : null;
}

/** Last moment a deadline still holds. A bare date lasts to the end of that day. */
function deadlineMs(deadline: string): number | null {
  const match = deadline
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?)?/i);
  if (!match) return null;
  const zone = match[3]
    ? match[3].replace(/^([+-]\d{2})(\d{2})$/, "$1:$2")
    : TEAM_UTC_OFFSET;
  const ms = Date.parse(`${match[1]}T${match[2] ?? "23:59:59"}${zone}`);
  return Number.isFinite(ms) ? ms : null;
}

/** Date written inside the text: "deadline 2026-12-17T18:00" or "until 17 Dec 2026". */
export function cancelDateInText(text: string | null | undefined): string | null {
  if (!text) return null;
  const iso = text.match(
    /\b(?:until|deadline|ended on)\s+(\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?)/i,
  );
  if (iso?.[1]) return iso[1];
  const named = text.match(
    /\b(?:until|ended on)\s+(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{4})/i,
  );
  if (!named) return null;
  const month =
    MONTHS.findIndex((name) => name.slice(0, 3).toLowerCase() === named[2]!.toLowerCase()) + 1;
  return `${named[3]}-${String(month).padStart(2, "0")}-${named[1]!.padStart(2, "0")}`;
}

export function cancelTermsToday(facts: CancelFacts, now: Date = new Date()): CancelTerms {
  const summary = facts.summary?.trim() ?? "";
  const deadline = facts.deadline?.trim() || cancelDateInText(summary);
  if (facts.refundable === false && !ENDED.test(summary)) {
    return { state: "non_refundable", deadline, refundable: false };
  }
  if (NON_REFUNDABLE.test(summary)) {
    return { state: "non_refundable", deadline, refundable: false };
  }
  const endsAt = deadline ? deadlineMs(deadline) : null;
  if (endsAt != null && endsAt < now.getTime()) {
    return {
      state: "ended",
      deadline,
      refundable: facts.refundable == null ? null : false,
    };
  }
  const free = facts.refundable === true || REFUNDABLE.test(summary) || endsAt != null;
  return {
    state: free ? "free" : "unknown",
    deadline,
    refundable: facts.refundable ?? null,
  };
}

/** "Free cancellation ended on 17 December 2026" */
function endedLead(deadline: string | null): string {
  const day = formatCancelDay(deadline);
  return day ? `Free cancellation ended on ${day}` : "Free cancellation has ended";
}

/**
 * Advisor text for today. Unchanged unless free cancellation has ended.
 * The supplier's remaining wording, such as the fee, stays after it.
 */
export function advisorCancelText(facts: CancelFacts, now: Date = new Date()): string | null {
  const summary = facts.summary?.trim() || null;
  const terms = cancelTermsToday(facts, now);
  if (terms.state !== "ended" || (summary && ENDED.test(summary))) return summary;
  const rest = (summary ?? "")
    .split(/;\s*/)
    .map((part) => part.trim())
    .filter(
      (part) => part && !/^(?:fully )?refundable\.?$|^deadline\s|^free cancel\S*(?:\s+until\b.*)?$/i.test(part),
    );
  return [endedLead(terms.deadline), ...rest].join("; ");
}

/**
 * Client sentence for today, from the facts only. No amounts: a supplier's
 * cancellation fee is quoted at our cost. Null when the facts say nothing.
 */
export function clientCancelText(facts: CancelFacts, now: Date = new Date()): string | null {
  const terms = cancelTermsToday(facts, now);
  if (terms.state === "non_refundable") return "Non-refundable.";
  if (terms.state === "ended") {
    const nights = facts.penaltyNights;
    const charge =
      nights != null && nights > 0
        ? `Cancelling now costs ${nights === 1 ? "one night" : `${nights} nights`}.`
        : "Cancellation charges now apply.";
    return `${endedLead(terms.deadline)}. ${charge}`;
  }
  if (terms.state === "free") {
    const day = formatCancelDay(terms.deadline);
    return day
      ? `Free cancellation until ${day}.`
      : "Refundable. The free cancellation date will be confirmed before booking.";
  }
  return null;
}
