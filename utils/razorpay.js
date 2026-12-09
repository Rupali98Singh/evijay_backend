import crypto from "crypto";

export const isRazorpayConfigured = () =>
  Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

const getDemoSigningSecret = () =>
  process.env.RAZORPAY_KEY_SECRET ||
  process.env.JWT_SECRET ||
  "evijay-demo-razorpay-secret";

export const verifyRazorpaySignature = ({
  orderId,
  paymentId,
  signature,
  secret = process.env.RAZORPAY_KEY_SECRET,
}) => {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(String(signature), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
};

export const verifyRazorpayWebhookSignature = ({
  rawBody,
  signature,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET,
}) => {
  if (!rawBody || !signature || !webhookSecret) return false;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(String(signature), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
};

export const createRazorpayOrder = async ({
  amountInRupees,
  receipt,
  notes = {},
}) => {
  const amountPaise = Math.round(Number(amountInRupees) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error("Order amount must be at least ₹1");
  }

  if (isRazorpayConfigured()) {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
    ).toString("base64");
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt: String(receipt).slice(0, 40),
        notes,
      }),
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(
        payload?.error?.description || "Unable to create Razorpay order"
      );
    }
    return {
      mode: "live",
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: payload.id,
      amount: payload.amount,
      currency: payload.currency,
      receipt: payload.receipt,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Razorpay keys are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET."
    );
  }

  const orderId = `order_demo_${crypto.randomBytes(6).toString("hex")}`;
  return {
    mode: "demo",
    keyId: "rzp_test_demo_evijay",
    orderId,
    amount: amountPaise,
    currency: "INR",
    receipt: String(receipt).slice(0, 40),
  };
};

export const createDemoPaymentSignature = ({ orderId, paymentId }) =>
  crypto
    .createHmac("sha256", getDemoSigningSecret())
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

export const verifyPaymentAttempt = ({ orderId, paymentId, signature, mode }) => {
  if (mode === "demo" && !isRazorpayConfigured() && process.env.NODE_ENV !== "production") {
    return verifyRazorpaySignature({
      orderId,
      paymentId,
      signature,
      secret: getDemoSigningSecret(),
    });
  }
  return verifyRazorpaySignature({ orderId, paymentId, signature });
};
