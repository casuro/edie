// Settings: one large dialog with its sections down the left, as T3 Code lays its settings out.
// Appearance, the subscriptions Edie can run on, usage kept on this Mac, privacy, and about.

import { cn } from "@/lib/utils";
import { ArrowUpRightIcon, ChartBarIcon, CheckIcon, InfoIcon, MonitorIcon, MoonIcon, PaintBrushIcon, PlugsConnectedIcon, ShieldCheckIcon, SunIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState, type ReactNode } from "react";
import { UsagePanel } from "./UsageView";
import { ProviderLogo } from "@/components/ai/provider-logo";
import type { Settings as Data } from "./types";

export type Theme = "system" | "light" | "dark";
type Section = "appearance" | "subscriptions" | "usage" | "privacy" | "about";
const REPO = "https://github.com/casuro/edie";

const SECTIONS: { id: Section; label: string; Icon: typeof InfoIcon }[] = [
  { id: "appearance", label: "Appearance", Icon: PaintBrushIcon },
  { id: "subscriptions", label: "Subscriptions", Icon: PlugsConnectedIcon },
  { id: "usage", label: "Usage", Icon: ChartBarIcon },
  { id: "privacy", label: "Privacy", Icon: ShieldCheckIcon },
  { id: "about", label: "About", Icon: InfoIcon },
];

