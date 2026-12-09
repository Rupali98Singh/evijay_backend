const readPositiveInteger = (name, defaultValue) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive whole number`);
  }
  return value;
};

export const GPS_RETENTION_DAYS = readPositiveInteger(
  "GPS_RETENTION_DAYS",
  180
);
export const GPS_STALE_AFTER_MINUTES = readPositiveInteger(
  "GPS_STALE_AFTER_MINUTES",
  10
);

export const getGpsStatus = (lastUpdate, now = Date.now()) => {
  if (!lastUpdate) return "Unavailable";
  const timestamp = new Date(lastUpdate).getTime();
  if (!Number.isFinite(timestamp)) return "Unavailable";
  const age = Math.max(0, now - timestamp);
  if (age <= 60 * 1000) return "Online";
  if (age <= GPS_STALE_AFTER_MINUTES * 60 * 1000) return "Stale";
  return "Unavailable";
};
