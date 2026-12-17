import { AppError, mcpMessages } from "@pureluxe/shared";

type StartGate = {
  ping: boolean;
  access: boolean;
};

const START_TOOLS = new Set(["ping", "list_my_access"]);

/** Per-advisor in-process start gate for a single MCP instance. */
const gates = new Map<string, StartGate>();

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function isInitializeCall(value: unknown): boolean {
  const row = asRecord(value);
  return row?.method === "initialize";
}

/** A new MCP initialize starts a fresh gate for this advisor. */
export function isMcpInitializeRequest(body: unknown): boolean {
  if (Array.isArray(body)) return body.some(isInitializeCall);
  return isInitializeCall(body);
}

function currentGate(actorId: string): StartGate {
  const existing = gates.get(actorId);
  if (existing) return existing;
  const fresh = { ping: false, access: false };
  gates.set(actorId, fresh);
  return fresh;
}

export function resetStartGate(actorId: string): void {
  gates.delete(actorId);
}

export function markStartGateTool(actorId: string, toolName: string): void {
  const gate = currentGate(actorId);
  if (toolName === "ping") gate.ping = true;
  if (toolName === "list_my_access") gate.access = true;
}

/** Planning tools stay blocked until ping and list_my_access have both run. */
export function assertStartGate(actorId: string, toolName: string): void {
  if (START_TOOLS.has(toolName)) return;

  const gate = currentGate(actorId);
  if (gate.ping && gate.access) return;

  throw new AppError({
    userMessage: mcpMessages.error.startRequired,
    code: "mcp.start_required",
    status: 400,
  });
}