/** One setting: what it is at the left, its control at the right. */
function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-6 border-b border-casuro-dark/8 py-4 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-casuro-dark">{title}</p>
        {hint && <p className="mt-0.5 text-[12.5px] leading-5 text-casuro-dark/55">{hint}</p>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

function Switch({ on, disabled, onChange }: { on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      className={cn("relative h-[22px] w-[38px] cursor-pointer rounded-full transition-colors disabled:cursor-default disabled:opacity-45", on ? "bg-casuro-dark" : "bg-casuro-dark/15")}>
      <span className={cn("absolute top-[3px] left-[3px] size-4 rounded-full bg-background transition-transform", on && "translate-x-4")} />
    </button>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-casuro-dark underline decoration-casuro-dark/25 underline-offset-2 hover:decoration-casuro-dark">{children}<ArrowUpRightIcon size={11} /></a>
);

function Appearance({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const options = [["system", "System", MonitorIcon], ["light", "Light", SunIcon], ["dark", "Dark", MoonIcon]] as const;
  return (
    <Row title="Colour scheme" hint="System follows your Mac.">
      <div className="flex gap-0.5 rounded-lg bg-casuro-muted p-[3px]">
        {options.map(([id, label, Icon]) => (
          <button key={id} type="button" onClick={() => setTheme(id)}
            className={cn("flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium", theme === id ? "bg-background text-casuro-dark" : "text-casuro-dark/55 hover:text-casuro-dark")}>
            <Icon size={14} />{label}
          </button>
        ))}
      </div>
    </Row>
  );
}

/** A subscription Edie can, or will, run on. */
function Provider({ name, logo, state, line, badge, children }: { name: string; logo: ReactNode; state: "ok" | "warn" | "off"; line: ReactNode; badge?: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-casuro-dark/10 p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-casuro-muted">{logo}</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[13.5px] font-medium text-casuro-dark">
            {name}
            <span className={cn("size-1.5 rounded-full", state === "ok" ? "bg-emerald-500" : state === "warn" ? "bg-amber-500" : "bg-casuro-dark/25")} />
          </p>
          <p className="mt-0.5 truncate text-[12.5px] text-casuro-dark/55">{line}</p>
        </div>
        {badge && <span className="shrink-0 rounded-md bg-casuro-muted px-2 py-1 text-[11.5px] font-medium text-casuro-dark/70">{badge}</span>}
      </div>
      {children && <div className="mt-3 border-t border-casuro-dark/8 pt-3 text-[12.5px] leading-5 text-casuro-dark/60">{children}</div>}
    </div>
  );
}

const Cmd = ({ children }: { children: string }) => <code className="rounded bg-casuro-muted px-1.5 py-0.5 font-mono text-[11.5px] text-casuro-dark">{children}</code>;

function Subscriptions({ data, refresh }: { data: Data; refresh: () => void }) {
  const c = data.claude, x = data.codex, ready = x.installed && x.plan === "chatgpt";
  return (
    <div className="space-y-3 pt-1">
      <Provider name="Claude" logo={<img src="./claude.svg" alt="" className="size-[18px]" />} state={c.ok ? "ok" : "warn"} badge={c.ok ? "In use" : undefined}
        line={c.ok ? <>{c.email} · <span className="capitalize">{c.plan}</span> plan</> : "Not ready"}>
        {c.ok ? (
          <div className="flex items-center gap-4 text-[13px] text-casuro-dark" title="Claude can open a new tab in your Chrome to watch a video you link, step through its frames, and check the pages it makes. Needs the Claude in Chrome extension.">
            <span className="flex-1 font-medium">Use Chrome</span>
            <Switch on={data.chrome} onChange={(on) => window.api.setChrome(on).then(refresh)} />
          </div>
        ) : <>{c.reason} Then reopen Settings.</>}
      </Provider>
      <Provider name="Codex" logo={<ProviderLogo provider="openai" size={18} />} state={ready ? "ok" : x.signedIn || x.installed ? "warn" : "off"} badge={ready ? "Ready" : undefined}
        line={!x.signedIn ? "Not signed in on this Mac" : x.plan === "chatgpt" ? "Signed in with your ChatGPT plan" : "Signed in with an API key"}>
        {ready ? <>Pick a GPT model in the model menu and the round runs on this plan through Codex. Edie never uses an API key.</> : <>
          {!x.installed && <>Install the Codex command: <Cmd>npm install -g @openai/codex</Cmd> </>}
          {!x.signedIn && <>Then sign in with your ChatGPT account: <Cmd>codex login</Cmd> </>}
          {x.signedIn && x.plan !== "chatgpt" && <>Edie needs a ChatGPT plan login, not an API key: <Cmd>codex logout</Cmd> then <Cmd>codex login</Cmd> </>}
          Then reopen Settings.
        </>}
      </Provider>
    </div>
  );
}

function Privacy({ data, refresh }: { data: Data; refresh: () => void }) {
  const u = data.usageData;
  return (
    <>
      <Row title="Send anonymous usage data"
        hint={<>A hashed random install id, the model and length of a round, which features you use. Never your prompts, footage, names or paths. <Out href={`${REPO}/blob/main/TELEMETRY.md`}>What is sent</Out></>}>
        <Switch on={u.on} disabled={Boolean(u.locked)} onChange={(on) => window.api.setUsageData(on).then(refresh)} />
      </Row>
      {u.locked && <p className="pt-3 text-[12.5px] text-casuro-dark/55">{u.locked}</p>}
      <Row title="Edie's browser">
        <button type="button" onClick={() => window.api.browserTakeOver()} className="h-8 cursor-pointer rounded-lg border border-casuro-dark/12 px-3 text-[12.5px] font-medium text-casuro-dark hover:bg-casuro-muted">Open</button>
      </Row>
      <Row title="Your boards stay on this Mac" hint="A board is a folder. Edie uploads nothing; the agent reads the files in place." />
    </>
  );
}

function About({ data }: { data: Data }) {
  return (
    <>
      <Row title="Edie" hint={`Version ${data.version} · Beta`}><img src="./logo.svg" alt="" className="size-8 rounded-lg" /></Row>
      <Row title="New boards" hint={<span className="font-mono text-[11.5px]">{data.boardsDir}</span>}>
        <button type="button" onClick={() => window.api.revealBoards()} className="h-8 cursor-pointer rounded-lg border border-casuro-dark/12 px-3 text-[12.5px] font-medium text-casuro-dark hover:bg-casuro-muted">Show in Finder</button>
      </Row>
      <Row title="Open source" hint="MIT licensed. Fork it, change it."><span className="text-[12.5px]"><Out href={REPO}>GitHub</Out></span></Row>
      <Row title="Something wrong?" hint="Tell us what happened and the steps to see it."><span className="text-[12.5px]"><Out href={`${REPO}/issues/new`}>Report a problem</Out></span></Row>
    </>
  );
}

export function SettingsDialog({ theme, setTheme, onClose }: { theme: Theme; setTheme: (t: Theme) => void; onClose: () => void }) {
  const [section, setSection] = useState<Section>(() => (localStorage.getItem("settings-section") as Section | null) ?? "appearance");
  const [data, setData] = useState<Data | null>(null);
  const refresh = () => { window.api.settings().then(setData); };
  useEffect(refresh, []);
  useEffect(() => localStorage.setItem("settings-section", section), [section]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  const label = SECTIONS.find((s) => s.id === section)!.label;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-casuro-dark/20 p-8" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Settings" className="flex h-[min(700px,100%)] w-[min(1000px,100%)] overflow-hidden rounded-2xl border border-casuro-dark/10 bg-background">
        <nav className="w-[210px] shrink-0 border-r border-casuro-dark/8 bg-[var(--shell)] p-3">
          <p className="px-2.5 pt-1.5 pb-3 text-[15px] font-semibold text-casuro-dark">Settings</p>
          {SECTIONS.map(({ id, label, Icon }) => (
            <button key={id} type="button" onClick={() => setSection(id)}
              className={cn("mb-0.5 flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px]", section === id ? "bg-casuro-muted font-medium text-casuro-dark" : "text-casuro-dark/65 hover:bg-casuro-muted/60 hover:text-casuro-dark")}>
              <Icon size={15} />{label}
              {id === "subscriptions" && data?.claude.ok && <CheckIcon size={12} className="ml-auto text-casuro-dark/35" />}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[52px] shrink-0 items-center px-7">
            <h2 className="text-[15px] font-semibold text-casuro-dark">{label}</h2>
            <button type="button" onClick={onClose} title="Close" className="ml-auto flex size-7 cursor-pointer items-center justify-center rounded-md text-casuro-dark/55 hover:bg-casuro-muted hover:text-casuro-dark"><XIcon size={15} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-7 pb-7">
            {section === "appearance" && <Appearance theme={theme} setTheme={setTheme} />}
            {section === "usage" && <UsagePanel />}
            {data && section === "subscriptions" && <Subscriptions data={data} refresh={refresh} />}
            {data && section === "privacy" && <Privacy data={data} refresh={refresh} />}
            {data && section === "about" && <About data={data} />}
          </div>
        </div>
      </div>
    </div>
  );
}
