import type { ReactNode } from "react";
import {
  Aperture,
  Clapperboard,
  Gamepad2,
  MonitorPlay,
  LockKeyhole,
} from "lucide-react";

const shelves = [
  { title: "Movies", label: "Film collection", Icon: Clapperboard },
  { title: "TV Shows", label: "Series collection", Icon: MonitorPlay },
  { title: "Games", label: "Game collection", Icon: Gamepad2 },
];

export function LaunchScreen({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <header className="mast flex items-center justify-between">
        <div className="brand">
          <img src={import.meta.env.BASE_URL + "mark.svg"} alt="" />
          VAULT
        </div>
        <span className="private">
          <LockKeyhole size={13} /> Personal archive
        </span>
      </header>
      <main>
        <section className="hero" aria-labelledby="headline">
          <div className="intro">
            <p className="eyebrow">
              <span /> The launch edition
            </p>
            <h1 id="headline">
              Your media.
              <br />
              <em>Your universe.</em>
            </h1>
            <p className="lead">
              A private collection for the films, series, and games that stay
              with you.
            </p>
            {children}
          </div>
          <div className="print" aria-hidden="true">
            <div className="stars" />
            <div className="sun" />
            <div className="orbit o1" />
            <div className="orbit o2" />
            <div className="orbit o3" />
            <div className="printhead">
              V A U L T <span>✦</span>
            </div>
            <div className="caption">
              <small>CELESTIAL STUDY</small>
              <strong>Eclipse</strong>
              <span>ORIGINAL ARCHIVE ARTWORK</span>
            </div>
          </div>
        </section>
        <section className="library" aria-labelledby="shelves">
          <div className="section-title">
            <h2 id="shelves">Collection spaces</h2>
            <span />
          </div>
          <ul>
            {shelves.map(({ title, label, Icon }) => (
              <li key={title}>
                <Icon className="media-icon" size={25} strokeWidth={1.4} />
                <div>
                  <h3>{title}</h3>
                  <p>{label}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer>
        <span>VAULT</span>
        <p>Launch edition · Vol. 01</p>
        <Aperture size={15} />
      </footer>
    </div>
  );
}
