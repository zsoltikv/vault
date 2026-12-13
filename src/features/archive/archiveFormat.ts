export function formatDuration(minutes: number | null): string {
  if (minutes === null) return "Unavailable";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} min`;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

export function formatAchievementPercent(
  percent: number | null,
  unlocked: number | null,
  total: number | null,
): string {
  if (percent === null) return "Unavailable";
  const complete =
    unlocked !== null && total !== null && total > 0 && unlocked === total;
  return `${complete ? 100 : Math.min(99, Math.round(percent))}%`;
}

const budapestClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Budapest",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatLastPlayed(value: string | null): string | null {
  if (
    value === null ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    return null;
  const time = Date.parse(value);
  const day = value.slice(0, 10);
  const calendar = new Date(day);
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(calendar.getTime()) ||
    calendar.toISOString().slice(0, 10) !== day
  )
    return null;
  const parts = Object.fromEntries(
    budapestClock.formatToParts(time).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} · ${parts.hour}:${parts.minute}`;
}
