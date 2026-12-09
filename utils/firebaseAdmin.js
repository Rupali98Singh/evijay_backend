import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

const getServiceAccount = () => {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return null;
  try {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.");
  }
};

export const isFirebaseConfigured = () =>
  Boolean(
    process.env.FIREBASE_PROJECT_ID &&
      (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS)
  );

export const getFirebaseMessaging = () => {
  if (!isFirebaseConfigured()) {
    throw new Error("Firebase Admin is not configured.");
  }

  const app =
    getApps()[0] ||
    initializeApp({
      credential: process.env.FIREBASE_SERVICE_ACCOUNT_JSON
        ? cert(getServiceAccount())
        : undefined,
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  return getMessaging(app);
};
