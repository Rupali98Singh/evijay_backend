import AuditLog from "../models/AuditLog.js";

export const addAuditLog = async ({
  req,
  action,
  entityType,
  entityId,
  before = null,
  after = null,
  reason = "",
  session = null,
}) => {
  const entry = {
    user: req?.user?._id || null,
    action,
    entityType,
    entityId: entityId ? String(entityId) : "",
    before,
    after,
    reason,
    ipAddress: req?.ip || "",
  };
  if (session) {
    await AuditLog.create([entry], { session });
    return;
  }
  await AuditLog.create(entry);
};
