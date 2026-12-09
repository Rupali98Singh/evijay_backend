const localDevelopmentOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

export const parseAllowedOrigins = (value = "") =>
  new Set(
    String(value)
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  );

export const isOriginAllowed = (origin, allowedOrigins, isProduction) => {
  if (!origin) return true;
  const normalizedOrigin = origin.replace(/\/+$/, "");
  if (allowedOrigins.has(normalizedOrigin)) return true;
  return !isProduction && localDevelopmentOrigins.has(normalizedOrigin);
};
