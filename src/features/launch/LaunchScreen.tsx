import type { ReactNode } from "react";
import { CoreHost, MemoryCore } from "../memory-core/MemoryCore";

export function LaunchScreen({ children }: { children: ReactNode }) {
  return (
    <CoreHost>
      <div className="origin vault-layout">
        <header className="origin-masthead">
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
            {children}
          </div>
          <MemoryCore variant="origin" />
        </main>
        <footer className="origin-footer mono">VAULT / The Memory Core</footer>
      </div>
    </CoreHost>
  );
}
