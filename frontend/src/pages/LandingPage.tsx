import { useEffect, useRef, useState } from "react";

import { copyToClipboard } from "../components/common";
import { useAuth } from "../hooks/useAuth";
import { navigateTo } from "../routes";

// Deploy-run log, as second offsets from the start of a run. The hero log
// loops forever; each replay advances the clock so it reads as a new run
// instead of the same lines repeating.
const LOG_LINES: Array<[number, string, string]> = [
  [2, "info", "fetching 4e0c4d3 from origin/main"],
  [3, "ok", "✓ 214 files changed · 8.2 KiB"],
  [4, "info", "pnpm install --frozen-lockfile"],
  [16, "ok", "✓ 812 packages · 12.4s"],
  [17, "info", "pnpm build"],
  [22, "info", "compiling next · optimizing…"],
  [54, "ok", "✓ build succeeded · 38.1s"],
  [55, "info", "writing systemd unit web.service"],
  [56, "info", "reloading daemon · restarting web"],
  [57, "ok", "✓ service up · pid 24118"],
  [58, "info", "health check GET /_health"],
  [59, "ok", "✓ 200 OK · 41ms"],
  [60, "ok", "✓ deploy e0c4d3 · promoted to live"],
  [62, "info", "draining previous release · gracefully"],
  [64, "warn", "note: postgres pool restarted (2 conns)"],
  [66, "ok", "✓ web is live · 54.2s total"],
];

const LOG_RUN_START = 17 * 3600 + 4 * 60; // first run's clock: 17:04:00
const LOG_CYCLE_SECONDS = 120; // head-start each replayed run gets

function formatLogTime(totalSeconds: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(totalSeconds / 3600) % 24;
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

type HeroLogLine = [time: string, level: string, message: string];

const LOG_SEED_COUNT = 8; // lines shown before the interval starts appending

function useHeroLog() {
  const stamp = (run: number, offset: number) =>
    formatLogTime(LOG_RUN_START + run * LOG_CYCLE_SECONDS + offset);

  const [lines, setLines] = useState<HeroLogLine[]>(() =>
    LOG_LINES.slice(0, LOG_SEED_COUNT).map(([offset, lvl, msg]) => [stamp(0, offset), lvl, msg]),
  );
  // Resume after the seed, or the first appended line would repeat line 0.
  const indexRef = useRef(LOG_SEED_COUNT);
  const reduced = useRef(
    typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    if (reduced.current) return;
    const id = setInterval(() => {
      const i = indexRef.current % LOG_LINES.length;
      const run = Math.floor(indexRef.current / LOG_LINES.length);
      indexRef.current += 1;
      setLines((prev) => {
        const [offset, lvl, msg] = LOG_LINES[i];
        const entry: HeroLogLine = [stamp(run, offset), lvl, msg];
        const next = [...prev, entry];
        return next.length > 14 ? next.slice(next.length - 14) : next;
      });
    }, 1400);
    return () => clearInterval(id);
  }, []);

  return lines;
}

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true" />;
}

function GitHubIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.14c-3.2.7-3.87-1.36-3.87-1.36-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.02 11.02 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.62 1.59.23 2.77.11 3.06.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.66.41.36.78 1.06.78 2.14v3.18c0 .31.21.66.8.55C20.21 21.39 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5z" />
    </svg>
  );
}

function DownloadIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v14" />
      <path d="m6 11 6 6 6-6" />
      <path d="M5 21h14" />
    </svg>
  );
}

function CheckIcon({ size = 12, strokeWidth = 3 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function PlusIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function AppsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="6" rx="1.5" />
      <rect x="3" y="14" width="18" height="6" rx="1.5" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
      <line x1="7" y1="17" x2="7.01" y2="17" />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

function BarsIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h16" />
      <path d="M4 12h10" />
      <path d="M4 18h16" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 12A10 10 0 1 1 12 2" />
      <polyline points="22 4 12 14 9 11" />
    </svg>
  );
}

function RollbackIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4h16v16H4z" />
      <path d="M4 10h16" />
      <path d="M10 4v16" />
    </svg>
  );
}

