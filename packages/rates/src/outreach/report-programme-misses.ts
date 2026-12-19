import {
  claimRateProgrammeOutreach,
  getRateProgrammeOutreachSetting,
  insertRateProgrammeMiss,
  insertRateProgrammeOutreach,
  linkRateProgrammeMissToOutreach,
  loadProgrammeOutreachHotel,
  markRateProgrammeOutreachSent,
  releaseRateProgrammeOutreach,
  type NegotiatedRateCode,
} from "@pureluxe/db";

import type { AdapterResult } from "../adapters/types";
import { getConfig } from "../suppliers/sabre/config";
import { sabreLog } from "../suppliers/sabre/helpers";
import type { SearchRatesRequest } from "../types";
import { buildProgrammeOutreachEmail } from "./build-outreach-email";
import { detectProgrammeRateMisses } from "./detect-programme-misses";
import {
  getOutreachMailer,
  outreachCcFromEnv,
  outreachDisabledByEnv,
  outreachIataFromEnv,
  outreachSignature,
  type OutreachMailer,
} from "./outreach-mailer";
import { pickOutreachRecipients } from "./pick-outreach-contacts";
import { programmeMemberEntities } from "./programme-membership";

/** DB + env seams (overridable in tests). */
export type ProgrammeOutreachDeps = {
  getSetting: typeof getRateProgrammeOutreachSetting;
  loadHotel: typeof loadProgrammeOutreachHotel;
  insertMiss: typeof insertRateProgrammeMiss;
  linkMiss: typeof linkRateProgrammeMissToOutreach;
  claim: typeof claimRateProgrammeOutreach;
  release: typeof releaseRateProgrammeOutreach;
  markSent: typeof markRateProgrammeOutreachSent;
  insertOutreach: typeof insertRateProgrammeOutreach;
  getMailer: () => OutreachMailer | null;
  disabledByEnv: () => boolean;
  /** Live Sabre PCC, or null when Sabre is not configured / is CERT. */
  livePcc: () => string | null;
  signature: () => string;
  iataFromEnv: () => string | null;
  ccFromEnv: () => string[];
};

/** PCC of a production Sabre config. CERT / test endpoints never email hotels. */
function liveSabrePcc(): string | null {
  const config = getConfig();
  if (!config) return null;
  if (/cert|test|sandbox/i.test(config.baseUrl)) return null;
  return config.pcc.trim().toUpperCase();
}

// Wrapped so the db exports are read at call time, not import time
// (other suites mock @pureluxe/db without these functions).
const defaultDeps: ProgrammeOutreachDeps = {
  getSetting: () => getRateProgrammeOutreachSetting(),
  loadHotel: (propertyId) => loadProgrammeOutreachHotel(propertyId),
  insertMiss: (row) => insertRateProgrammeMiss(row),
  linkMiss: (missId, outreachId) =>
    linkRateProgrammeMissToOutreach(missId, outreachId),
  claim: (row) => claimRateProgrammeOutreach(row),
  release: (row) => releaseRateProgrammeOutreach(row),
  markSent: (row) => markRateProgrammeOutreachSent(row),
  insertOutreach: (row) => insertRateProgrammeOutreach(row),
  getMailer: () => getOutreachMailer(),
  disabledByEnv: () => outreachDisabledByEnv(),
  livePcc: () => liveSabrePcc(),
  signature: () => outreachSignature(),
  iataFromEnv: () => outreachIataFromEnv(),
  ccFromEnv: () => outreachCcFromEnv(),
};

export type ProgrammeOutreachOutcome =
  | "no_miss"
  | "not_member"
  | "logged_only"
  | "deduped"
  | "sent"
  | "failed"
  | "skipped_no_contact";

/**
 * After a live rate search: when a programme hotel (e.g. Serandipians) showed
 * public rates but no programme rate, log the miss and — at most once per
 * hotel per dedupe window — email the hotel asking them to load the rate for
 * our PCC, cc the rates team. Never throws; never blocks a search result on
 * a mail failure.
 */
