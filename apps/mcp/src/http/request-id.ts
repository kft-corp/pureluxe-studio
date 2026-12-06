import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";

/** Prefer a caller request id when it is short and safe; else mint one. */
export function readRequestId(req: IncomingMessage): string {
  const header = req.headers["x-request-id"];
  const value = Array.isArray(header) ? header[0] : header;
  if (value && /^[A-Za-z0-9._:-]{8,128}$/.test(value)) {
    return value;
  }
  return randomUUID();
}
