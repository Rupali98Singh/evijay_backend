const adminResourceAccess = {
  operations_admin: {
    "/partners": ["GET", "POST", "PUT"],
    "/vehicles": ["GET", "POST", "PUT"],
    "/campaigns": ["GET"],
    "/assignments": ["GET", "POST", "PUT"],
    "/support": ["GET", "POST", "PUT"],
    "/ad-requests": ["GET", "PUT"],
    "/qr": ["GET"],
  },
  finance_admin: {
    "/clients": [{ method: "GET", path: "/" }],
    "/partners": [
      { method: "GET", path: "/" },
      { method: "GET", path: "/:id/history" },
    ],
    "/vehicles": [{ method: "GET", path: "/" }],
    "/campaigns": ["GET"],
    "/earnings": ["GET", "POST", "PUT", "DELETE"],
    "/payments": ["GET", "POST", "PUT", "DELETE"],
    "/profit": ["GET"],
    "/billing": ["GET", "POST"],
    "/qr": ["GET"],
  },
  support_staff: {
    "/support": [
      { method: "GET", path: "/" },
      { method: "PUT", path: "/:id" },
      { method: "POST", pathSuffix: "/activity" },
    ],
  },
};

const isAllowedAdminResource = (req) => {
  const resources = adminResourceAccess[req.user.role];
  if (!resources) return false;

  const baseUrl = req.baseUrl || "";
  const resource = Object.keys(resources).find((path) =>
    baseUrl.endsWith(path)
  );
  if (!resource) return false;

  const grants = resources[resource];
  if (typeof grants[0] === "object") {
    return grants.some(
      (grant) =>
        grant.method === req.method &&
        (grant.path === (req.route?.path || req.path) ||
          (grant.pathSuffix && req.path.endsWith(grant.pathSuffix)))
    );
  }
  return grants.includes(req.method);
};

const roleMiddleware = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Please login first",
      });
    }

    const rootAdmin =
      allowedRoles.includes("admin") &&
      ["admin", "super_admin"].includes(req.user.role);
    const permitted =
      allowedRoles.includes(req.user.role) ||
      rootAdmin ||
      (allowedRoles.includes("admin") && isAllowedAdminResource(req));

    if (!permitted) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized",
      });
    }

    next();
  };
};

export default roleMiddleware;
