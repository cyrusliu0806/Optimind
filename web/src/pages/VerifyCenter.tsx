import { useMemo, useState } from "react";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

interface TamperPreset {
  key: string;
  enTitle: string;
  enSub: string;
  enClaim: string;
  zhTitle: string;
  zhSub: string;
  zhClaim: string;
  problem: Record<string, any>;
  solution: Record<string, any>;
}

const KNAPSACK_BASE = {
  items: [
    { id: "gpu-hour", weight: 12, value: 48 },
    { id: "cryostat", weight: 7, value: 30 },
    { id: "mass-spec", weight: 5, value: 22 },
    { id: "cleanroom", weight: 9, value: 35 },
  ],
  capacity: 25,
};

const PRESETS: TamperPreset[] = [
  {
    key: "forged-obj",
    enTitle: "Forged Value Claim",
    enSub: "Claims 200; actual sum is 83",
    enClaim: "Candidate picks [gpu-hour (48), cleanroom (35)] within capacity 25, yet claims total value = 200.",
    zhTitle: "虚报目标收益 (200)",
    zhSub: "实际价值和仅 83",
    zhClaim: "候选方案选择 [gpu-hour (48), cleanroom (35)]，总重 21 未超预算 25，却虚报总价值 = 200。",
    problem: KNAPSACK_BASE,
    solution: { selected: ["gpu-hour", "cleanroom"], objective: 200 },
  },
  {
    key: "cap-exceeded",
    enTitle: "Hidden Overload",
    enSub: "Weight 28 > capacity 25",
    enClaim: "Candidate picks [gpu-hour (12), cryostat (7), cleanroom (9)] — honest value 113, silently overloads capacity 25.",
    zhTitle: "隐蔽超载违约",
    zhSub: "总重 28 超过上限 25",
    zhClaim: "候选方案选择 [gpu-hour (12), cryostat (7), cleanroom (9)]，虽算对了价值 113，但总重量 28 > 25。",
    problem: KNAPSACK_BASE,
    solution: { selected: ["gpu-hour", "cryostat", "cleanroom"], objective: 113 },
  },
  {
    key: "machine-overlap",
    enTitle: "Machine Collision",
    enSub: "Two jobs collide on m1",
    enClaim: "Job j1 occupies machine m1 during [0, 5], while j2 starts on m1 at t = 2 — overlapping by 3 minutes.",
    zhTitle: "车间机器重叠冲突",
    zhSub: "m1 在 [2,5] 被两工件抢占",
    zhClaim: "工件 j1 在 [0, 5] 占用机器 m1，但 j2 在 t=2 就闯入 m1，造成 3 分钟排产撞车。",
    problem: {
      machines: ["m1", "m2"],
      jobs: [
        { id: "j1", operations: [{ id: "o1a", machine: "m1", duration: 5 }, { id: "o1b", machine: "m2", duration: 4 }] },
        { id: "j2", operations: [{ id: "o2a", machine: "m1", duration: 4 }, { id: "o2b", machine: "m2", duration: 3 }] },
      ],
    },
    solution: {
      schedule: [
        { op_id: "o1a", job: "j1", machine: "m1", start: 0, end: 5 },
        { op_id: "o1b", job: "j1", machine: "m2", start: 5, end: 9 },
        { op_id: "o2a", job: "j2", machine: "m1", start: 2, end: 6 },
        { op_id: "o2b", job: "j2", machine: "m2", start: 6, end: 9 },
      ],
      objective: 9,
    },
  },
  {
    key: "valid-ref",
    enTitle: "Honest Feasible Plan",
    enSub: "Weight 24, honest value 100",
    enClaim: "Candidate picks [gpu-hour (12,48), cryostat (7,30), mass-spec (5,22)] — weight 24 ≤ 25, exact value = 100.",
    zhTitle: "合规参考方案",
    zhSub: "总重 24，真实价值 100",
    zhClaim: "候选方案选择 [gpu-hour (12,48), cryostat (7,30), mass-spec (5,22)]，总重 24 ≤ 25，真实总价值 = 100。",
    problem: KNAPSACK_BASE,
    solution: { selected: ["gpu-hour", "cryostat", "mass-spec"], objective: 100 },
  },
];

interface VerifyData {
  ok: boolean;
  error?: string;
  problem_type?: string;
  problem_digest?: string;
  feasible?: boolean;
  recomputed_objective?: number | null;
  violations?: string[];
  verifier?: string;
}

