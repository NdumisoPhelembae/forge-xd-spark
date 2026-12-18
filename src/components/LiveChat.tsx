import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { TAWK_SRC, showLiveChat } from "../lib/live-chat";

type TawkApi = {
  onLoad?: () => void;
  hideWidget?: () => void;
  showWidget?: () => void;
};

type TawkWindow = Window & { Tawk_API?: TawkApi; Tawk_LoadStart?: Date };

// Loads the tawk.to chat once, on the first public page a visitor opens, and
// hides it on pages where it stays off as they move around the site.
export function LiveChat() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    const w = window as TawkWindow;
    const visible = showLiveChat(pathname);
    const loaded = Boolean(document.querySelector(`script[src="${TAWK_SRC}"]`));

    if (!loaded) {
      if (!visible) return;
      w.Tawk_API = w.Tawk_API || {};
      w.Tawk_LoadStart = new Date();
      w.Tawk_API.onLoad = () => {
        if (!showLiveChat(window.location.pathname)) w.Tawk_API?.hideWidget?.();
      };
      const s1 = document.createElement("script");
      s1.async = true;
      s1.src = TAWK_SRC;
      s1.charset = "UTF-8";
      s1.setAttribute("crossorigin", "*");
      document.body.appendChild(s1);
      return;
    }

    if (visible) w.Tawk_API?.showWidget?.();
    else w.Tawk_API?.hideWidget?.();
  }, [pathname]);

  return null;
}
