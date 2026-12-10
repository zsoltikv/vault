export function retryDelay(
  value: string | null,
  now: number,
  maximum = 2147483647,
) {
  const delay =
    value && /^\d+$/.test(value)
      ? Number(value)
      : (Date.parse(value ?? "") - now) / 1000;
  return Number.isNaN(delay)
    ? 60
    : Math.min(maximum, Math.max(1, Math.ceil(delay)));
}