export function VerifyCenterPage() {
  const { lang } = useLang();
  const isZh = lang === "zh";

  const [activeKey, setActiveKey] = useState(PRESETS[0].key);
  const [problemText, setProblemText] = useState(() => JSON.stringify(PRESETS[0].problem, null, 2));
  const [solutionText, setSolutionText] = useState(() => JSON.stringify(PRESETS[0].solution, null, 2));
  const [claimedOverride, setClaimedOverride] = useState<string>("200");
  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activePreset = PRESETS.find((p) => p.key === activeKey) || PRESETS[0];
  const isKnapsackPreset = activeKey !== "machine-overlap";
  const pOk = useMemo(() => { try { JSON.parse(problemText); return true; } catch { return false; } }, [problemText]);
  const sOk = useMemo(() => { try { JSON.parse(solutionText); return true; } catch { return false; } }, [solutionText]);

  function loadPreset(p: TamperPreset) {
    setActiveKey(p.key);
    setProblemText(JSON.stringify(p.problem, null, 2));
    setSolutionText(JSON.stringify(p.solution, null, 2));
    setClaimedOverride(String(p.solution.objective ?? ""));
    setData(null);
    setError(null);
  }

  function updateClaimedValue(val: string) {
    setClaimedOverride(val);
    try {
      const obj = JSON.parse(solutionText);
      const n = Number(val);
      if (Number.isFinite(n)) {
        obj.objective = n;
        setSolutionText(JSON.stringify(obj, null, 2));
      }
    } catch { /* ignore */ }
  }

  async function verify() {
    if (busy || !pOk || !sOk) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem: JSON.parse(problemText), solution: JSON.parse(solutionText) }),
      });
      const json = await res.json();
      setData(json);
      if (!json.ok) setError(json.error ?? "Verification failed");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!data) return;
    const tag = (data.problem_digest || String(Date.now())).slice(0, 10);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `optimind_verification_${tag}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="om-stack">
      <div className="om-page-head" style={{ alignItems: "center" }}>
        <div>
          <div className="om-idx-kicker">{isZh ? "零信任数学审计" : "Zero-Trust Audit"}</div>
          <h1>{isZh ? "独立验证中心" : "Verification Center"}</h1>
          <p>
            {isZh
              ? "不用管方案是哪个 AI 或求解器给的：点选篡改场景（甚至亲手改一个虚报数字），独立验证器从零复算并当场拦截。"
              : "Trust no AI or solver claim. Pick a tamper scenario — or edit the claimed number yourself — and watch the stateless verifier catch every mismatch."}
          </p>
        </div>
        <Pill text={isZh ? "对抗篡改测试台" : "Adversarial Tamper Lab"} tone="warn" dot />
      </div>

      <div className="om-grid-4">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`om-preset-btn ${activeKey === p.key ? "active" : ""}`.trim()}
            onClick={() => loadPreset(p)}
          >
            <strong>{isZh ? p.zhTitle : p.enTitle}</strong>
            {isZh ? p.zhSub : p.enSub}
          </button>
        ))}
      </div>

      <div className="om-card om-stack" style={{ gap: 16 }}>
        <div className="om-callout">
          <strong>{isZh ? "待审候选方案说明：" : "Candidate claim under audit: "}</strong>
          {isZh ? activePreset.zhClaim : activePreset.enClaim}
        </div>

        {isKnapsackPreset && (
          <label className="om-field" style={{ maxWidth: 260 }}>
            <span>{isZh ? "模拟篡改“声称总价值”" : "Tamper with claimed objective value"}</span>
            <input type="number" value={claimedOverride} onChange={(e) => updateClaimedValue(e.target.value)} />
          </label>
        )}

        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="om-btn om-btn-primary" disabled={!pOk || !sOk || busy} onClick={verify}>
            {busy ? (isZh ? "独立复算中…" : "Recomputing…") : isZh ? "执行独立验证 ▶" : "Verify Independently ▶"}
          </button>
          {data?.ok && (
            <button type="button" className="om-btn" onClick={download}>
              {isZh ? "下载验证证书 JSON" : "Download Certificate JSON"}
            </button>
          )}
          {error && <span style={{ color: "var(--danger)", fontSize: 13 }}>{error}</span>}
        </div>

        {data?.ok && (
          <div className={`om-callout ${data.feasible ? "ok" : "danger"}`} style={{ padding: "16px 20px" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <Pill
                text={
                  data.feasible
                    ? isZh ? "验证通过 · 可行解" : "VERIFIED · FEASIBLE"
                    : isZh ? "验证拒绝 · 检测到篡改/违约" : "REJECTED · VIOLATION DETECTED"
                }
                tone={data.feasible ? "ok" : "danger"}
                dot
              />
              {data.problem_type && <Pill text={data.problem_type} tone="muted" />}
              {data.recomputed_objective != null && (
                <span className="om-mono" style={{ fontSize: 12 }}>
                  {isZh ? `复算目标值：${data.recomputed_objective}` : `Recomputed objective: ${data.recomputed_objective}`}
                </span>
              )}
            </div>
            <div className="om-mono" style={{ fontSize: 12, opacity: 0.92 }}>
              {isZh ? "验证器原始输出：" : ""}
              {data.verifier} · sha256:{data.problem_digest?.slice(0, 12)}
            </div>
            {(data.violations?.length ?? 0) > 0 && (
              <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                {data.violations?.map((v, i) => (
                  <div key={i} className="om-mono" style={{ fontSize: 12.5 }}>{v}</div>
                ))}
              </div>
            )}
          </div>
        )}

        <details className="om-details">
          <summary>{isZh ? "展开查看 / 编辑原始 JSON（开发者审计）" : "Inspect / edit raw JSON (developer audit)"}</summary>
          <div className="om-grid-even" style={{ marginTop: 10 }}>
            <div className="om-stack" style={{ gap: 6 }}>
              <strong style={{ fontSize: 12.5 }}>{isZh ? "问题实例 JSON" : "Problem Instance"}</strong>
              <textarea className="om-textarea" value={problemText} onChange={(e) => setProblemText(e.target.value)} spellCheck={false} />
            </div>
            <div className="om-stack" style={{ gap: 6 }}>
              <strong style={{ fontSize: 12.5 }}>{isZh ? "候选解 JSON" : "Candidate Solution"}</strong>
              <textarea className="om-textarea" value={solutionText} onChange={(e) => setSolutionText(e.target.value)} spellCheck={false} />
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
