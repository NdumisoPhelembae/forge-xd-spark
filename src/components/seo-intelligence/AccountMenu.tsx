import {
  Bot,
  Building2,
  Check,
  CreditCard,
  LogOut,
  Palette,
  UserRound,
  Users,
  BarChart3,
  Search,
  Shield,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getAdminAccess } from "../../lib/admin-api";

/** The account menu behind the profile picture: accounts, team, billing and signing out. */
export function AccountMenu({
  name,
  email,
  avatarUrl,
  planName,
  onBilling,
  onTeam,
  onBranding,
  onAssistants,
  onAnalytics,
  onBing,
  workspaces,
  activeOwnerId,
  onSwitch,
}: {
  name: string | null;
  email: string;
  avatarUrl: string | null;
  planName: string;
  /** Null when billing belongs to someone else (team members and clients). */
  onBilling: (() => void) | null;
  /** Shown to account owners whose plan includes seats. */
  onTeam: (() => void) | null;
  /** Report branding, for Agency accounts. */
  onBranding: (() => void) | null;
  /** The AI assistant connector page. */
  onAssistants: (() => void) | null;
  /** The Google Analytics connection, when Analytics is open to this account. */
  onAnalytics?: (() => void) | null;
  /** The Bing Webmaster Tools connection. */
  onBing?: (() => void) | null;
  workspaces: Array<{ ownerId: number; ownerName: string; role: "team" | "client" }>;
  /** The account being worked in; null for your own. */
  activeOwnerId: number | null;
  onSwitch: (ownerId: number | null) => void;
}) {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    getAdminAccess()
      .then(setAdmin)
      .catch(() => setAdmin(false));
  }, []);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item =
    "flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-background";

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border border-primary-foreground/25 transition-colors hover:border-brand-orange focus-visible:border-brand-orange"
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            width={36}
            height={36}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ) : (
          <UserRound size={18} />
        )}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-3 w-72 border border-foreground/15 bg-card text-foreground shadow-xl"
        >
          <div className="border-b border-foreground/10 px-4 py-4">
            {name && <p className="font-semibold">{name}</p>}
            <p className="mt-0.5 break-all text-sm text-muted-foreground">{email}</p>
            <p className="mt-2 text-xs font-bold uppercase text-brand-orange">{planName} plan</p>
          </div>
          {workspaces.length > 0 && (
            <div className="border-b border-foreground/10 py-1">
              <p className="px-4 pt-2 text-xs font-bold uppercase text-muted-foreground">Work in</p>
              {[
                {
                  ownerId: null,
                  ownerName: "Your own account",
                  role: null as null | "team" | "client",
                },
                ...workspaces,
              ].map((w) => (
                <button
                  key={w.ownerId ?? "own"}
                  type="button"
                  role="menuitemradio"
                  aria-checked={activeOwnerId === w.ownerId}
                  className={item}
                  onClick={() => {
                    setOpen(false);
                    if (activeOwnerId !== w.ownerId) onSwitch(w.ownerId);
                  }}
                >
                  {w.ownerId === null ? (
                    <UserRound size={16} className="text-brand-orange" />
                  ) : (
                    <Building2 size={16} className="text-brand-orange" />
                  )}
                  <span className="flex-1">
                    {w.ownerName}
                    {w.role && (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {w.role === "client" ? "Client, view only" : "Team member"}
                      </span>
                    )}
                  </span>
                  {activeOwnerId === w.ownerId && <Check size={16} />}
                </button>
              ))}
            </div>
          )}
          {onTeam && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onTeam();
              }}
            >
              <Users size={16} className="text-brand-orange" /> Team and clients
            </button>
          )}
          {onBranding && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onBranding();
              }}
            >
              <Palette size={16} className="text-brand-orange" /> Report branding
            </button>
          )}
          {onAssistants && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onAssistants();
              }}
            >
              <Bot size={16} className="text-brand-orange" /> ForgeXD MCP Connector
            </button>
          )}
          {onAnalytics && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onAnalytics();
              }}
            >
              <BarChart3 size={16} className="text-brand-orange" /> Google Analytics
            </button>
          )}
          {onBing && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onBing();
              }}
            >
              <Search size={16} className="text-brand-orange" /> Bing Webmaster Tools
            </button>
          )}
          {onBilling && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                onBilling();
              }}
            >
              <CreditCard size={16} className="text-brand-orange" /> Plan and billing
            </button>
          )}
          {admin && (
            <a href="/admin" role="menuitem" className={item}>
              <Shield size={16} className="text-brand-orange" /> Admin
            </a>
          )}
          <form method="post" action="/app/auth/signout" className="border-t border-foreground/10">
            <button type="submit" role="menuitem" className={item}>
              <LogOut size={16} className="text-brand-orange" /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
