// The signed in account's plan, for screens that hide what costs paid data on Free
// (cost per click, ad value, top spot, Google search checks, briefs).
import { createContext, useContext } from "react";
import type { PlanId } from "../../lib/plans";

export const PlanContext = createContext<PlanId | null>(null);

/** True on the Free plan: hide anything that costs paid data or is a paid feature. */
export function useIsFree(): boolean {
  return useContext(PlanContext) === "free";
}

/** True for the account owner: team members and client view accounts are never pitched. */
export const OwnerContext = createContext(false);

export function useIsOwner(): boolean {
  return useContext(OwnerContext);
}
