import {
  findClientHealth,
  findClientTierById,
  listClientDocuments,
  listClientPreferences,
  type ClientDocument,
  type FamilyMemberRole,
} from "@pureluxe/db";
import { journeyToday } from "@pureluxe/shared";

import { requireActiveClient } from "../clients/require-active-client";
import { ageOn, bestPassportDob } from "../party/resolve-child-age";

/** Cap household travellers on one planning pack read. */
const MAX_TRAVELLERS = 12;
const TRAVELLER_PREF_LIMIT = 50;
const TRAVELLER_DOC_LIMIT = 20;

/** Planning preference type for skills and hotel-fit filters. */
export type PreferencePlanningType = "hotel" | "room" | "food" | "flight" | "other";

export type PlanningPreference = {
  category: string;
  label: string;
  sentiment: string;
  type: PreferencePlanningType;
  is_confirmed: boolean;
};

export type PlanningDocument = {
  document_type: string;
  status: string;
  expiry_date: string | null;
  issuing_country: string | null;
};

export type PlanningHealth = {
  dietary_restrictions: string[];
  mobility_notes: string | null;
  medication_notes: string | null;
  share_with_hotels: boolean;
  has_emergency_contact: boolean;
};

export type PlanningTraveller = {
  client_id: string;
  name: string;
  role: string;
  party_role: "adult" | "child" | "infant";
  is_primary: boolean;
  date_of_birth: string | null;
  age_on_arrival: number | null;
  tier: { slug: string; label: string };
  language: string | null;
  nationality: string | null;
  residence: string | null;
  preferences: PlanningPreference[];
  dietary_restrictions: string[];
  mobility_notes: string | null;
  medication_notes: string | null;
  share_with_hotels: boolean;
  documents: PlanningDocument[];
  guest_notes: string | null;
  /** Advisor-only. Use in team chat planning — never on client quote / PDF. */
  internal_notes: string | null;
  birthday_during_stay: boolean;
  birthday_on: string | null;
  /** Present on client_get when a trip is open. True when this person is on that trip. */
  on_trip?: boolean;
};

/** Labelled date from the client profile (anniversary, etc.). */
export type PlanningImportantDate = {
  label: string;
  date: string;
  recurring: boolean;
  /** True when the date (or its month-day if recurring) falls in the stay window. */
  during_stay: boolean;
  /** Calendar day in the stay year(s) when it falls, if during_stay. */
  falls_on: string | null;
};

/** Soft planning signals for chat Heads-up and readiness. */
export type PlanningPackSignals = {
  heads_up: string[];
  missing_for_planning: string[];
  planning_ready_note: string | null;
};

/** Map stored preference category → planning type (hotel / room / food / flight / other). */
export function preferencePlanningType(category: string): PreferencePlanningType {
  const value = category.trim().toLowerCase();
  if (value === "room") return "room";
  if (
    value === "hotel_style" ||
    value === "hotel_membership" ||
    value.startsWith("hotel")
  ) {
    return "hotel";
  }
  if (value === "dining" || value === "food") return "food";
  if (value === "airline" || value === "flight_seat" || value.startsWith("flight")) {
    return "flight";
  }
  return "other";
}

/** Hotel, room, and food prefs can rank a stay. Flight and generic notes stay off. */
export function isHotelFitPreference(category: string): boolean {
  const type = preferencePlanningType(category);
  return type === "hotel" || type === "room" || type === "food";
}

/**
 * Mobility “No” / none is not a need (and must not be treated as diet).
 * Real notes (wheelchair, limited stairs, …) stay.
 */
export function meaningfulMobilityNotes(notes: string | null | undefined): string | null {
  const text = typeof notes === "string" ? notes.trim() : "";
  if (!text) return null;
  if (/^(no|none|n\/a|na|nil|-|no issues?|not applicable)$/i.test(text)) return null;
  return text;
}

