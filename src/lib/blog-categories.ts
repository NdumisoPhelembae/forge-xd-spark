// WordPress category helper, kept apart from blog.ts so it can be tested without
// the image imports that only the bundler understands.
export type WordPressTerm = { name?: string; taxonomy?: string };

export function getWordPressCategories(termGroups?: WordPressTerm[][]): string[] {
  const groups = termGroups ?? [];
  const explicitCategories = groups.flat().filter((term) => term.taxonomy === "category");
  const categoryTerms = explicitCategories.length > 0 ? explicitCategories : (groups[0] ?? []);
  const names = categoryTerms
    .map((term) => term.name?.trim())
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)].length > 0 ? [...new Set(names)] : ["Journal"];
}
