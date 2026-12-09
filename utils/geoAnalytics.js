const EARTH_RADIUS_KM = 6371;
const DEFAULT_IMPRESSIONS_PER_KM = 350;

const toRad = (deg) => (deg * Math.PI) / 180;
const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export const haversineKm = (lat1, lon1, lat2, lon2) => {
  const a1 = Number(lat1);
  const o1 = Number(lon1);
  const a2 = Number(lat2);
  const o2 = Number(lon2);
  if (
    !Number.isFinite(a1) ||
    !Number.isFinite(o1) ||
    !Number.isFinite(a2) ||
    !Number.isFinite(o2)
  ) {
    return 0;
  }
  const dLat = toRad(a2 - a1);
  const dLon = toRad(o2 - o1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * Computes realistic distance driven (km) and estimated impressions from GPS points.
 * Filters out single-hop GPS teleports (> 120 km/h) and stationary jitter (< 5 meters).
 */
export const calculateRouteMetrics = (
  points = [],
  { impressionsPerKm = DEFAULT_IMPRESSIONS_PER_KM } = {}
) => {
  if (!Array.isArray(points) || points.length === 0) {
    return { distanceKm: 0, activeMinutes: 0, estimatedImpressions: 0 };
  }

  const sorted = [...points].sort(
    (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
  );

  let distanceKm = 0;
  let activeMs = 0;

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const dtMs = Math.max(
      0,
      new Date(curr.recordedAt).getTime() - new Date(prev.recordedAt).getTime()
    );
    const segmentKm = haversineKm(
      prev.latitude,
      prev.longitude,
      curr.latitude,
      curr.longitude
    );

    // Ignore stationary jitter (< 5m) and unrealistic GPS spikes (> 120 km/h)
    const hours = dtMs / (1000 * 60 * 60);
    const speedKmh = hours > 0 ? segmentKm / hours : 0;
    if (segmentKm >= 0.005 && (hours === 0 || speedKmh <= 120)) {
      distanceKm += segmentKm;
    }
    if (dtMs <= 30 * 60 * 1000) {
      activeMs += dtMs;
    }
  }

  const roundedKm = round2(distanceKm);
  const estimatedImpressions = Math.round(roundedKm * Math.max(0, Number(impressionsPerKm) || 0));

  return {
    distanceKm: roundedKm,
    activeMinutes: Math.round(activeMs / 60000),
    estimatedImpressions,
  };
};

export const calculateCampaignReach = ({
  budget = 0,
  taxRate = 0,
  pointsByVehicle = [],
  impressionsPerKm = DEFAULT_IMPRESSIONS_PER_KM,
}) => {
  let distanceKm = 0;
  let estimatedImpressions = 0;
  pointsByVehicle.forEach((pts) => {
    const m = calculateRouteMetrics(pts, { impressionsPerKm });
    distanceKm += m.distanceKm;
    estimatedImpressions += m.estimatedImpressions;
  });

  distanceKm = round2(distanceKm);
  const totalSpend =
    Math.max(0, Number(budget) || 0) *
    (1 + Math.min(100, Math.max(0, Number(taxRate) || 0)) / 100);
  const cpm =
    estimatedImpressions > 0
      ? round2((totalSpend / estimatedImpressions) * 1000)
      : 0;

  return {
    distanceKm,
    estimatedImpressions,
    cpm,
  };
};
