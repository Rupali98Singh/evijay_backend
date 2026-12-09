import nodemailer from "nodemailer";

const providerError = (message, status = 503) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

export const deliverOtp = async ({ user, otp, purpose, channel }) => {
  if (process.env.OTP_DELIVERY_MODE === "console" && process.env.NODE_ENV !== "production") {
    console.info(`[OTP ${purpose}] ${channel} ${channel === "email" ? user.email : user.phone}: ${otp}`);
    return;
  }

  if (channel === "email") {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
    if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) {
      throw providerError("Email OTP is not configured. Set SMTP_* environment variables.");
    }

    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: process.env.SMTP_SECURE === "true",
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
    await transporter.sendMail({
      from: SMTP_FROM,
      to: user.email,
      subject: purpose === "password reset" ? "Password reset code" : "Your eVijay Ads login code",
      text: `Your eVijay Ads ${purpose} code is ${otp}. It expires in 10 minutes.`,
    });
    return;
  }

  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
    throw providerError("SMS OTP is not configured. Set TWILIO_* environment variables.");
  }

  const form = new URLSearchParams({
    To: user.phone,
    From: TWILIO_FROM_NUMBER,
    Body: `Your eVijay Ads ${purpose} code is ${otp}. It expires in 10 minutes.`,
  });
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    }
  );
  if (!response.ok) {
    throw providerError(`SMS provider rejected the OTP request (HTTP ${response.status}).`, 502);
  }
};
