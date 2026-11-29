import { CreditCard, LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** The account menu behind the profile picture: billing and signing out. */
export function AccountMenu({
  name,
  email,
  avatarUrl,
  planName,
  onBilling,
}: {
  name: string | null;
  email: string;
  avatarUrl: string | null;
  planName: string;
  onBilling: () => void;
}) {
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
