export const validateProductionConfig = (env) => {
  if (env.NODE_ENV !== "production") return;

  const requiredKeys = [
    "MONGO_URI",
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "CORS_ORIGINS",
  ];
  const missingKeys = requiredKeys.filter(
    (key) => !String(env[key] || "").trim()
  );

  if (missingKeys.length) {
    throw new Error(
      `Missing required production environment variables: ${missingKeys.join(", ")}`
    );
  }
  if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error("JWT_REFRESH_SECRET must be different from JWT_SECRET in production.");
  }
};
