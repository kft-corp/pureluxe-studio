import type { ClientBrief, ClientPreferenceType } from "@pureluxe/ai";
import { journeyToday } from "@pureluxe/shared";

import type { ClientProfile } from "@/lib/clients";

type Prefs = ClientProfile["client"]["preferences"];
type Docs = ClientProfile["client"]["documents"];

function countSentiment(prefs: Prefs, sentiment: Prefs[number]["sentiment"]) {
  return prefs.filter((row) => row.sentiment === sentiment).length;
}

function countDocType(docs: Docs, documentType: Docs[number]["document_type"]) {
  return docs.filter((row) => row.document_type === documentType).length;
}

function preferenceType(category: string): ClientPreferenceType {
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

function meaningfulMobility(notes: string | null | undefined): string | null {
  const text = typeof notes === "string" ? notes.trim() : "";
  if (!text) return null;
  if (/^(no|none|n\/a|na|nil|-|no issues?|not applicable)$/i.test(text)) return null;
  return text;
}

function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = onDate.split("-").map(Number);
  const hadBirthday = m! > bm! || (m === bm && d! >= bd!);
  return y! - by! - (hadBirthday ? 0 : 1);
}

function ageOnArrival(dob: string | null | undefined, onDate: string): number | null {
  const birth = dob?.trim() || null;
  if (!birth) return null;
  const age = ageOn(birth, onDate);
  if (!Number.isFinite(age) || age < 0 || age > 130) return null;
  return age;
}

/**
 * Studio client profile → team planning pack for client_get.
 * Passport numbers, emergency contact details, and payment stay out.
 */
export function toClientBrief(profile: ClientProfile): ClientBrief {
  const { client } = profile;
  const preferences = client.preferences;
  const documents = client.documents;
  const familyMembers = client.family?.members ?? [];
  const onDate = journeyToday();
  const dateOfBirth = client.date_of_birth?.trim() || null;
  const health = client.health_profile;

  return {
    id: client.id,
    display_name: client.display_name,
    email: client.email,
    phone: client.phone,
    whatsapp: client.whatsapp,
    preferred_contact_method: client.preferred_contact_method,
    preferred_language: client.preferred_language,
    nationality: client.nationality,
    city_of_residence: client.city_of_residence,
    company: client.company,
    review_status: client.review_status,
    client_since: client.client_since,
    date_of_birth: dateOfBirth,
    age_on_arrival: ageOnArrival(dateOfBirth, onDate),
    tier: {
      slug: client.tier.slug,
      label: client.tier.label,
    },
    relationship_owner: client.relationship_owner,
    counts: {
      preferences: preferences.length,
      preferences_prefer: countSentiment(preferences, "prefer"),
      preferences_avoid: countSentiment(preferences, "avoid"),
      preferences_require: countSentiment(preferences, "require"),
      documents: documents.length,
      documents_passport: countDocType(documents, "passport"),
      documents_visa: countDocType(documents, "visa"),
      documents_insurance: countDocType(documents, "insurance"),
      documents_other: countDocType(documents, "other"),
      family_members: familyMembers.length,
      relationships: client.relationships.length,
      bookings: client.stats.booking_count,
      open_trips: client.stats.open_trip_count,
    },
    family: client.family
      ? {
          name: client.family.name,
          role: client.family.role,
          is_primary: client.family.is_primary,
          members: familyMembers.map((m) => ({
            display_name: m.display_name,
            role: m.role,
            is_primary: m.is_primary,
          })),
        }
      : null,
    preferences: preferences.map((p) => ({
      category: p.category,
      label: p.label,
      sentiment: p.sentiment,
      type: preferenceType(p.category),
      is_confirmed: p.is_confirmed,
    })),
    health: health
      ? {
          dietary_restrictions: health.dietary_restrictions,
          mobility_notes: meaningfulMobility(health.mobility_notes),
          medication_notes: health.medication_notes?.trim() || null,
          share_with_hotels: Boolean(health.share_with_hotels),
          has_emergency_contact: Boolean(
            health.emergency_contact_name || health.emergency_contact_phone,
          ),
        }
      : null,
    documents: documents.map((d) => ({
      document_type: d.document_type,
      status: d.status,
      expiry_date: d.expiry_date,
      issuing_country: d.issuing_country,
    })),
    guest_notes: client.guest_notes,
    internal_notes: client.internal_notes?.trim() || null,
    birthday_during_stay: false,
    birthday_on: null,
    important_dates: (client.important_dates ?? []).map((row) => ({
      label: row.label,
      date: row.date,
      recurring: Boolean(row.recurring),
      during_stay: false,
      falls_on: null,
    })),
    heads_up: [],
    missing_for_planning: [],
    planning_ready_note: null,
    last_booking_date: client.stats.last_booking_date,
    // Studio desk path: household detail for other members comes from MCP/domain
    // getTeamClientBrief. Keep an empty list here so the shape matches.
    travellers: [],
    note: "For the trips or bookings themselves (hotels, dates, prices, status), call search_trips or search_bookings with this client_id. internal_notes are advisor-only for trip planning — never put them on a client quote or PDF.",
  };
}