export function mapPlanningPreferences(
  prefs: Array<{
    category: string;
    label: string;
    sentiment: string;
    is_confirmed: boolean;
  }>,
): PlanningPreference[] {
  return prefs.map((pref) => ({
    category: pref.category,
    label: pref.label,
    sentiment: pref.sentiment,
    type: preferencePlanningType(pref.category),
    is_confirmed: pref.is_confirmed,
  }));
}

export function mapPlanningDocuments(
  docs: Array<{
    document_type: string;
    status: string;
    expiry_date: string | null;
    issuing_country: string | null;
  }>,
): PlanningDocument[] {
  return docs.map((doc) => ({
    document_type: doc.document_type,
    status: doc.status,
    expiry_date: doc.expiry_date,
    issuing_country: doc.issuing_country,
  }));
}

/**
 * Server age on a reference date (stay arrival, or today when no trip dates yet).
 * Claude must not compute this.
 */
export function ageOnArrivalFromDob(
  dateOfBirth: string | null | undefined,
  onDate: string | null | undefined,
): number | null {
  const dob = dateOfBirth?.trim() || null;
  const day = onDate?.trim() || null;
  if (!dob || !day) return null;
  const age = ageOn(dob, day);
  if (!Number.isFinite(age) || age < 0 || age > 130) return null;
  return age;
}

/** YYYY-MM-DD → month-day key. */
function monthDay(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  return `${match[2]}-${match[3]}`;
}

/**
 * Month-day anniversary match against a half-open stay window [checkIn, checkOut).
 * Handles year wrap (e.g. Dec 28 – Jan 5).
 */
export function recurringMonthDayDuringStay(
  sourceDate: string | null | undefined,
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
): { during: boolean; fallsOn: string | null } {
  const source = sourceDate?.trim() || null;
  const start = checkIn?.trim() || null;
  const end = checkOut?.trim() || null;
  if (!source || !start) return { during: false, fallsOn: null };
  const md = monthDay(source);
  const startMd = monthDay(start);
  if (!md || !startMd) return { during: false, fallsOn: null };

  const year = Number(start.slice(0, 4));
  if (!Number.isFinite(year)) return { during: false, fallsOn: null };
  const thisYear = `${year}-${md}`;
  const lastNight = end && end > start ? end : null;

  let during = false;
  if (!lastNight) {
    during = thisYear === start;
  } else if (lastNight.slice(0, 4) === String(year)) {
    during = thisYear >= start && thisYear < lastNight;
  } else {
    const nextYear = `${year + 1}-${md}`;
    during =
      (thisYear >= start && thisYear <= `${year}-12-31`) ||
      (nextYear >= `${year + 1}-01-01` && nextYear < lastNight);
  }

  if (!during) return { during: false, fallsOn: null };
  const fallsOn =
    lastNight && lastNight.slice(0, 4) !== String(year) && md < startMd
      ? `${year + 1}-${md}`
      : thisYear;
  return { during: true, fallsOn };
}

/** Exact calendar day in [checkIn, checkOut). */
export function exactDateDuringStay(
  date: string | null | undefined,
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
): { during: boolean; fallsOn: string | null } {
  const day = date?.trim() || null;
  const start = checkIn?.trim() || null;
  const end = checkOut?.trim() || null;
  if (!day || !start || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return { during: false, fallsOn: null };
  }
  const lastNight = end && end > start ? end : null;
  const during = lastNight ? day >= start && day < lastNight : day === start;
  return during ? { during: true, fallsOn: day } : { during: false, fallsOn: null };
}

/**
 * True when the birthday (month-day) falls on check-in or before check-out.
 */
export function birthdayDuringStay(
  dateOfBirth: string | null | undefined,
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
): { during: boolean; birthdayOn: string | null } {
  const match = recurringMonthDayDuringStay(dateOfBirth, checkIn, checkOut);
  return { during: match.during, birthdayOn: match.fallsOn };
}

type ImportantDateInput = {
  label?: string | null;
  date?: string | null;
  recurring?: boolean | null;
};

