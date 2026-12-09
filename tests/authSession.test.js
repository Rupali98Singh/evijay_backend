import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { refreshSession } from "../controllers/authController.js";

process.env.JWT_SECRET = "auth-session-test-secret";
process.env.JWT_REFRESH_SECRET = "auth-session-refresh-test-secret";

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("refresh tokens cannot be used to call protected APIs", async (context) => {
  context.mock.method(User, "findById", () => {
    throw new Error("User lookup should not run for refresh tokens");
  });
  const token = jwt.sign(
    { id: "user-1", tokenVersion: 0, tokenType: "refresh" },
    process.env.JWT_SECRET
  );
  const response = createResponse();
  let nextCalled = false;

  await authMiddleware(
    { headers: { authorization: `Bearer ${token}` } },
    response,
    () => { nextCalled = true; }
  );

  assert.equal(response.statusCode, 401);
  assert.equal(nextCalled, false);
});

test("refresh endpoint rejects a signed access token", async () => {
  const token = jwt.sign(
    { id: "user-1", tokenVersion: 0, tokenType: "access" },
    process.env.JWT_REFRESH_SECRET
  );
  const response = createResponse();

  await refreshSession({ body: { refreshToken: token } }, response);

  assert.equal(response.statusCode, 401);
  assert.equal(response.body.success, false);
});

test("refresh endpoint issues a fresh access token for a valid session", async (context) => {
  context.mock.method(User, "findById", async () => ({
    _id: "user-1",
    role: "admin",
    tokenVersion: 3,
    status: "active",
  }));
  const sessionStartedAt = Math.floor(Date.now() / 1000) - 60;
  const refreshToken = jwt.sign(
    {
      id: "user-1",
      role: "admin",
      tokenVersion: 3,
      sessionStartedAt,
      tokenType: "refresh",
    },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: "7d" }
  );
  const response = createResponse();

  await refreshSession({ body: { refreshToken } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(jwt.verify(response.body.token, process.env.JWT_SECRET).tokenType, "access");
  assert.equal(jwt.verify(response.body.refreshToken, process.env.JWT_REFRESH_SECRET).tokenType, "refresh");
  assert.equal(jwt.verify(response.body.token, process.env.JWT_SECRET).tokenVersion, 3);
});

test("revoked session token versions are denied", async (context) => {
  context.mock.method(User, "findById", () => ({
    select: async () => ({ status: "active", tokenVersion: 2 }),
  }));
  const token = jwt.sign(
    { id: "user-1", tokenVersion: 1, tokenType: "access" },
    process.env.JWT_SECRET
  );
  const response = createResponse();
  let nextCalled = false;

  await authMiddleware(
    { headers: { authorization: `Bearer ${token}` } },
    response,
    () => { nextCalled = true; }
  );

  assert.equal(response.statusCode, 401);
  assert.equal(nextCalled, false);
});
