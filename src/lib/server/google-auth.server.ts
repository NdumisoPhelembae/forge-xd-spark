// Google sign in for SEO Intelligence. Server only.
//
// Signing in asks only for basic profile access. Search Console access
// (webmasters.readonly) is asked for separately, when the user chooses to
// connect it, so people who only use CSV uploads never grant it.
import { randomToken } from "./crypto.server";

export const APP_URL = (process.env["APP_URL"] ?? "https://forgexd.studio").replace(/\/+$/, "");
export const CALLBACK_PATH = "/app/auth/google/callback";
export const STATE_COOKIE = "fx_oauth_state";

export const LOGIN_SCOPES = ["openid", "email", "profile"];
export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

export const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

/** login: profile only. connect: Search Console. analytics: Google Analytics, on its own screen. */
export type AuthMode = "login" | "connect" | "analytics";

const SCOPES: Record<AuthMode, string[]> = {
  login: LOGIN_SCOPES,
  connect: [...LOGIN_SCOPES, SEARCH_CONSOLE_SCOPE],
  analytics: [...LOGIN_SCOPES, ANALYTICS_SCOPE],
};

export function googleConfigured(): boolean {
  return Boolean(
    process.env["GOOGLE_CLIENT_ID"]?.trim() && process.env["GOOGLE_CLIENT_SECRET"]?.trim(),
  );
}

/** Builds the Google consent address and the state value to store in a cookie. */
export function authorizationUrl(mode: AuthMode): { url: string; state: string } {
  const state = `${mode}.${randomToken(24)}`;
  const params = new URLSearchParams({
    client_id: process.env["GOOGLE_CLIENT_ID"]?.trim() ?? "",
    redirect_uri: `${APP_URL}${CALLBACK_PATH}`,
    response_type: "code",
    scope: SCOPES[mode].join(" "),
    state,
    include_granted_scopes: "true",
  });
  if (mode !== "login") {
    // A refresh token lets weekly refreshes run without the user present.
    params.set("access_type", "offline");
    // Always show the account picker: Search Console or Analytics often sit on another Google account.
    params.set("prompt", "select_account consent");
  } else {
    params.set("prompt", "select_account");
  }
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state };
}

export function stateCookie(state: string): string {
  return `${STATE_COOKIE}=${state}; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
}

export function clearStateCookie(): string {
  return `${STATE_COOKIE}=; Path=/app/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function modeFromState(state: string | null): AuthMode | null {
  const mode = state?.split(".")[0];
  return mode === "login" || mode === "connect" || mode === "analytics" ? mode : null;
}

export type GoogleTokens = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
};

export type GoogleProfile = {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
};

export async function exchangeCode(
  code: string,
  fetcher: typeof fetch = fetch,
): Promise<GoogleTokens> {
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env["GOOGLE_CLIENT_ID"]?.trim() ?? "",
      client_secret: process.env["GOOGLE_CLIENT_SECRET"]?.trim() ?? "",
      redirect_uri: `${APP_URL}${CALLBACK_PATH}`,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Error(`Google token exchange failed (${response.status}).`);
  return (await response.json()) as GoogleTokens;
}

export async function fetchProfile(
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<GoogleProfile> {
  const response = await fetcher("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`Google profile request failed (${response.status}).`);
  const profile = (await response.json()) as GoogleProfile;
  if (!profile.sub || !profile.email) throw new Error("Google did not return an email address.");
  if (profile.email_verified === false)
    throw new Error("This Google email address is not verified.");
  return profile;
}

/** Gets a fresh access token from a stored refresh token. */
export async function refreshAccessToken(
  refreshToken: string,
  fetcher: typeof fetch = fetch,
): Promise<{ access_token: string; expires_in: number; scope?: string } | "revoked"> {
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env["GOOGLE_CLIENT_ID"]?.trim() ?? "",
      client_secret: process.env["GOOGLE_CLIENT_SECRET"]?.trim() ?? "",
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (response.status === 400 || response.status === 401) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    // The user removed access in their Google account, or the token expired.
    if (body.error === "invalid_grant" || response.status === 401) return "revoked";
  }
  if (!response.ok) throw new Error(`Google token refresh failed (${response.status}).`);
  return (await response.json()) as { access_token: string; expires_in: number; scope?: string };
}

/** Tells Google to drop our access, when a user disconnects Search Console. */
export async function revokeToken(token: string, fetcher: typeof fetch = fetch): Promise<void> {
  await fetcher("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}