/** Map stored important_dates and flag which fall in the stay window. */
export function mapImportantDatesForStay(
  dates: ImportantDateInput[] | null | undefined,
  checkIn: string | null | undefined,
  checkOut: string | null | undefined,
): PlanningImportantDate[] {
  if (!Array.isArray(dates) || dates.length === 0) return [];
  const out: PlanningImportantDate[] = [];
  for (const row of dates) {
    const label = row.label?.trim() || "";
    const date = row.date?.trim() || "";
    if (!label || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const recurring = Boolean(row.recurring);
    const match = recurring
      ? recurringMonthDayDuringStay(date, checkIn, checkOut)
      : exactDateDuringStay(date, checkIn, checkOut);
    out.push({
      label,
      date,
      recurring,
      during_stay: match.during,
      falls_on: match.fallsOn,
    });
  }
  return out;
}

function passportIssue(
  name: string,
  documents: PlanningDocument[],
  onDate: string,
): string | null {
  const passports = documents.filter((doc) => doc.document_type === "passport");
  if (passports.length === 0) {
    return `Passport not on file for ${name}.`;
  }
  for (const doc of passports) {
    if (doc.status === "expired" || doc.status === "rejected") {
      return `Passport status is ${doc.status} for ${name}.`;
    }
    if (doc.expiry_date && doc.expiry_date < onDate) {
      return `Passport expired for ${name} (expiry ${doc.expiry_date}).`;
    }
  }
  return null;
}

/** Build Heads-up lines and soft readiness from a loaded pack. */
export function buildPlanningPackSignals(input: {
  leadName: string;
  leadDob: string | null;
  leadAge: number | null;
  preferences: PlanningPreference[];
  dietary: string[];
  mobility: string | null;
  medication: string | null;
  shareWithHotels: boolean;
  documents: PlanningDocument[];
  travellers: PlanningTraveller[];
  onDate: string;
  checkIn?: string | null;
  checkOut?: string | null;
  birthdayDuringStay: boolean;
  birthdayOn: string | null;
  importantDates?: PlanningImportantDate[];
}): PlanningPackSignals {
  const headsUp: string[] = [];
  const missing: string[] = [];

  const leadPassport = passportIssue(input.leadName, input.documents, input.onDate);
  if (leadPassport) {
    headsUp.push(leadPassport);
    missing.push(`passport for ${input.leadName}`);
  }

  for (const pref of input.preferences) {
    if (pref.sentiment === "require" && pref.label.trim()) {
      headsUp.push(`Required preference: ${pref.label}.`);
    }
  }

  if (input.mobility) {
    headsUp.push(`Mobility need: ${input.mobility}.`);
  }
  if (input.medication) {
    headsUp.push(`Medication on file for ${input.leadName} — plan fridge / pharmacy / transfers.`);
  }
  if (input.dietary.length > 0 && !input.shareWithHotels) {
    headsUp.push(
      `Diet on file (${input.dietary.join(", ")}) but share_with_hotels is false.`,
    );
  }

  if (input.birthdayDuringStay && input.birthdayOn) {
    headsUp.push(`Birthday during the stay for ${input.leadName} on ${input.birthdayOn}.`);
  }

  for (const important of input.importantDates ?? []) {
    if (important.during_stay && important.falls_on) {
      headsUp.push(
        `${important.label} during the stay for ${input.leadName} on ${important.falls_on}.`,
      );
    }
  }

  for (const traveller of input.travellers) {
    if (traveller.party_role === "child" || traveller.party_role === "infant") {
      if (!traveller.date_of_birth) {
        const line = `Child ${traveller.name} has no DOB — age on arrival unknown.`;
        headsUp.push(line);
        missing.push(`DOB for ${traveller.name}`);
      }
    }
    const travellerPassport = passportIssue(
      traveller.name,
      traveller.documents,
      input.onDate,
    );
    if (travellerPassport) {
      headsUp.push(travellerPassport);
      missing.push(`passport for ${traveller.name}`);
    }
    if (traveller.birthday_during_stay && traveller.birthday_on) {
      headsUp.push(
        `Birthday during the stay for ${traveller.name} on ${traveller.birthday_on}.`,
      );
    }
  }

  const uniqueHeads = [...new Set(headsUp)];
  const uniqueMissing = [...new Set(missing)];
  const planningReadyNote =
    uniqueMissing.length === 0
      ? "Profile looks complete enough for planning. Confirm dates and party before quoting."
      : `Before quoting, check: ${uniqueMissing.join("; ")}.`;

  return {
    heads_up: uniqueHeads,
    missing_for_planning: uniqueMissing,
    planning_ready_note: planningReadyNote,
  };
}

export function partyRoleForTraveller(
  familyRole: FamilyMemberRole | string,
  age: number | null,
): "adult" | "child" | "infant" {
  if (age != null && age < 2) return "infant";
  if (familyRole === "child" || (age != null && age < 18)) return "child";
  return "adult";
}

/** Resolve DOB: client row first, then passport document DOB (never the number). */
export function resolvePlanningDob(
  clientDob: string | null | undefined,
  documents: ClientDocument[],
): string | null {
  const own = clientDob?.trim() || null;
  if (own) return own;
  return bestPassportDob(documents);
}

/** Short household traveller brief for the team planning pack. */
export async function loadPlanningTraveller(input: {
  clientId: string;
  role: FamilyMemberRole | string;
  isPrimary: boolean;
  onDate?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<PlanningTraveller> {
  const onDate = input.onDate?.trim() || journeyToday();
  const client = await requireActiveClient(input.clientId);
  const [tierRow, preferences, health, documents] = await Promise.all([
    findClientTierById(client.tier_id),
    listClientPreferences(input.clientId, { limit: TRAVELLER_PREF_LIMIT }),
    findClientHealth(input.clientId),
    listClientDocuments(input.clientId, { limit: TRAVELLER_DOC_LIMIT }),
  ]);

  const dateOfBirth = resolvePlanningDob(client.date_of_birth, documents);
  const age = ageOnArrivalFromDob(dateOfBirth, onDate);
  const birthday = birthdayDuringStay(
    dateOfBirth,
    input.checkIn ?? onDate,
    input.checkOut,
  );

  return {
    client_id: client.id,
    name: client.display_name,
    role: input.role,
    party_role: partyRoleForTraveller(input.role, age),
    is_primary: input.isPrimary,
    date_of_birth: dateOfBirth,
    age_on_arrival: age,
    tier: {
      slug: tierRow?.slug ?? "regular",
      label: tierRow?.label ?? "Standard",
    },
    language: client.preferred_language,
    nationality: client.nationality,
    residence: client.city_of_residence,
    preferences: mapPlanningPreferences(preferences),
    dietary_restrictions: health?.dietary_restrictions ?? [],
    mobility_notes: meaningfulMobilityNotes(health?.mobility_notes),
    medication_notes: health?.medication_notes?.trim() || null,
    share_with_hotels: Boolean(health?.share_with_hotels),
    documents: mapPlanningDocuments(documents),
    guest_notes: client.guest_notes,
    internal_notes: client.internal_notes?.trim() || null,
    birthday_during_stay: birthday.during,
    birthday_on: birthday.birthdayOn,
  };
}

/** Load other household members for the planning pack (excludes the lead). */
export async function loadHouseholdTravellers(input: {
  leadClientId: string;
  members: Array<{
    client_id: string;
    role: FamilyMemberRole | string;
    is_primary: boolean;
  }>;
  onDate?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
}): Promise<PlanningTraveller[]> {
  const others = input.members
    .filter((member) => member.client_id !== input.leadClientId)
    .slice(0, MAX_TRAVELLERS);

  return Promise.all(
    others.map((member) =>
      loadPlanningTraveller({
        clientId: member.client_id,
        role: member.role,
        isPrimary: member.is_primary,
        onDate: input.onDate,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      }),
    ),
  );
}
