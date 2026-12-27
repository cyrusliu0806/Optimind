import { useState } from "react";
import { BrandMark } from "./components/BrandMark";
import { useTheme } from "./hooks/useTheme";
import { LangProvider, useLang } from "./lib/i18n";
import { HomePage } from "./pages/Overview";
import { StudioPage } from "./pages/Studio";
import { ArenaPage } from "./pages/Arena";
import { AgentWorkspacePage } from "./pages/AgentWorkspace";
import { AgentIQPage } from "./pages/AgentIQ";
import { VerifyCenterPage } from "./pages/VerifyCenter";
import { ResearchPage } from "./pages/Research";

export type PageKey = "home" | "studio" | "arena" | "agentws" | "agentiq" | "verify" | "researchlab";

const NAV_ITEMS: Array<{ key: PageKey; en: string; zh: string; mobileOnly?: boolean }> = [
  { key: "home", en: "Overview", zh: "总览" },
  { key: "studio", en: "Studio", zh: "求解工作台" },
  { key: "arena", en: "Arena", zh: "算法对比" },
  { key: "agentws", en: "AI Assistant", zh: "AI 助手", mobileOnly: true },
  { key: "agentiq", en: "Router", zh: "路由透视" },
  { key: "verify", en: "Verify", zh: "验证中心" },
  { key: "researchlab", en: "Benchmarks", zh: "基准实证" },
];

export default function App() {
  return (
    <LangProvider>
      <AppShell />
    </LangProvider>
  );
}

function AppShell() {
  const { lang, setLang } = useLang();
  const { theme, toggle } = useTheme();
  const [page, setPage] = useState<PageKey>("home");
  const [presetType, setPresetType] = useState<"knapsack" | "assignment" | "jobshop">("knapsack");
  const [pendingPrompt, setPendingPrompt] = useState<string>("");
  const [menuOpen, setMenuOpen] = useState(false);
  const isZh = lang === "zh";

  const go = (next: PageKey, preset?: "knapsack" | "assignment" | "jobshop", prompt?: string) => {
    if (preset) setPresetType(preset);
    if (prompt !== undefined) setPendingPrompt(prompt);
    setPage(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div>
      <header className="om-topbar">
        <button type="button" className="om-brand" onClick={() => go("home")} aria-label="Optimind">
          <BrandMark size={32} />
          <div>
            <div className="om-brand-title">{isZh ? "Optimind · 筹枢" : "Optimind"}</div>
            <div className="om-brand-tag">{isZh ? "筹枢 · 可信运筹" : "Verified Edge OR"}</div>
          </div>
        </button>

        <nav className={`om-nav ${menuOpen ? "open" : ""}`} aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`${page === item.key ? "active" : ""} ${item.mobileOnly ? "om-mobile-only" : ""}`.trim()}
              aria-current={page === item.key ? "page" : undefined}
              onClick={() => go(item.key)}
            >
              {isZh ? item.zh : item.en}
            </button>
          ))}
        </nav>

        <div className="om-top-actions">
          <div className="om-locale-switch" role="group" aria-label={isZh ? "界面语言" : "Language"}>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
              EN
            </button>
            <button type="button" aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>
              中文
            </button>
          </div>
          <button
            type="button"
            className="om-icon-btn"
            onClick={toggle}
            aria-label={isZh ? "切换深浅主题" : "Toggle light/dark theme"}
            title={isZh ? "切换深浅主题" : "Toggle light/dark theme"}
            aria-pressed={theme === "dark"}
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
          <button
            type="button"
            className={`om-btn om-btn-primary ${page === "agentws" ? "om-btn-active-nav" : ""}`.trim()}
            onClick={() => go("agentws")}
          >
            {isZh ? "AI 助手" : "AI Assistant"}
          </button>
          <button
            type="button"
            className="om-icon-btn om-menu-btn"
            aria-label={isZh ? "展开导航" : "Toggle menu"}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
      </header>

      <main className="om-container">
        {page === "home" && <HomePage onNavigate={go} />}
        {page === "studio" && <StudioPage initialType={presetType} onOpenAI={(p) => go("agentws", undefined, p)} />}
        {page === "arena" && <ArenaPage />}
        {page === "agentws" && <AgentWorkspacePage initialPrompt={pendingPrompt} onConsumePrompt={() => setPendingPrompt("")} />}
        {page === "agentiq" && <AgentIQPage />}
        {page === "verify" && <VerifyCenterPage />}
        {page === "researchlab" && <ResearchPage />}
      </main>

      <footer className="om-footer">
        <span>
          {isZh
            ? "© 2026 Optimind · AI 负责理解与提议，数学负责求解与裁决。"
            : "© 2026 Optimind · AI proposes; mathematics decides."}
        </span>
        <span>
          {isZh
            ? "MIT 开源 · 独立复算验证 · 冻结基准含负结果全公开"
            : "MIT Licensed · Independent Recompute Verification · Negative Results Disclosed"}
        </span>
      </footer>
    </div>
  );
}
