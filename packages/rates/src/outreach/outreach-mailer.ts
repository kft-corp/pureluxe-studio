import nodemailer from "nodemailer";

export type OutreachMessage = {
  to: string[];
  cc: string[];
  subject: string;
  text: string;
};

export type OutreachMailer = {
  send(message: OutreachMessage): Promise<{ id: string | null }>;
};

function trimEnv(value: string | undefined): string {
  return value?.trim() ?? "";
}

/** Emergency env kill switch (works even if the DB setting can't be read). */
export function outreachDisabledByEnv(): boolean {
  const raw = trimEnv(process.env.RATE_OUTREACH_DISABLED).toLowerCase();
  return raw === "1" || raw === "true" || raw === "on" || raw === "yes";
}

export function outreachSignature(): string {
  const raw = trimEnv(process.env.RATE_OUTREACH_SIGNATURE);
  return raw ? raw.replace(/\\n/g, "\n") : "PureLuxe Rates Team\nKFT";
}

/** Agency IATA for the email when the DB setting has none. */
export function outreachIataFromEnv(): string | null {
  return trimEnv(process.env.RATE_OUTREACH_IATA) || null;
}

/** Comma-separated cc list when the DB setting has none. */
export function outreachCcFromEnv(): string[] {
  return trimEnv(process.env.RATE_OUTREACH_CC)
    .split(/[,;]/)
    .map((email) => email.trim())
    .filter(Boolean);
}

let cached: { key: string; mailer: OutreachMailer } | null = null;

/**
 * SMTP mailer from env, or null when not configured (outreach then logs
 * misses only and never claims the dedupe window).
 *
 *   RATE_OUTREACH_SMTP_URL  smtps://user:app-password@smtp.gmail.com:465
 *   RATE_OUTREACH_FROM      "PureLuxe Rates <rates@example.com>"
 *   RATE_OUTREACH_REPLY_TO  optional
 */
export function getOutreachMailer(): OutreachMailer | null {
  const url = trimEnv(process.env.RATE_OUTREACH_SMTP_URL);
  const from = trimEnv(process.env.RATE_OUTREACH_FROM);
  if (!url || !from) return null;
  const replyTo = trimEnv(process.env.RATE_OUTREACH_REPLY_TO) || undefined;

  const key = `${url}|${from}|${replyTo ?? ""}`;
  if (cached?.key === key) return cached.mailer;

  const transport = nodemailer.createTransport(url);
  const mailer: OutreachMailer = {
    async send(message) {
      const info = await transport.sendMail({
        from,
        replyTo,
        to: message.to,
        cc: message.cc,
        subject: message.subject,
        text: message.text,
      });
      return { id: typeof info.messageId === "string" ? info.messageId : null };
    },
  };
  cached = { key, mailer };
  return mailer;
}
