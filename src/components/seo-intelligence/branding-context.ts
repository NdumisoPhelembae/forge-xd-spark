// The account's report branding, for print headers and footers. Null shows ForgeXD.
import { createContext } from "react";
import type { Branding } from "../../lib/server/branding.server";

export const BrandingContext = createContext<Branding | null>(null);
