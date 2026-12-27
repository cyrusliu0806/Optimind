import { parseNaturalLanguageProblem, type LLMConfig } from "./llm";
import {
  EXAMPLES,
  LIMITS,
  availableAlgorithms,
  checkInstanceCaps,
  detectProblemType,
  digestProblem,
  runOracle,
  runSolveStrategy,
  runSolver,
  runVerifier,
  type ProblemType,
} from "./solvers";

export interface Env {
  ASSETS?: Fetcher;
  OPTIMIND_LLM_API_KEY?: string;
  OPTIMIND_LLM_BASE_URL?: string;
  OPTIMIND_LLM_MODEL?: string;
  OPTIMIND_LLM_PROTOCOL?: "anthropic" | "openai";
}

const MAX_BODY_BYTES = 128 * 1024;
const AGENT_TIMEOUT_MS = 18000;
const MAX_AGENT_CONCURRENCY = 4;
let activeAgentCalls = 0;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept",
};

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(), camera=(), microphone=()",
};

class PayloadTooLargeError extends Error {
  constructor() {
    super(`Request body exceeds ${MAX_BODY_BYTES} bytes limit.`);
  }
}

async function readJsonWithLimit(request: Request, maxBytes = MAX_BODY_BYTES): Promise<any> {
  const cl = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(cl) && cl > maxBytes) throw new PayloadTooLargeError();
  if (!request.body) throw new Error("Request body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    combined.set(c, off);
    off += c.byteLength;
  }
  const text = new TextDecoder().decode(combined);
  if (!text.trim()) throw new Error("Request body must be valid JSON.");
  return JSON.parse(text);
}

