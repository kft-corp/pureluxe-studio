import type { KbEntityContact, ProgrammeOutreachHotel } from "@pureluxe/db";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type OutreachRecipient = {
  email: string;
  name: string | null;
};

/**
 * Who loads a programme rate: revenue / distribution first, then sales,
 * then reservations, then the GM, then anyone else with an email.
 */
function roleRank(contact: KbEntityContact): number {
  const text = [...(contact.role_tags ?? []), contact.title ?? ""]
    .join(" ")
    .toLowerCase();
  if (/revenue|distribution|e-?commerce|\brates?\b|yield/.test(text)) return 0;
  if (/sales|commercial|partnership|leisure|luxury/.test(text)) return 1;
  if (/reserv/.test(text)) return 2;
  if (/general manager|\bgm\b|hotel manager|director/.test(text)) return 3;
  return 4;
}

function tierRank(contact: KbEntityContact): number {
  if (contact.kb_tier === "kb_verified") return 0;
  if (contact.kb_tier === "kb_scraped") return 1;
  return 2;
}

/**
 * Up to `max` recipients from Atlas KB Property Contacts. Contacts on
 * programme-member KB rows win; the property's reservations email is the
 * last resort. Never returns an address that is also on cc.
 */
export function pickOutreachRecipients(input: {
  hotel: ProgrammeOutreachHotel;
  member_entity_ids: string[];
  cc: string[];
  max?: number;
}): OutreachRecipient[] {
  const max = input.max ?? 2;
  const cc = new Set(input.cc.map((email) => email.trim().toLowerCase()));
  const memberIds = new Set(input.member_entity_ids);

  const contacts = input.hotel.entities
    .flatMap((row) => row.contacts)
    .filter((contact) => contact.active !== false)
    .filter((contact) => EMAIL_RE.test(contact.email?.trim() ?? ""))
    .sort(
      (a, b) =>
        Number(!memberIds.has(a.entity_id)) -
          Number(!memberIds.has(b.entity_id)) ||
        roleRank(a) - roleRank(b) ||
        tierRank(a) - tierRank(b) ||
        (a.name ?? "").localeCompare(b.name ?? ""),
    );

  const seen = new Set<string>();
  const picked: OutreachRecipient[] = [];
  for (const contact of contacts) {
    const email = contact.email!.trim();
    const key = email.toLowerCase();
    if (seen.has(key) || cc.has(key)) continue;
    seen.add(key);
    picked.push({ email, name: contact.name?.trim() || null });
    if (picked.length >= max) break;
  }

  if (picked.length === 0) {
    const fallback = input.hotel.property.reservations_email?.trim();
    if (fallback && EMAIL_RE.test(fallback) && !cc.has(fallback.toLowerCase())) {
      picked.push({ email: fallback, name: null });
    }
  }

  return picked;
}
