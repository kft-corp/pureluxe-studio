import type { OutreachRecipient } from "./pick-outreach-contacts";

export type OutreachEmail = {
  subject: string;
  text: string;
};

function firstName(recipients: OutreachRecipient[]): string | null {
  if (recipients.length !== 1) return null;
  const name = recipients[0]?.name?.trim();
  if (!name) return null;
  const first = name.split(/\s+/)[0] ?? "";
  // Skip titles / initials ("Mr", "J.") — fall back to a team greeting.
  if (first.length < 2 || /^(mr|mrs|ms|dr|miss)\.?$/i.test(first)) return null;
  return first;
}

/** Plain-text email asking the hotel to load the programme rate for our PCC. */
export function buildProgrammeOutreachEmail(input: {
  hotel_name: string;
  programme_label: string;
  programme_code: string;
  sabre_hotel_code: string;
  pcc: string;
  iata: string;
  check_in: string;
  check_out: string;
  recipients: OutreachRecipient[];
  signature: string;
}): OutreachEmail {
  const greeting = firstName(input.recipients) ?? "Team";
  const subject = `${input.programme_label} rate not loaded in Sabre for PCC ${input.pcc} – ${input.hotel_name}`;

  const text = [
    `Dear ${greeting},`,
    "",
    `When we shop ${input.hotel_name} in Sabre (hotel code ${input.sabre_hotel_code}) for ${input.check_in} to ${input.check_out}, we can see your public rates but no ${input.programme_label} rate.`,
    "",
    `Could you please load the ${input.programme_label} rate in Sabre for our agency:`,
    "",
    `  PCC: ${input.pcc}`,
    `  IATA: ${input.iata}`,
    `  Rate access code: ${input.programme_code}`,
    "",
    "Please reply to confirm once it is loaded, so our advisors can offer it to clients.",
    "",
    "Thank you,",
    input.signature,
  ].join("\n");

  return { subject, text };
}