const FEATURES: Array<{ icon: () => React.ReactNode; title: string; body: string }> = [
  { icon: AppsIcon, title: "Any VPS — SSH or agent", body: "Bring your own servers from any provider. Deploy over SSH with nothing to install, or run the outbound-only Go agent." },
  { icon: BoltIcon, title: "One-click deploys", body: "Trigger from the dashboard, on git push, or via the API. Cancel mid-deploy without leaving broken state." },
  { icon: BarsIcon, title: "Live log streaming", body: "Tail deploy output in real time over SSE — from the dashboard or during CLI deploys." },
  { icon: RefreshIcon, title: "Service status & restart", body: "See what's running and what's not. Restart a service and pull its recent journal logs from the panel." },
  { icon: RollbackIcon, title: "One-click rollback", body: "Every success is a checkpoint. Ship broke? Roll back to the last known-good release in one click." },
  { icon: GridIcon, title: "Multi-app, multi-server", body: "Manage apps across your servers, with per-app environments, encrypted variables, and DNS-verified domains." },
];

const FAQ_ITEMS: Array<[string, string]> = [
  [
    "Is this a PaaS? Do I have to migrate my apps?",
    "No. DeployDock is a control panel, not a runtime. If your app runs today on a bare VPS under systemd or Docker, it will keep running exactly the same way — DeployDock just gives you a UI on top.",
  ],
  [
    "What kinds of apps does it support?",
    "Anything that runs as a long-lived process on Linux — Node, Python, Go, Rust, PHP, Ruby, static sites, background workers, Docker containers. If you can deploy it with shell commands or a Dockerfile, it works.",
  ],
  [
    "Does it need root on my server?",
    "No. Run a regular non-root deploy user and whitelist only the sudo commands it needs, such as systemctl restart. Every command DeployDock runs is captured in the deployment log and the audit trail.",
  ],
  [
    "How does rollback work?",
    "Rollback re-runs your deploy at the last successful commit as a new deployment. Docker apps start the retained previous image (or rebuild if needed) and switch traffic only after the replacement passes its health check; systemd apps check out the previous commit and restart the unit. Database migrations are never rolled back automatically.",
  ],
  [
    "Is it really free?",
    "Yes. DeployDock is MIT-licensed and self-hosted. There's no cloud version, no per-seat pricing, and no telemetry. You pay for your VPS; that's it.",
  ],
];

function FaqList() {
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true });

  function toggle(i: number) {
    setOpen((prev) => ({ ...prev, [i]: !prev[i] }));
  }

  return (
    <div className="faq-list">
      {FAQ_ITEMS.map(([q, a], i) => (
        <div className="faq-item" data-open={open[i] ? "true" : "false"} key={q}>
          <button
            className="faq-q"
            onClick={() => toggle(i)}
            aria-expanded={open[i] ? "true" : "false"}
            aria-controls={`faq-answer-${i}`}
          >
            {q}
            <PlusIcon />
          </button>
          <div className="faq-a" id={`faq-answer-${i}`} role="region">
            {a}
          </div>
        </div>
      ))}
    </div>
  );
}

type AppRow = {
  icon: string;
  name: string;
  meta: string;
  status: "ok" | "dep" | "warn";
  statusLabel: string;
  active?: boolean;
};

const APPS: AppRow[] = [
  { icon: "AP", name: "api-gateway", meta: "node · main@a71f", status: "ok", statusLabel: "running" },
  { icon: "WB", name: "web", meta: "next · main@e0c4", status: "dep", statusLabel: "deploying", active: true },
  { icon: "WK", name: "worker", meta: "python · main@22b1", status: "ok", statusLabel: "running" },
  { icon: "DB", name: "postgres", meta: "service · —", status: "warn", statusLabel: "restarted" },
];

const FACTS: Array<[string, string]> = [
  ["license", "MIT"],
  ["runs on", "any Linux VPS"],
  ["deploy runtime", "Docker or systemd"],
  ["control plane", "FastAPI + PostgreSQL"],
  ["telemetry", "none"],
];

const GITHUB_URL = "https://github.com/mikky00B/DeployDock";
const INSTALL_COMMAND = `curl -fsSL https://raw.githubusercontent.com/mikky00B/DeployDock/master/install.sh | bash`;

