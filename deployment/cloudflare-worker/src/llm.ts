import { checkInstanceCaps, detectProblemType, type ProblemType } from "./solvers";

export interface LLMConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  protocol: "anthropic" | "openai";
  timeoutMs: number;
}

const SYSTEM_PROMPT = `You are Optimind's mathematical modeling assistant.
Convert the user's natural-language optimization problem into a STRICT JSON object matching ONE of these exact schemas:

1. Knapsack:
   {"problem_type":"knapsack","payload":{"items":[{"id":"string","weight":number,"value":number}],"capacity":number},"assumptions":["..."]}
2. Assignment:
   {"problem_type":"assignment","payload":{"agent_ids":["a1"],"task_ids":["t1"],"costs":[[number]],"allowed":[[boolean]],"agent_capacity":1},"assumptions":["..."]}
3. Job-Shop:
   {"problem_type":"jobshop","payload":{"machines":["m1"],"jobs":[{"id":"j1","operations":[{"id":"o1","machine":"m1","duration":number}]}]},"assumptions":["..."]}

If critical numbers are missing or ambiguous, return:
{"problem_type":null,"payload":null,"clarifications":["specific question"]}

Output JSON ONLY. No markdown fences, no commentary. Never invent missing weights, costs, or durations.`;

export async function parseNaturalLanguageProblem(
  text: string,
  llm: LLMConfig,
  typeHint?: ProblemType | null,
): Promise<{
  problem_type: ProblemType | null;
  payload: Record<string, any> | null;
  assumptions: string[];
  clarifications: string[];
  calls: number;
  tokens: number;
  error?: string;
}> {
  const endpoint =
    llm.protocol === "openai"
      ? `${llm.baseUrl.replace(/\/$/, "")}/chat/completions`
      : `${llm.baseUrl.replace(/\/$/, "")}/v1/messages`;
  const headers: Record<string, string> =
    llm.protocol === "openai"
      ? { "content-type": "application/json", authorization: `Bearer ${llm.apiKey}` }
      : {
          "content-type": "application/json",
          authorization: `Bearer ${llm.apiKey}`,
          "x-api-key": llm.apiKey,
          "anthropic-version": "2023-06-01",
        };
  const userPrompt = typeHint ? `Hint: problem type is ${typeHint}.\n\n${text}` : text;
  const body =
    llm.protocol === "openai"
      ? {
          model: llm.model,
          max_tokens: 2048,
          temperature: 0.1,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userPrompt },
          ],
        }
      : {
          model: llm.model,
          max_tokens: 2048,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content: userPrompt }],
        };

  const deadline = Date.now() + llm.timeoutMs;
  let totalCalls = 0;
  let totalTokens = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 200) break;
    totalCalls++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
      if (!res.ok) continue;
      const data: any = await res.json();
      const usage = data?.usage || {};
      totalTokens += Number(usage.input_tokens || 0) + Number(usage.output_tokens || 0) + Number(usage.total_tokens || 0);
      const rawText =
        llm.protocol === "openai"
          ? String(data?.choices?.[0]?.message?.content || "").trim()
          : String((data?.content || []).find((b: any) => b.type === "text")?.text || "").trim();
      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) continue;
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed.clarifications) && parsed.clarifications.length && !parsed.payload) {
        return {
          problem_type: null,
          payload: null,
          assumptions: [],
          clarifications: parsed.clarifications.map(String),
          calls: totalCalls,
          tokens: totalTokens,
        };
      }
      if (!parsed.payload || typeof parsed.payload !== "object") continue;
      const ptype = detectProblemType(parsed.payload);
      const capErr = checkInstanceCaps(ptype, parsed.payload);
      if (capErr) {
        return { problem_type: ptype, payload: null, assumptions: [], clarifications: [], calls: totalCalls, tokens: totalTokens, error: capErr };
      }
      return {
        problem_type: ptype,
        payload: parsed.payload,
        assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions.map(String) : [],
        clarifications: [],
        calls: totalCalls,
        tokens: totalTokens,
      };
    } catch {
      // retry within shared strict deadline
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    problem_type: null,
    payload: null,
    assumptions: [],
    clarifications: [],
    calls: totalCalls,
    tokens: totalTokens,
    error: "AI modeling did not return a valid structured problem within budget.",
  };
}
