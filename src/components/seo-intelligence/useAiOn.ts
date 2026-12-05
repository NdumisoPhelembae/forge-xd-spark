// Whether AI runs for this account (a paid plan and AI set up), asked once per page load.
import { useEffect, useState } from "react";
import { getAiStatus } from "../../lib/ai-layer-api";

let status: Promise<boolean> | null = null;

export function useAiOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    const asked = (status ??= getAiStatus()
      .then((s) => s.on)
      .catch(() => false));
    void asked.then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);
  return on;
}
