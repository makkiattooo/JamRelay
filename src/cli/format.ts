/** One way to print times, sizes and durations for people. JSON output keeps raw values. */

/** UTC, so that the host, the container and the logs agree. */
export function formatTime(value: number | string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatBytes(bytes: number) {
  const units = ['B', 'kB', 'MB', 'GB'];
  let index = 0;
  let value = bytes;
  for (; value >= 1000 && index < units.length - 1; index++) value /= 1000;
  return `${index ? value.toFixed(1) : value} ${units[index]}`;
}

export function formatDuration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const [days, hours, minutes] = [
    Math.floor(whole / 86_400),
    Math.floor((whole % 86_400) / 3600),
    Math.floor((whole % 3600) / 60),
  ];
  if (days) return `${days} d ${hours} h`;
  if (hours) return `${hours} h ${minutes} min`;
  return minutes ? `${minutes} min` : `${whole} s`;
}

/** A value as it should read under its field name. */
export function formatField(key: string, value: unknown): unknown {
  const time = /(At|_at|_after|_until|_refresh)$|^(at|expires)$/.test(key);
  if (time && typeof value === 'number' && value > 1e11) return formatTime(value);
  if (time && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value))
    return formatTime(value);
  if (/bytes|^size$/i.test(key) && typeof value === 'number') return formatBytes(value);
  return value;
}