export async function reportProgrammeRateMisses(
  input: {
    request: SearchRatesRequest;
    results: AdapterResult[];
    negotiated_rate_codes: NegotiatedRateCode[];
  },
  overrides?: Partial<ProgrammeOutreachDeps>,
): Promise<ProgrammeOutreachOutcome[]> {
  const deps = { ...defaultDeps, ...overrides };
  const propertyId = input.request.property_id ?? null;
  // Open-GDS shops by bare Sabre code have no KB hotel or contacts.
  if (!propertyId) return [];

  try {
    const setting = await deps.getSetting();
    const misses = detectProgrammeRateMisses({
      results: input.results,
      programme_codes: setting.programmes,
      negotiated_rate_codes: input.negotiated_rate_codes,
    });
    if (misses.length === 0) return ["no_miss"];

    const hotel = await deps.loadHotel(propertyId);
    if (!hotel) return misses.map(() => "not_member" as const);

    const livePcc = deps.livePcc();
    const wantedPcc = setting.pcc?.trim().toUpperCase() || livePcc;
    const pccMatches = livePcc !== null && livePcc === wantedPcc;
    const iata = setting.iata ?? deps.iataFromEnv();
    const cc = setting.cc.length > 0 ? setting.cc : deps.ccFromEnv();
    const emailAllowed =
      setting.enabled && !deps.disabledByEnv() && pccMatches && Boolean(iata);

    const outcomes: ProgrammeOutreachOutcome[] = [];
    for (const miss of misses) {
      const members = programmeMemberEntities(miss.programme_code, hotel);
      if (members.length === 0) {
        outcomes.push("not_member");
        continue;
      }

      const logged = await deps.insertMiss({
        programme_code: miss.programme_code,
        programme_label: miss.programme_label,
        property_id: propertyId,
        kb_entity_id: members[0]?.entity.id ?? null,
        hotel_name: hotel.property.name,
        sabre_hotel_code: miss.sabre_hotel_code,
        pcc: livePcc ?? wantedPcc ?? "unknown",
        check_in: input.request.check_in,
        check_out: input.request.check_out,
        public_rate_count: miss.public_rate_count,
      });

      const mailer = emailAllowed ? deps.getMailer() : null;
      if (!mailer) {
        sabreLog.warn("programme rate miss logged (email off)", {
          programme: miss.programme_code,
          propertyId,
          enabled: setting.enabled,
          pccMatches,
          iata: Boolean(iata),
          mailer: emailAllowed ? "not_configured" : "n/a",
        });
        outcomes.push("logged_only");
        continue;
      }

      const claimed = await deps.claim({
        programme_code: miss.programme_code,
        property_id: propertyId,
        dedupe_days: setting.dedupe_days,
      });
      if (!claimed) {
        outcomes.push("deduped");
        continue;
      }

      const to = pickOutreachRecipients({
        hotel,
        member_entity_ids: members.map((row) => row.entity.id),
        cc,
      });

      if (to.length === 0) {
        // Keep the claim: one "no contact" row per window, not one per search.
        const row = await deps.insertOutreach({
          programme_code: miss.programme_code,
          property_id: propertyId,
          hotel_name: hotel.property.name,
          status: "skipped_no_contact",
          cc_emails: cc,
        });
        await deps.linkMiss(logged.id, row.id);
        outcomes.push("skipped_no_contact");
        continue;
      }

      const email = buildProgrammeOutreachEmail({
        hotel_name: hotel.property.name,
        programme_label: miss.programme_label,
        programme_code: miss.programme_code,
        sabre_hotel_code: miss.sabre_hotel_code,
        pcc: livePcc!,
        iata: iata!,
        check_in: input.request.check_in,
        check_out: input.request.check_out,
        recipients: to,
        signature: deps.signature(),
      });
      const toEmails = to.map((row) => row.email);

      try {
        const sent = await mailer.send({
          to: toEmails,
          cc,
          subject: email.subject,
          text: email.text,
        });
        const row = await deps.insertOutreach({
          programme_code: miss.programme_code,
          property_id: propertyId,
          hotel_name: hotel.property.name,
          status: "sent",
          to_emails: toEmails,
          cc_emails: cc,
          subject: email.subject,
          body: email.text,
          provider_id: sent.id,
          sent_at: new Date().toISOString(),
        });
        await deps.markSent({
          programme_code: miss.programme_code,
          property_id: propertyId,
        });
        await deps.linkMiss(logged.id, row.id);
        outcomes.push("sent");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sabreLog.error("programme outreach email failed", {
          programme: miss.programme_code,
          propertyId,
          message,
        });
        // Give the window back so the next confirmed miss retries.
        await deps.release({
          programme_code: miss.programme_code,
          property_id: propertyId,
        });
        const row = await deps.insertOutreach({
          programme_code: miss.programme_code,
          property_id: propertyId,
          hotel_name: hotel.property.name,
          status: "failed",
          to_emails: toEmails,
          cc_emails: cc,
          subject: email.subject,
          body: email.text,
          error: message.slice(0, 500),
        });
        await deps.linkMiss(logged.id, row.id);
        outcomes.push("failed");
      }
    }
    return outcomes;
  } catch (err) {
    sabreLog.error("programme outreach check failed", {
      propertyId,
      message: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}
