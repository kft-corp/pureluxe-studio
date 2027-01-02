/** Detect Sabre / Imperva firewall block pages. Never used in advisor copy. */

export const SABRE_FIREWALL_BLOCKED_PREFIX = "Sabre firewall blocked";

export function isSabreFirewallBlockedMessage(message: string): boolean {
  return message.startsWith(SABRE_FIREWALL_BLOCKED_PREFIX);
}

/**
 * True when Sabre's edge returned a WAF block instead of an API JSON error.
 * 403 alone is not enough: Sabre can also return JSON 403 for access denial.
 */
export function isSabreFirewallResponse(
  status: number,
  body: string,
): boolean {
  if (status !== 403) return false;
  const text = body.trim();
  if (!text) return false;
  return /incapsula|imperva|_incapsula_resource|incident[_\s-]*id/i.test(text);
}

export function sabreFirewallBlockedError(status: number): string {
  return `${SABRE_FIREWALL_BLOCKED_PREFIX}: HTTP ${status}`;
}