export function LandingPage() {
  const { user } = useAuth();
  const logLines = useHeroLog();
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  async function copyInstall() {
    const succeeded = await copyToClipboard(INSTALL_COMMAND);
    setCopied(succeeded);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="landing">
      <nav className="nav">
        <div className={`wrap nav-inner${menuOpen ? " menu-open" : ""}`}>
          <div className="brand">
            <BrandMark />
            <span className="brand-name">DeployDock</span>
          </div>
          <button
            className="nav-toggle"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="landing-nav-links"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
          <div className="nav-links" id="landing-nav-links">
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#how" onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#cli" onClick={() => setMenuOpen(false)}>CLI</a>
            <a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a>
            <a href="/docs" onClick={() => setMenuOpen(false)}>Docs</a>
          </div>
          <div className="nav-cta">
            <a className="btn btn-ghost btn-sm" href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="GitHub">
              <GitHubIcon />
              <span>GitHub</span>
            </a>
            {user ? (
              <a
                className="btn btn-primary btn-sm"
                href="/dashboard"
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo("/dashboard");
                }}
              >
                Open panel
              </a>
            ) : (
              <a
                className="btn btn-primary btn-sm"
                href="/docs"
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo("/docs");
                }}
              >
                Install
              </a>
            )}
          </div>
        </div>
      </nav>

      <section className="hero">
        <div className="hero-glow" />
        <div className="wrap hero-grid">
          <div>
            <span className="eyebrow">
              <span className="dot" /> self-hosted · open source
            </span>
            <h1 className="headline">
              Deploy to your <em>own servers</em>. Without the yak-shaving.
            </h1>
            <p className="subhead">
              DeployDock is a self-hosted control panel for the VPS you already run. Connect a server, register an
              app, and get one-click deploys, streaming logs, and one-click rollback — without migrating to a new
              runtime.
            </p>
            <div className="hero-ctas">
              <a className="btn btn-primary" href="/docs" onClick={(event) => { event.preventDefault(); navigateTo("/docs"); }}>
                <DownloadIcon />
                Install DeployDock
              </a>
              <a className="btn btn-ghost" href={GITHUB_URL} target="_blank" rel="noreferrer">
                <GitHubIcon />
                Star on GitHub
              </a>
            </div>
            <div
              className="install-line"
              onClick={copyInstall}
              role="button"
              tabIndex={0}
              aria-label={`Copy install command: ${INSTALL_COMMAND}`}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  void copyInstall();
                }
              }}
            >
              <span className="prompt">$</span>
              <span>{INSTALL_COMMAND}</span>
              <span className="copy">{copied ? "COPIED ✓" : "COPY"}</span>
            </div>
          </div>

          <div className="product" aria-hidden="true">
            <div className="product-chrome">
              <div className="tls">
                <span />
                <span />
                <span />
              </div>
              <div className="url">dock.local · /apps</div>
            </div>
            <div className="product-body">
              <div className="apps">
                <div className="apps-head">
                  <span className="apps-title">Applications · 4</span>
                  <span className="apps-title mono" style={{ textTransform: "none" }}>
                    nyc-1.vps
                  </span>
                </div>
                {APPS.map((app) => (
                  <div className={`app${app.active ? " active" : ""}`} key={app.name}>
                    <div className="app-icon">{app.icon}</div>
                    <div className="app-name">
                      <b>{app.name}</b>
                      <span>{app.meta}</span>
                    </div>
                    <div className={`status ${app.status}`}>
                      <span className="sdot" />
                      {app.statusLabel}
                    </div>
                  </div>
                ))}
              </div>
              <div className="logs">
                <div className="logs-head">
                  <span className="logs-title">Deploy log · web</span>
                  <span className="logs-tag">
                    <span className="live" /> LIVE
                  </span>
                </div>
                <div className="log-stream">
                  {logLines.map(([t, lvl, msg], i) => (
                    <div className="log-line" key={`${t}-${i}`}>
                      <span className="t">{t}</span>
                      <span className={`lvl ${lvl}`}>{lvl.padEnd(4).toUpperCase()}</span>
                      <span>{msg}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap logos">
        <div>Runs on any VPS from</div>
        <div className="logos-row">
          <div className="logo-item">Hetzner</div>
          <div className="logo-item">DigitalOcean</div>
          <div className="logo-item">Vultr</div>
          <div className="logo-item">Linode</div>
          <div className="logo-item">OVH</div>
          <div className="logo-item">Scaleway</div>
        </div>
      </section>

      <section className="section" id="how">
        <div className="wrap">
          <div className="section-head">
            <div className="section-tag">// how it works</div>
            <h2 className="section-title">Three steps. No new runtime.</h2>
            <p className="section-sub">
              DeployDock wraps your existing setup — systemd, Docker, Caddy, nginx, whatever you&apos;re already running. It
              automates; it doesn&apos;t replace.
            </p>
          </div>
          <div className="steps">
            <div className="step">
              <div className="step-num">STEP 01</div>
              <h3 className="step-title">Connect your server</h3>
              <p className="step-body">
                Add the server in the dashboard. Use SSH with nothing to install, or run the outbound-only agent binary
                on the VPS for Docker builds and health-gated switching.
              </p>
              <div className="step-visual">
                <span className="comment"># add the server in the dashboard, then on the VPS:</span>
                <br />
                <span className="kw">sudo</span> ./deploydock-agent register \
                <br />
                {"  "}<span className="kw">--server</span> <span style={{ color: "var(--fg)" }}>https://dock.example.com</span>{" "}
                <span className="kw">--token</span> dck_rt_…
                <br />
                <span className="kw">sudo</span> ./deploydock-agent run
              </div>
            </div>
            <div className="step">
              <div className="step-num">STEP 02</div>
              <h3 className="step-title">Register your app</h3>
              <p className="step-body">
                Point it at a Git repo, set your deploy command (or container port for the agent), and pick a target
                server. DeployDock runs it under systemd or Docker — whatever the app already uses.
              </p>
              <div className="step-visual">
                repo: <span style={{ color: "var(--fg)" }}>github.com/you/web</span>
                <br />
                branch: <span style={{ color: "var(--fg)" }}>main</span>
                <br />
                deploy: <span className="kw">git pull &amp;&amp; pnpm build</span>
                <br />
                port: <span style={{ color: "var(--fg)" }}>3000</span>
              </div>
            </div>
            <div className="step">
              <div className="step-num">STEP 03</div>
              <h3 className="step-title">Deploy, stream, rollback</h3>
              <p className="step-body">
                Trigger deploys from the dashboard or on push. Watch logs stream live. If something breaks, one-click
                rollback to the last good release.
              </p>
              <div className="step-visual">
                <span className="comment"># release timeline</span>
                <br />
                <span className="kw">✓</span> e0c4d3 <span className="comment">— 2m ago (current)</span>
                <br />
                <span className="kw">✓</span> a71f22 <span className="comment">— 3h ago</span>
                <br />
                <span style={{ color: "var(--err)" }}>✗</span> 9b3fa1{" "}
                <span className="comment">— failed, rolled back</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="features">
        <div className="wrap">
          <div className="section-head">
            <div className="section-tag">// capabilities</div>
            <h2 className="section-title">Everything you&apos;d script yourself, in one panel.</h2>
            <p className="section-sub">
              Built for the shape of infrastructure you already have. No rewriting your app for someone else&apos;s
              runtime.
            </p>
          </div>
          <div className="features">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div className="feature" key={f.title}>
                  <div className="feature-icon">
                    <Icon />
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="section" id="cli">
        <div className="wrap cli-wrap">
          <div>
            <div className="section-tag">// prefers-the-terminal</div>
            <h2 className="section-title" style={{ marginTop: 12 }}>
              The panel is optional.
            </h2>
            <p className="section-sub" style={{ marginBottom: 32 }}>
              Deploys, status, logs, rollbacks, and MCP integration — scriptable from CI or your laptop.
            </p>
            <div className="cli-points">
              <div className="cli-point">
                <div className="cli-point-check">
                  <CheckIcon />
                </div>
                <div>
                  <h4>Scriptable deploys</h4>
                  <p>Trigger projects, deploys, logs, and rollbacks from CI, cron, or a Makefile.</p>
                </div>
              </div>
              <div className="cli-point">
                <div className="cli-point-check">
                  <CheckIcon />
                </div>
                <div>
                  <h4>Piped log streams</h4>
                  <p>
                    <code className="mono" style={{ color: "var(--fg)" }}>
                      deploydock logs web
                    </code>{" "}
                    in one pane, deploys running in another. Same API the dashboard uses.
                  </p>
                </div>
              </div>
              <div className="cli-point">
                <div className="cli-point-check">
                  <CheckIcon />
                </div>
                <div>
                  <h4>Config as code</h4>
                  <p>
                    Commit{" "}
                    <code className="mono" style={{ color: "var(--fg)" }}>
                      deploydock.yaml
                    </code>{" "}
                    to your repo. <code className="mono" style={{ color: "var(--fg)" }}>deploydock deploy</code> picks
                    the project up from the file — reproducible across clones.
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="terminal">
            <div className="terminal-chrome">
              <div className="tls">
                <span />
                <span />
                <span />
              </div>
              <div className="url">~/projects/web · zsh</div>
            </div>
            <div className="terminal-body">
              <div>
                <span className="tprompt">$</span> deploydock deploy web
              </div>
              <div>
                <span className="tcomment"># target: nyc-1.vps · branch: main</span>
              </div>
              <div>→ fetching 4e0c4d3…</div>
              <div>
                → pnpm install <span className="tcomment"># 12.4s</span>
              </div>
              <div>
                → pnpm build <span className="tcomment"># 38.1s</span>
              </div>
              <div>→ handing off to systemd</div>
              <div>
                → health check <span className="tok">✓ 200 OK</span>
              </div>
              <div>
                <span className="tok">✓</span> deployed in 54.2s ·{" "}
                <a style={{ color: "var(--accent)", textDecoration: "underline" }}>e0c4d3</a>
              </div>
              <div>&nbsp;</div>
              <div>
                <span className="tprompt">$</span> deploydock logs web
              </div>
              <div>
                <span className="tcomment">[system]</span> Stage started: build
              </div>
              <div>
                <span className="tcomment">[stdout]</span> Built image deploydock-web:e0c4d3
              </div>
              <div>
                <span className="tcomment">[system]</span> <span className="tok">Health check passed (200)</span>
              </div>
              <div>
                <span className="tcomment">[system]</span> <span className="tok">Deployment succeeded</span>
                <span className="cursor" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="selfhost">
        <div className="wrap">
          <div className="callout">
            <div>
              <div className="section-tag" style={{ color: "var(--accent)" }}>
                // self-hosted, MIT
              </div>
              <h2>Free. Open source. Yours.</h2>
              <p>
                Runs on the same hardware you&apos;re already paying for. No seat pricing, no build-minute pricing, no
                vendor account holding your infrastructure hostage. Run one control panel for all your servers — every
                deploy, restart, and rollback recorded in an audit trail — instead of juggling ad-hoc SSH scripts.
              </p>
              <div style={{ marginTop: 28, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <a className="btn btn-primary" href="/docs" onClick={(event) => { event.preventDefault(); navigateTo("/docs"); }}>
                  <DownloadIcon />
                  Install DeployDock
                </a>
                <a className="btn btn-ghost" href="/docs">
                  Read the docs →
                </a>
              </div>
            </div>
            <div className="callout-facts">
              {FACTS.map(([k, v]) => (
                <div className="callout-fact" key={k}>
                  <span className="k">{k}</span>
                  <span className="v">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="faq">
        <div className="wrap" style={{ maxWidth: 820, margin: "0 auto" }}>
          <div className="section-head">
            <div className="section-tag">// questions</div>
            <h2 className="section-title">Frequently asked.</h2>
          </div>
          <FaqList />
        </div>
      </section>

      <section className="final-cta">
        <div className="wrap">
          <h2>Own your deploys.</h2>
          <p>Install DeployDock on any VPS with one command. Bring your servers; keep your workflow.</p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <a className="btn btn-primary" href="/docs" onClick={(event) => { event.preventDefault(); navigateTo("/docs"); }}>
              Install DeployDock
            </a>
            <a className="btn btn-ghost" href={GITHUB_URL} target="_blank" rel="noreferrer">
              View on GitHub
            </a>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div className="footer-brand">
            <div className="brand">
              <BrandMark />
              <span className="brand-name">DeployDock</span>
            </div>
            <p>Self-hosted deployment control for developers who already run their own servers.</p>
          </div>
          <div className="footer-cols">
            <div className="footer-col">
              <h5>Product</h5>
              <a href="#features">Features</a>
              <a href="#how">How it works</a>
              <a href="#cli">CLI</a>
              <a href="#faq">FAQ</a>
            </div>
            <div className="footer-col">
              <h5>Developers</h5>
              <a href="/docs" onClick={(event) => { event.preventDefault(); navigateTo("/docs"); }}>Documentation</a>
              <a href="/docs" onClick={(event) => { event.preventDefault(); navigateTo("/docs"); }}>Install guide</a>
              <a href="/docs#cli">CLI reference</a>
              <a href={`${GITHUB_URL}/releases`} target="_blank" rel="noreferrer">Changelog</a>
            </div>
            <div className="footer-col">
              <h5>Community</h5>
              <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
              <a href={`${GITHUB_URL}/issues`} target="_blank" rel="noreferrer">Issues</a>
              <a href={`${GITHUB_URL}/discussions`} target="_blank" rel="noreferrer">Discussions</a>
              <a href={`${GITHUB_URL}/security`} target="_blank" rel="noreferrer">Security</a>
            </div>
          </div>
        </div>
        <div className="wrap footer-bottom">
          <div>© 2026 DeployDock · MIT License</div>
          <div>open source · self-hosted</div>
        </div>
      </footer>
    </div>
  );
}
