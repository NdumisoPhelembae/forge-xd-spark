// The live address of the site, kept apart from site.ts (which pulls in the
// blog and its images) so server files and tests can use it on their own.
export const SITE_URL = "https://forgexd.studio";
export const SITE_NAME = "ForgeXD";

export const absoluteUrl = (path: string) => {
  const clean = path === "/" ? "/" : `/${path.replace(/^\/+|\/+$/g, "")}`;
  return `${SITE_URL}${clean}`;
};
