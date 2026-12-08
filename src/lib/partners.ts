// Work with ForgeXD (9 December 2026): the choices on the application, shared
// by the form and the server. Pure.

export const BUDGETS = [
  "Under $1,000 a month",
  "$1,000 to $2,500 a month",
  "$2,500 to $5,000 a month",
  "$5,000 a month or more",
  "Not sure yet",
] as const;

export const TIMELINES = [
  "As soon as possible",
  "In the next 1 to 3 months",
  "Later this year",
] as const;

export const INTERESTS = [
  "A Growth Roadmap first",
  "Strategy and reviews, my team builds",
  "ForgeXD does the work",
  "Not sure, advise me",
] as const;

export type Application = {
  goal: string;
  budget: (typeof BUDGETS)[number];
  timeline: (typeof TIMELINES)[number];
  interest: (typeof INTERESTS)[number];
  notes: string;
};

/** Checks an application; returns a message for the first problem, or null. */
export function applicationProblem(a: Partial<Application>): string | null {
  if (!a.goal || a.goal.trim().length < 10)
    return "Tell us what you want to achieve, in a sentence or two.";
  if (!BUDGETS.includes(a.budget as never)) return "Choose a monthly budget range.";
  if (!TIMELINES.includes(a.timeline as never)) return "Choose when you want to start.";
  if (!INTERESTS.includes(a.interest as never))
    return "Choose how you would like to work together.";
  return null;
}
