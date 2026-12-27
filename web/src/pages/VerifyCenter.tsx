import { useMemo, useState } from "react";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

interface TamperPreset {
  key: string;
  enTitle: string;
  enSub: string;
  zhTitle: string;
  zhSub: string;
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
    enTitle: "Forged Objective (200)",
    enSub: "Claims 200; actual sum is 83",
    zhTitle: "伪造目标值 200",
    zhSub: "实际所选价值和仅 83",
    problem: KNAPSACK_BASE,
    solution: { selected: ["gpu-hour", "cleanroom"], objective: 200 },
  },
  {
    key: "cap-exceeded",
    enTitle: "Capacity Exceeded",
    enSub: "Weight 28 > budget 25",
    zhTitle: "超容量违约",
    zhSub: "总重量 28 超过上限 25",
    problem: KNAPSACK_BASE,
    solution: { selected: ["gpu-hour", "cryostat", "cleanroom"], objective: 113 },
  },
  {
    key: "machine-overlap",
    enTitle: "Machine Overlap",
    enSub: "Two jobs collide on m1",
    zhTitle: "车间机器重叠冲突",
    zhSub: "m1 上两道工序时间重叠",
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
    enTitle: "Valid Reference",
    enSub: "Weight 24, honest value 100",
    zhTitle: "合规参考解",
    zhSub: "总重 24，真实价值 100",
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
  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pOk = useMemo(() => {
    try { JSON.parse(problemText); return true; } catch { return false; }
  }, [problemText]);
  const sOk = useMemo(() => {
    try { JSON.parse(solutionText); return true; } catch { return false; }
  }, [solutionText]);

  function loadPreset(p: TamperPreset) {
    setActiveKey(p.key);
    setProblemText(JSON.stringify(p.problem, null, 2));
    setSolutionText(JSON.stringify(p.solution, null, 2));
    setData(null);
    setError(null);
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
          <h1>{isZh ? "独立验证中心" : "Verification Center"}</h1>
          <p>
            {isZh
              ? "完全不依赖求解器内部状态，从原始数据逐项复算约束与目标值，并签发 SHA-256 摘要与验证证书。"
              : "Stateless recomputation with zero solver trust. Every constraint and objective is checked from raw data and signed with a SHA-256 digest."}
          </p>
        </div>
        <Pill text={isZh ? "对抗篡改测试台" : "Adversarial Tamper Lab"} tone="warn" dot />
      </div>

      <div className="om-card om-stack" style={{ gap: 12 }}>
        <strong style={{ fontSize: 14 }}>{isZh ? "一键对抗测试场景" : "One-Click Tamper Presets"}</strong>
        <div className="om-grid-4">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="om-preset-btn"
              style={activeKey === p.key ? { borderColor: "var(--brand)", background: "var(--brand-dim)" } : undefined}
              onClick={() => loadPreset(p)}
            >
              <strong>{isZh ? p.zhTitle : p.enTitle}</strong>
              {isZh ? p.zhSub : p.enSub}
            </button>
          ))}
        </div>
      </div>

      <div className="om-grid-even">
        <div className="om-card om-stack" style={{ gap: 10 }}>
          <strong style={{ fontSize: 14 }}>{isZh ? "问题实例 JSON" : "Problem Instance"}</strong>
          <textarea
            className="om-textarea"
            value={problemText}
            onChange={(e) => setProblemText(e.target.value)}
            spellCheck={false}
            style={{ minHeight: 220 }}
          />
          {!pOk && <div className="om-callout danger">{isZh ? "JSON 格式错误" : "Invalid JSON"}</div>}
        </div>
        <div className="om-card om-stack" style={{ gap: 10 }}>
          <strong style={{ fontSize: 14 }}>{isZh ? "候选解 JSON" : "Candidate Solution"}</strong>
          <textarea
            className="om-textarea"
            value={solutionText}
            onChange={(e) => setSolutionText(e.target.value)}
            spellCheck={false}
            style={{ minHeight: 220 }}
          />
          {!sOk && <div className="om-callout danger">{isZh ? "JSON 格式错误" : "Invalid JSON"}</div>}
        </div>
      </div>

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
        <div className={`om-card om-callout ${data.feasible ? "ok" : "danger"}`} style={{ padding: "18px 22px" }}>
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
            <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
              {data.violations?.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
