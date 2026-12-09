import test from "node:test";
import assert from "node:assert/strict";
import Vehicle from "../models/Vehicle.js";
import Partner from "../models/Partner.js";
import Assignment from "../models/Assignment.js";
import GPSLocation from "../models/GPSLocation.js";
import {
  getVehicleLocationHistory,
  updateVehicleLocation,
} from "../controllers/vehicleController.js";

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

test("partner GPS uploads are rejected outside an active assignment", async (context) => {
  let vehicleSaved = false;
  context.mock.method(Vehicle, "findById", async () => ({
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    status: "Active",
    save: async () => { vehicleSaved = true; },
  }));
  context.mock.method(Partner, "findOne", async () => ({
    vehicle: "AB1234",
    status: "Active",
    gpsConsentAt: new Date(),
    gpsConsentVersion: "gps-location-v1",
  }));
  context.mock.method(Assignment, "findOne", async () => null);
  context.mock.method(GPSLocation, "create", async () => {
    throw new Error("GPS history should not be written");
  });

  const response = createResponse();
  await updateVehicleLocation(
    {
      params: { id: "vehicle-1" },
      body: { latitude: 28.6, longitude: 77.2 },
      user: { _id: "partner-user-1", role: "partner" },
    },
    response
  );

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.success, false);
  assert.equal(vehicleSaved, false);
});

test("GPS upload rejects invalid optional accuracy or speed values", async () => {
  const response = createResponse();

  await updateVehicleLocation(
    {
      params: { id: "vehicle-1" },
      body: { latitude: 28.6, longitude: 77.2, accuracy: -1 },
      user: { _id: "partner-user-1", role: "partner" },
    },
    response
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
});

test("GPS history rejects malformed date input with a client error", async (context) => {
  context.mock.method(Vehicle, "findById", async () => ({
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    lastLocationUpdate: null,
  }));

  const response = createResponse();
  await getVehicleLocationHistory(
    {
      params: { id: "vehicle-1" },
      query: { from: "not-a-date" },
      user: { _id: "admin-1", role: "super_admin" },
    },
    response
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
});

test("partner GPS history omits locations outside campaign assignment windows", async (context) => {
  context.mock.method(Vehicle, "findById", async () => ({
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    lastLocationUpdate: new Date(),
  }));
  context.mock.method(Partner, "findOne", async () => ({
    vehicle: "AB1234",
    status: "Active",
  }));
  context.mock.method(Assignment, "find", () => ({
    select: async () => [],
  }));
  context.mock.method(GPSLocation, "find", () => {
    throw new Error("GPS history should be filtered by assignment windows");
  });

  const response = createResponse();
  await getVehicleLocationHistory(
    {
      params: { id: "vehicle-1" },
      query: {
        from: "2026-12-01",
        to: "2026-12-02",
      },
      user: { _id: "partner-user-1", role: "partner" },
    },
    response
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.locations.length, 0);
});

test("GPS history returns the newest capped points in chronological order", async (context) => {
  const firstTime = new Date("2026-12-01T00:00:00.000Z");
  const points = Array.from({ length: 5001 }, (_, index) => ({
    recordedAt: new Date(firstTime.getTime() + index * 1000),
  })).reverse();
  context.mock.method(Vehicle, "findById", async () => ({
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    lastLocationUpdate: points[0].recordedAt,
  }));
  context.mock.method(GPSLocation, "find", () => ({
    sort(sortOrder) {
      assert.deepEqual(sortOrder, { recordedAt: -1 });
      return this;
    },
    limit(limit) {
      assert.equal(limit, 5001);
      return Promise.resolve(points);
    },
  }));

  const response = createResponse();
  await getVehicleLocationHistory(
    {
      params: { id: "vehicle-1" },
      query: {},
      user: { _id: "admin-1", role: "super_admin" },
    },
    response
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.hasMore, true);
  assert.equal(response.body.locations.length, 5000);
  assert.equal(
    response.body.locations[0].recordedAt.toISOString(),
    new Date(firstTime.getTime() + 1000).toISOString()
  );
  assert.equal(
    response.body.locations.at(-1).recordedAt.toISOString(),
    new Date(firstTime.getTime() + 5000 * 1000).toISOString()
  );
});
