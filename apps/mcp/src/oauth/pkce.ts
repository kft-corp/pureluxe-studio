import { createHash, timingSafeEqual } from "node:crypto";

/** MCP OAuth requires PKCE S256. RFC 7636 verifiers are 43–128 characters. */
export function verifyPkceS256(
  verifier: string,
  challenge: string,
): boolean {
  if (verifier.length < 43 || verifier.length > 128) {
    return false;
  }

  const digest = createHash("sha256").update(verifier).digest();
  const expected = Buffer.from(challenge, "base64url");
  if (digest.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(digest, expected);
}
