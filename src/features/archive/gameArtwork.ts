const thumbnailTiers = [
  ["cover_small", 90, 128],
  ["cover_small_2x", 180, 256],
] as const;

const posterTiers = [
  ["cover_big", 264, 374],
  ["cover_big_2x", 528, 748],
  ["1080p", 1920, 1080],
] as const;

const backdropTiers = [
  ["720p", 1280, 720],
  ["1080p", 1920, 1080],
] as const;

const tiers = {
  thumbnail: thumbnailTiers,
  poster: posterTiers,
  backdrop: backdropTiers,
};

export type GameArtworkProfile = keyof typeof tiers;

export function gameArtworkTier(
  profile: GameArtworkProfile,
  width: number,
  height: number,
  devicePixelRatio: number,
) {
  const ratio = Math.min(3, Math.max(1, devicePixelRatio));
  const options = tiers[profile];
  const tier = options.findIndex(
    ([, maxWidth, maxHeight]) =>
      width * ratio <= maxWidth && height * ratio <= maxHeight,
  );
  return tier === -1 ? options.length - 1 : tier;
}

export function gameArtworkSize(profile: GameArtworkProfile, tier: number) {
  return tiers[profile][tier]![0];
}
