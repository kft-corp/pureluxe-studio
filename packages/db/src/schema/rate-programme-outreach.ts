/** Seeded shape for company_settings.key = rate_programme_outreach (053). */
export type RateProgrammeOutreachSetting = {
  /** Kill switch. false = log misses only, never email. */
  enabled: boolean;
  /** At most one email per hotel per programme inside this many days. */
  dedupe_days: number;
  /**
   * Agency PCC the hotel must load the rate for. null = use the live
   * SABRE_PCC. Kept out of the repo (public) — set in the DB row or env.
   */
  pcc: string | null;
  /** Agency IATA quoted in the email. null = env RATE_OUTREACH_IATA. */
  iata: string | null;
  /** Always copied on outreach emails. Empty = env RATE_OUTREACH_CC. */
  cc: string[];
  /** Sabre rate access codes to chase (e.g. V2M = Serandipians). */
  programmes: string[];
};

export type RateProgrammeOutreachStatus =
  | "sent"
  | "failed"
  | "skipped_no_contact"
  | "skipped_not_configured";

/** Row from public.rate_programme_misses. */
export type RateProgrammeMiss = {
  id: string;
  programme_code: string;
  programme_label: string;
  property_id: string;
  kb_entity_id: string | null;
  hotel_name: string;
  sabre_hotel_code: string;
  pcc: string;
  check_in: string;
  check_out: string;
  public_rate_count: number;
  outreach_id: string | null;
  created_at: string;
};

/** Row from public.rate_programme_outreach. */
export type RateProgrammeOutreach = {
  id: string;
  programme_code: string;
  property_id: string;
  hotel_name: string;
  status: RateProgrammeOutreachStatus;
  to_emails: string[];
  cc_emails: string[];
  subject: string | null;
  body: string | null;
  provider_id: string | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};
