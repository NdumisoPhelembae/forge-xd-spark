// Server functions for the AI assistants page (the MCP connector).
import { createServerFn } from "@tanstack/react-start";
import type { ConnectedAssistant } from "./server/mcp-auth.server";

export type ConnectorState = {
  allowed: boolean;
  isClient: boolean;
  url: string;
  assistants: ConnectedAssistant[];
};

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

export const getConnectorState = createServerFn({ method: "GET" }).handler(
  async (): Promise<ConnectorState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const auth = await import("./server/mcp-auth.server");
    return {
      allowed: auth.connectorAllowed(user),
      isClient: user.role === "client",
      url: auth.MCP_URL,
      assistants: await auth.connectedAssistants(user.personId),
    };
  },
);

export const disconnectAssistant = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => ({
    id: Number((d as Record<string, unknown> | null)?.["id"]) || 0,
  }))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const user = await signedInUser();
    if (!user || !data.id) return { ok: false };
    const auth = await import("./server/mcp-auth.server");
    await auth.disconnectAssistant(user.personId, data.id);
    return { ok: true };
  });
