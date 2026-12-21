// Tawk.to live chat on the public website (18 December 2026).
// Property and widget come from the embed code in the ForgeXD tawk.to account.
export const TAWK_SRC = "https://embed.tawk.to/6b2549bd472a0843c241be06/1ka4qg60f";

// Pages where the chat stays off:
// - /embed/ runs inside other people's websites.
// - /admin and /app are signed in pages.
// - /r/ shared reports can carry an agency's own branding for its clients.
// - /audit/ is a private saved audit link; keeping the chat off keeps the
//   link out of a third party's visit records.
const HIDDEN_PREFIXES = ["/embed", "/admin", "/app", "/r", "/audit", "/draft"];

export function showLiveChat(pathname: string): boolean {
  return !HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
