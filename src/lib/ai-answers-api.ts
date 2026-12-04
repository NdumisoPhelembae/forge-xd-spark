// Server functions for the AI answers tab.
import { createServerFn } from "@tanstack/react-start";
import type { Platform } from "./ai-answers";
import type { AiAnswersState } from "./server/ai-answers.server";

async function signedInUser() {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const { readCookie, SESSION_COOKIE, userForSession } = await import("./server/accounts.server");
  return userForSession(readCookie(getRequestHeader("cookie"), SESSION_COOKIE));
}

type Result = { ok: true } | { ok: false; error: string };

async function guard(run: () => Promise<unknown>): Promise<Result> {
  const mod = await import("./server/ai-answers.server");
  try {
    await run();
    return { ok: true };
  } catch (error) {
    if (error instanceof mod.AiAnswersError) return { ok: false, error: error.message };
    if (error instanceof Error && error.name === "ReadOnlyError")
      return { ok: false, error: error.message };
    const { GapError } = await import("./server/gaps.server");
    if (error instanceof GapError) return { ok: false, error: error.message };
    console.error("AI answers request failed:", error);
    return { ok: false, error: "That did not work. Please try again." };
  }
}

export const getAiAnswers = createServerFn({ method: "GET" }).handler(
  async (): Promise<AiAnswersState | null> => {
    const user = await signedInUser();
    if (!user) return null;
    const { aiAnswersState } = await import("./server/ai-answers.server");
    try {
      return await aiAnswersState(user);
    } catch (error) {
      console.error("AI answers state failed:", error);
      return null;
    }
  },
);

export const addAiQuestions = createServerFn({ method: "POST" })
  .inputValidator((d: { questions: string[] }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/ai-answers.server");
    return guard(() => mod.addQuestions(user, data.questions));
  });

export const removeAiQuestion = createServerFn({ method: "POST" })
  .inputValidator((d: { id: number }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/ai-answers.server");
    return guard(() => mod.removeQuestion(user, Number(data.id)));
  });

export const getAiAnswer = createServerFn({ method: "GET" })
  .inputValidator((d: { id: number; platform: Platform }) => d)
  .handler(async ({ data }) => {
    const user = await signedInUser();
    if (!user) return null;
    const { answerDetail } = await import("./server/ai-answers.server");
    return answerDetail(user, Number(data.id), data.platform).catch(() => null);
  });

export const planAiFanout = createServerFn({ method: "POST" })
  .inputValidator((d: { query: string }) => d)
  .handler(async ({ data }): Promise<Result> => {
    const user = await signedInUser();
    if (!user) return { ok: false, error: "Your session ended. Please sign in again." };
    const mod = await import("./server/ai-answers.server");
    return guard(() => mod.planFanout(user, data.query));
  });