function jsonRes(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

function llmFromEnv(env: Env): LLMConfig | null {
  if (!env.OPTIMIND_LLM_API_KEY || !env.OPTIMIND_LLM_BASE_URL) return null;
  return {
    apiKey: env.OPTIMIND_LLM_API_KEY,
    baseUrl: env.OPTIMIND_LLM_BASE_URL,
    model: env.OPTIMIND_LLM_MODEL || "glm-5.3-flash",
    protocol: env.OPTIMIND_LLM_PROTOCOL === "openai" ? "openai" : "anthropic",
    timeoutMs: AGENT_TIMEOUT_MS,
  };
}

function logEvent(ev: Record<string, unknown>) {
  console.log(JSON.stringify({ service: "optimind", ts: new Date().toISOString(), ...ev }));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId = crypto.randomUUID();
    const reqHdr = { "x-request-id": requestId };
    const url = new URL(request.url);
    const path = url.pathname;
    const started = Date.now();

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...SECURITY_HEADERS, ...reqHdr } });
    }

    try {
      if (path === "/health") {
        const aiOn = Boolean(llmFromEnv(env));
        return jsonRes(
          {
            status: "ok",
            service: "optimind",
            engine: aiOn ? "ai+exact-verified" : "exact-verified",
            llm_enabled: aiOn,
            problem_types: ["knapsack", "assignment", "jobshop"],
            limits: {
              body_bytes: MAX_BODY_BYTES,
              agent_timeout_ms: AGENT_TIMEOUT_MS,
              max_agent_concurrency: MAX_AGENT_CONCURRENCY,
              ...LIMITS,
            },
          },
          200,
          { "cache-control": "no-store", ...reqHdr },
        );
      }

      if (path === "/api/capabilities") {
        return jsonRes(
          {
            service: "Optimind",
            problem_types: ["knapsack", "assignment", "jobshop"],
            solvers: {
              knapsack: availableAlgorithms("knapsack"),
              assignment: availableAlgorithms("assignment"),
              jobshop: availableAlgorithms("jobshop"),
            },
            limits: {
              body_bytes: MAX_BODY_BYTES,
              agent_timeout_ms: AGENT_TIMEOUT_MS,
              max_agent_concurrency: MAX_AGENT_CONCURRENCY,
              ...LIMITS,
            },
            endpoints: {
              examples: "GET /api/examples",
              solve: "POST /api/solve",
              arena: "POST /api/arena",
              verify: "POST /api/verify",
              oracle: "POST /api/oracle",
              agent_status: "GET /api/agent/status",
              agent_task: "POST /api/agent/task",
            },
            disclosures: {
              independent_verifier: true,
              exact_oracles_small_instances: true,
              negative_results_retained: true,
              llm_proposes_math_decides: true,
            },
          },
          200,
          { "cache-control": "public, max-age=300", ...reqHdr },
        );
      }

      if (path === "/api/examples") {
        return jsonRes(EXAMPLES, 200, { "cache-control": "public, max-age=300", ...reqHdr });
      }

      if (path === "/api/solve" && request.method === "POST") {
        const body = await readJsonWithLimit(request);
        const ptype = detectProblemType(body.problem);
        const capErr = checkInstanceCaps(ptype, body.problem);
        if (capErr) return jsonRes({ ok: false, error: capErr }, 422, reqHdr);
        const strategy = ["fixed-single", "fixed-portfolio", "adaptive"].includes(body.strategy) ? body.strategy : "adaptive";
        const wall = Math.max(0.1, Math.min(30, Number(body?.budget?.max_wall_seconds ?? 10)));
        const report = await runSolveStrategy(ptype, body.problem, strategy, wall);
        logEvent({ level: "info", request_id: requestId, path, ptype, strategy, ms: Date.now() - started });
        return jsonRes({ ok: true, budget_seconds: wall, ...report }, 200, { "cache-control": "no-store", ...reqHdr });
      }

      if (path === "/api/arena" && request.method === "POST") {
        const body = await readJsonWithLimit(request);
        const ptype = detectProblemType(body.problem);
        const capErr = checkInstanceCaps(ptype, body.problem);
        if (capErr) return jsonRes({ ok: false, error: capErr }, 422, reqHdr);
        const all = availableAlgorithms(ptype);
        const reqAlgos = Array.isArray(body.algorithms) && body.algorithms.length ? body.algorithms : all;
        const selected = all.filter((a) => reqAlgos.includes(a));
        if (!selected.length) {
          return jsonRes({ ok: false, error: `Unknown algorithms; available: ${all.join(", ")}` }, 422, reqHdr);
        }
        const wall = Math.max(0.1, Math.min(30, Number(body?.budget?.max_wall_seconds ?? 6)));
        const entries = selected.map((algo) => runSolver(ptype, body.problem, algo, wall / selected.length));
        const sense = ptype === "knapsack" ? "max" : "min";
        let best: { solver: string; objective: number } | null = null;
        for (const e of entries) {
          if (!e.valid || e.objective === null) continue;
          if (!best || (sense === "max" ? e.objective > best.objective : e.objective < best.objective)) {
            best = { solver: e.solver, objective: e.objective };
          }
        }
        return jsonRes(
          {
            ok: true,
            mode: body.mode === "portfolio" ? "portfolio" : "benchmark",
            problem_type: ptype,
            entries,
            best,
            consistency_violations: [],
            total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
          },
          200,
          { "cache-control": "no-store", ...reqHdr },
        );
      }

      if (path === "/api/verify" && request.method === "POST") {
        const body = await readJsonWithLimit(request);
        const ptype = detectProblemType(body.problem);
        const capErr = checkInstanceCaps(ptype, body.problem);
        if (capErr) return jsonRes({ ok: false, error: capErr }, 422, reqHdr);
        const rep = runVerifier(ptype, body.problem, body.solution);
        const digest = await digestProblem(body.problem);
        return jsonRes(
          {
            ok: true,
            problem_type: ptype,
            problem_digest: digest,
            feasible: rep.ok,
            violations: rep.violations,
            recomputed_objective: rep.recomputed_objective ?? null,
            verifier: "independent recomputation (no solver state)",
          },
          200,
          { "cache-control": "no-store", ...reqHdr },
        );
      }

      if (path === "/api/oracle" && request.method === "POST") {
        const body = await readJsonWithLimit(request);
        const ptype = detectProblemType(body.problem);
        const capErr = checkInstanceCaps(ptype, body.problem);
        if (capErr) return jsonRes({ ok: false, error: capErr }, 422, reqHdr);
        const oracle = runOracle(ptype, body.problem);
        return jsonRes({ ok: true, problem_type: ptype, oracle }, 200, { "cache-control": "no-store", ...reqHdr });
      }

      if (path === "/api/agent/status") {
        const aiOn = Boolean(llmFromEnv(env));
        return jsonRes(
          {
            provider_configured: aiOn,
            mode: aiOn ? "ai+deterministic" : "deterministic",
            model: "",
            limits: { body_bytes: MAX_BODY_BYTES, agent_timeout_ms: AGENT_TIMEOUT_MS, max_agent_concurrency: MAX_AGENT_CONCURRENCY },
          },
          200,
          { "cache-control": "no-store", ...reqHdr },
        );
      }

      if (path === "/api/agent/task" && request.method === "POST") {
        const body = await readJsonWithLimit(request);
        const stages: Array<Record<string, any>> = [];
        let ptype: ProblemType | null = null;
        let payload: Record<string, any> | null = body.payload && typeof body.payload === "object" ? body.payload : null;
        let calls = 0;
        let tokens = 0;
        let mode = "deterministic";

        if (payload) {
          ptype = detectProblemType(payload);
          const capErr = checkInstanceCaps(ptype, payload);
          if (capErr) return jsonRes({ ok: false, error: capErr }, 422, reqHdr);
          stages.push({ stage: "model", status: "structured_input", problem_type: ptype });
        } else {
          const text = String(body.text || "").trim();
          if (!text) return jsonRes({ ok: false, error: "Provide natural-language text or a structured payload." }, 422, reqHdr);
          const saturated = activeAgentCalls >= MAX_AGENT_CONCURRENCY;
          const llm = saturated ? null : llmFromEnv(env);
          if (!llm) {
            return jsonRes(
              {
                ok: false,
                mode: "deterministic",
                stages: [{ stage: "model", status: "unavailable", reason: saturated ? "concurrency_cap" : "provider_not_configured" }],
                problem_type: null,
                problem_digest: null,
                best: null,
                verified: null,
                verification_violations: [],
                stop_reason: null,
                llm_usage: {},
                total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
                failure: saturated ? "server_busy" : "structured_payload_required",
              },
              200,
              reqHdr,
            );
          }
          activeAgentCalls += 1;
          try {
            const parsed = await parseNaturalLanguageProblem(text, llm, body.type_hint ?? null);
            calls = parsed.calls;
            tokens = parsed.tokens;
            mode = "ai+deterministic";
            if (parsed.clarifications.length) {
              stages.push({ stage: "model", status: "clarification_needed", clarifications: parsed.clarifications });
              return jsonRes(
                {
                  ok: true,
                  mode,
                  stages,
                  problem_type: null,
                  problem_digest: null,
                  best: null,
                  verified: null,
                  verification_violations: [],
                  stop_reason: "clarification_needed",
                  llm_usage: { calls, tokens },
                  total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
                  failure: null,
                },
                200,
                reqHdr,
              );
            }
            if (!parsed.payload || !parsed.problem_type) {
              stages.push({ stage: "model", status: "failed", error: parsed.error || "Unable to construct valid model." });
              return jsonRes(
                {
                  ok: false,
                  mode,
                  stages,
                  problem_type: parsed.problem_type,
                  problem_digest: null,
                  best: null,
                  verified: null,
                  verification_violations: [],
                  stop_reason: "model_failed",
                  llm_usage: { calls, tokens },
                  total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
                  failure: parsed.error || "modeling_failed",
                },
                200,
                reqHdr,
              );
            }
            ptype = parsed.problem_type;
            payload = parsed.payload;
            stages.push({ stage: "model", status: "ok", problem_type: ptype, attempts: calls, assumptions: parsed.assumptions });
          } finally {
            activeAgentCalls = Math.max(0, activeAgentCalls - 1);
          }
        }

        stages.push({ stage: "validate", status: "ok", problem_type: ptype });
        const wall = Math.max(0.1, Math.min(20, Number(body.solve_wall_seconds ?? 5)));
        const solved = await runSolveStrategy(ptype!, payload!, "adaptive", wall);
        stages.push({ stage: "solve", status: solved.best ? "ok" : "failed", strategy: "adaptive", stop_reason: solved.stop_reason, trace: solved.trace, features: solved.features });

        const bestEntry = solved.entries.find((e) => solved.best && e.solver === solved.best.solver && e.valid);
        const verified = Boolean(bestEntry && bestEntry.valid);
        stages.push({
          stage: "verify",
          status: verified ? "ok" : "failed",
          method: "independent recomputation (no solver state)",
          violations: bestEntry ? bestEntry.violations : ["no feasible verified solution"],
        });

        return jsonRes(
          {
            ok: verified,
            mode,
            stages,
            problem_type: ptype,
            problem_payload: payload,
            problem_digest: solved.problem_digest,
            best: solved.best,
            best_solution: bestEntry?.solution ?? null,
            verified,
            verification_violations: bestEntry ? bestEntry.violations : [],
            stop_reason: solved.stop_reason,
            llm_usage: { calls, tokens },
            total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
            failure: verified ? null : "no_verified_solution",
          },
          200,
          { "cache-control": "no-store", ...reqHdr },
        );
      }

      if (path.startsWith("/api/")) {
        return jsonRes({ ok: false, error: "Not Found" }, 404, reqHdr);
      }

      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response("Not Found", { status: 404, headers: { ...SECURITY_HEADERS, ...reqHdr } });
    } catch (err: any) {
      if (err instanceof PayloadTooLargeError) {
        return jsonRes({ ok: false, error: err.message }, 413, reqHdr);
      }
      logEvent({ level: "error", request_id: requestId, path, message: err?.message ?? String(err) });
      return jsonRes({ ok: false, error: err?.message ?? "Request failed" }, 422, reqHdr);
    }
  },
};
