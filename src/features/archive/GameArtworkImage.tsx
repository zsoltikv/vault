import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { gameImageUrl, isGameImageId } from "../../services/igdb";
import {
  gameArtworkSize,
  gameArtworkTier,
  type GameArtworkProfile,
} from "./gameArtwork";

type GameArtworkImageProps = {
  id: string;
  profile: GameArtworkProfile;
  alt: string;
  eager: boolean;
  onUnavailable: () => void;
};

export function GameArtworkImage(props: GameArtworkImageProps) {
  return (
    <ArtworkCandidates
      key={JSON.stringify([props.id, props.profile])}
      {...props}
    />
  );
}

function ArtworkCandidates({
  id,
  profile,
  alt,
  eager,
  onUnavailable,
}: GameArtworkImageProps) {
  const frame = useRef<HTMLSpanElement>(null);
  const [candidates, setCandidates] = useState<{
    highest: number;
    pending: number[];
    decoded: number | null;
  }>({ highest: -1, pending: [], decoded: null });

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    let timer: number | undefined;
    let density = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);

    function measure() {
      if (!element) return;
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const next = gameArtworkTier(
        profile,
        width,
        height,
        window.devicePixelRatio,
      );
      // Do not refetch a smaller variant, or retry a failed upgrade on resize.
      setCandidates((previous) =>
        next <= previous.highest
          ? previous
          : {
              ...previous,
              highest: next,
              pending: [...previous.pending, next],
            },
      );
    }

    function schedule() {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 150);
    }

    function densityChanged() {
      density.removeEventListener("change", densityChanged);
      density = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      density.addEventListener("change", densityChanged);
      schedule();
    }

    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    density.addEventListener("change", densityChanged);
    return () => {
      observer.disconnect();
      density.removeEventListener("change", densityChanged);
      window.clearTimeout(timer);
    };
  }, [profile]);

  const { highest, pending, decoded } = candidates;
  const unavailable =
    !isGameImageId(id) ||
    (highest >= 0 && decoded === null && pending.length === 0);

  useEffect(() => {
    if (unavailable) onUnavailable();
  }, [unavailable, onUnavailable]);

  function settle(tier: number, success: boolean) {
    setCandidates((previous) => {
      if (!previous.pending.includes(tier)) return previous;
      return {
        ...previous,
        decoded: success ? tier : previous.decoded,
        // Once a tier has decoded, no lower candidate can improve the result.
        pending: previous.pending.filter((candidate) =>
          success ? candidate > tier : candidate !== tier,
        ),
      };
    });
  }

  const tiers = decoded === null ? pending : [decoded, ...pending];
  return (
    <span ref={frame} className="game-artwork-image" data-profile={profile}>
      {tiers.map((tier) => {
        const url = gameImageUrl(id, gameArtworkSize(profile, tier));
        if (!url) return null;
        const isPending = tier !== decoded;
        const hidden = isPending && (decoded !== null || tier !== pending[0]);
        return (
          <img
            key={url}
            src={url}
            alt={hidden ? "" : alt}
            aria-hidden={hidden || undefined}
            data-artwork-pending={isPending || undefined}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            fetchPriority={eager && decoded === null ? "high" : undefined}
            onLoad={
              isPending
                ? (event) => {
                    const image = event.currentTarget;
                    void image.decode().then(
                      () => {
                        if (image.isConnected) settle(tier, true);
                      },
                      () => {
                        if (image.isConnected) settle(tier, false);
                      },
                    );
                  }
                : undefined
            }
            onError={isPending ? () => settle(tier, false) : undefined}
          />
        );
      })}
    </span>
  );
}
