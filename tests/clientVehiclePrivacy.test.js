import test from "node:test";
import assert from "node:assert/strict";
import { serializeClientVehicle } from "../controllers/clientController.js";

test("client vehicle serialization hides GPS freshness outside its assignment window", () => {
  const now = new Date();
  const vehicle = {
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    lastLocationUpdate: now,
  };
  const assignment = {
    startDate: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
    endDate: new Date(now.getTime() - 24 * 60 * 60 * 1000),
    status: "Completed",
    statusHistory: [
      {
        status: "Active",
        changedAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    ],
  };

  const result = serializeClientVehicle(vehicle, "", assignment);

  assert.equal(result.gpsStatus, "Unavailable");
  assert.equal(result.lastLocationUpdate, null);
});

test("client vehicle serialization shows freshness for a permitted assignment location", () => {
  const now = new Date();
  const lastLocationUpdate = new Date(now.getTime() - 30 * 1000);
  const vehicle = {
    _id: "vehicle-1",
    vehicleNumber: "AB1234",
    lastLocationUpdate,
  };
  const assignment = {
    startDate: new Date(now.getTime() - 60 * 1000),
    endDate: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    status: "Active",
    statusHistory: [
      {
        status: "Active",
        changedAt: new Date(now.getTime() - 60 * 1000),
      },
    ],
  };

  const result = serializeClientVehicle(vehicle, "", assignment);

  assert.equal(result.gpsStatus, "Online");
  assert.equal(
    result.lastLocationUpdate.getTime(),
    lastLocationUpdate.getTime()
  );
});
