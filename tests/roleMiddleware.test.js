import test from "node:test";
import assert from "node:assert/strict";
import roleMiddleware from "../middleware/roleMiddleware.js";

const checkAccess = (middleware, user, request = {}) => {
  let nextCalled = false;
  let statusCode = null;
  let responseBody = null;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  middleware(
    {
      user,
      method: "GET",
      baseUrl: "/api/resource",
      path: "/",
      route: { path: "/" },
      ...request,
    },
    response,
    () => {
      nextCalled = true;
    }
  );

  return { nextCalled, statusCode, responseBody };
};

test("finance admins can read client options but not client-user records", () => {
  const middleware = roleMiddleware("admin");
  const user = { _id: "finance-1", role: "finance_admin" };

  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/clients",
      method: "GET",
      path: "/",
    }).nextCalled,
    true
  );

  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/clients",
      method: "GET",
      path: "/client-1/users",
      route: { path: "/:id/users" },
    }).statusCode,
    403
  );
});

test("operations permissions are limited by resource and method", () => {
  const middleware = roleMiddleware("admin");
  const user = { _id: "ops-1", role: "operations_admin" };

  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/assignments",
      method: "PUT",
      path: "/assignment-1",
    }).nextCalled,
    true
  );
  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/assignments",
      method: "DELETE",
      path: "/assignment-1",
    }).statusCode,
    403
  );
});

test("support staff cannot access partner records and root admins retain access", () => {
  const middleware = roleMiddleware("admin");

  assert.equal(
    checkAccess(middleware, { _id: "support-1", role: "support_staff" }, {
      baseUrl: "/api/partners",
      method: "GET",
    }).statusCode,
    403
  );
  assert.equal(
    checkAccess(middleware, { _id: "root-1", role: "super_admin" }).nextCalled,
    true
  );
});

test("staff account management is restricted to root admins", () => {
  const middleware = roleMiddleware("admin");
  assert.equal(
    checkAccess(middleware, { _id: "ops-2", role: "operations_admin" }, {
      baseUrl: "/api/auth",
      method: "POST",
      path: "/admin/users",
    }).statusCode,
    403
  );
  assert.equal(
    checkAccess(middleware, { _id: "root-2", role: "super_admin" }, {
      baseUrl: "/api/auth",
      method: "POST",
      path: "/admin/users",
    }).nextCalled,
    true
  );
});

test("support staff can reply to tickets but cannot create or view unassigned tickets", () => {
  const middleware = roleMiddleware("admin", "partner", "client");
  const user = { _id: "support-2", role: "support_staff" };

  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/support",
      method: "POST",
      path: "/",
      route: { path: "/" },
    }).statusCode,
    403
  );
  assert.equal(
    checkAccess(middleware, user, {
      baseUrl: "/api/support",
      method: "POST",
      path: "/ticket-1/activity",
      route: { path: "/:id/activity" },
    }).nextCalled,
    true
  );
});
