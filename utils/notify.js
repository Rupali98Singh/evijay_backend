import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { getFirebaseMessaging, isFirebaseConfigured } from "./firebaseAdmin.js";

const sendPush = async ({ user, role, title, message, link }) => {
  if (!isFirebaseConfigured()) return;

  const filter = user
    ? { _id: user, status: "active" }
    : { status: "active", ...(role ? { role } : {}) };
  const recipients = await User.find({ ...filter, fcmTokens: { $exists: true, $ne: [] } })
    .select("+fcmTokens")
    .lean();
  const tokens = [...new Set(recipients.flatMap((recipient) => recipient.fcmTokens || []))];
  if (!tokens.length) return;

  const messaging = getFirebaseMessaging();
  for (let index = 0; index < tokens.length; index += 500) {
    const batch = tokens.slice(index, index + 500);
    const result = await messaging.sendEachForMulticast({
      tokens: batch,
      notification: { title, body: message },
      data: { link: String(link || "") },
    });
    const invalidTokens = result.responses
      .map((response, tokenIndex) =>
        response.error?.code === "messaging/registration-token-not-registered" ||
        response.error?.code === "messaging/invalid-registration-token"
          ? batch[tokenIndex]
          : null
      )
      .filter(Boolean);
    if (invalidTokens.length) {
      await User.updateMany(
        { fcmTokens: { $in: invalidTokens } },
        { $pull: { fcmTokens: { $in: invalidTokens } } }
      );
    }
    if (result.failureCount) {
      console.error(`Firebase push delivery failed for ${result.failureCount} device(s).`);
    }
  }
};

export const createNotification = async ({
  user = null,
  role = "",
  title,
  message,
  type = "info",
  link = "",
}) => {
  const notification = await Notification.create({
    user,
    role,
    title,
    message,
    type,
    link,
  });
  try {
    await sendPush({ user, role, title, message, link });
  } catch (error) {
    console.error("Firebase push delivery error:", error.message);
  }
  return notification;
};

export const createNotificationSafely = async (payload, context) => {
  try {
    return await createNotification(payload);
  } catch (error) {
    console.error(`${context} notification could not be saved:`, error.message);
    return null;
  }
};

export const notifyClientUsersSafely = async (
  { clientId, ...notification },
  context
) => {
  try {
    const users = await User.find({
      clientId,
      role: "client",
      status: "active",
    })
      .select("_id")
      .lean();
    await Promise.all(
      users.map((user) =>
        createNotificationSafely(
          { ...notification, user: user._id, role: "client" },
          context
        )
      )
    );
  } catch (error) {
    console.error(`${context} client notification failed:`, error.message);
  }
};
