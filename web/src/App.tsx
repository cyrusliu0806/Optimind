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
  { key: "arena", en: "Arena", zh: "算法竞技场" },
  { key: "agentws", en: "AI Agent", zh: "智能建模", mobileOnly: true },
  { key: "agentiq", en: "Portfolio", zh: "策略透视" },
  { key: "verify", en: "Verify", zh: "验证中心" },
  { key: "researchlab", en: "Evidence", zh: "实证研究" },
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
  const [menuOpen, setMenuOpen] = useState(false);
  const isZh = lang === "zh";

  const go = (next: PageKey, preset?: "knapsack" | "assignment" | "jobshop") => {
    if (preset) setPresetType(preset);
    setPage(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div>
      <header className="om-topbar">
        <button type="button" className="om-brand" onClick={() => go("home")} aria-label="Optimind">
          <BrandMark size={36} />
          <div>
            <div className="om-brand-title">Optimind</div>
            <div className="om-brand-sub">{isZh ? "自主优化与可信决策" : "Verified Optimization"}</div>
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
            {isZh ? "智能建模" : "AI Agent"}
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
        {page === "studio" && <StudioPage initialType={presetType} />}
        {page === "arena" && <ArenaPage />}
        {page === "agentws" && <AgentWorkspacePage />}
        {page === "agentiq" && <AgentIQPage />}
        {page === "verify" && <VerifyCenterPage />}
        {page === "researchlab" && <ResearchPage />}
      </main>

      <footer className="om-footer">
        <span>
          {isZh
            ? "© 2026 Optimind · AI 负责提议，数学负责裁决。"
            : "© 2026 Optimind · AI proposes; mathematics decides."}
        </span>
        <span>
          {isZh
            ? "MIT 开源 · 独立复算验证 · 负面实验结果全保留"
            : "MIT Licensed · Independent Recompute Verification · Negative Results Disclosed"}
        </span>
      </footer>
    </div>
  );
}
