import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

export function Origin({ enter, art }: { enter: () => void; art: ReactNode }) {
  return (
    <div className="origin layout">
      <header className="masthead origin-masthead">
        <span className="brand-sub">The Living Archive</span>
        <span className="mono">The Origin</span>
      </header>
      <main className="origin-main">
        <div className="origin-copy">
          <h1>VAULT</h1>
          <p className="origin-tagline">Everything leaves a trace.</p>
          <p className="origin-intro">
            A personal archive of films, television, and games.
          </p>
          <button className="button primary origin-enter" onClick={enter}>
            Sign in with GitHub <ArrowRight size={19} />
          </button>
          <p className="mono demo-note">Demo access · no account connection</p>
        </div>
        {art}
      </main>
      <footer className="origin-footer mono">
        <span>VAULT / The Memory Core</span>
        <span>Interactive design prototype</span>
      </footer>
    </div>
  );
}
