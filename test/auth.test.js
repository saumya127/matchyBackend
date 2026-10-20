import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/server.js";
import {
  connectDatabase,
  disconnectDatabase,
  isDatabaseConnected,
} from "../src/config/database.js";
import { User } from "../src/models/user.model.js";

let mongoServer;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
  assert.equal(isDatabaseConnected(), true);
});

beforeEach(async () => {
  await User.deleteMany({});
});

after(async () => {
  await disconnectDatabase();
  await mongoServer.stop();
});

test("health route returns ok", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    database: "connected",
  });
  server.close();
});

test("connectDatabase reuses an active Mongoose connection", async () => {
  const firstConnection = await connectDatabase(mongoServer.getUri());
  const secondConnection = await connectDatabase(mongoServer.getUri());

  assert.equal(firstConnection, secondConnection);
  assert.equal(isDatabaseConnected(), true);
});

test("Google OAuth route is exposed through Passport", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const google = await fetch(`http://127.0.0.1:${port}/api/auth/google`, { redirect: "manual" });
  assert.ok([302, 503].includes(google.status));
  server.close();
});

test("extension Google OAuth route is exposed through Passport", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const google = await fetch(`http://127.0.0.1:${port}/api/auth/google/extension`, { redirect: "manual" });
  assert.ok([302, 503].includes(google.status));
  server.close();
});

test("email registration creates an account and rejects duplicates", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/auth/register`;
  const options = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "new-person@example.com",
      password: "correct horse",
      name: "New Person",
    }),
  };

  const firstResponse = await fetch(url, options);
  const duplicateResponse = await fetch(url, options);

  assert.equal(firstResponse.status, 201);
  assert.ok((await firstResponse.json()).accessToken);
  assert.ok(firstResponse.headers.getSetCookie().some((value) => value.startsWith("refresh_token=")));
  assert.equal(duplicateResponse.status, 409);
  assert.match((await duplicateResponse.json()).error, /already exists/);
  server.close();
});

test("refresh rotates the refresh token", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/auth`;
  const register = await fetch(`${baseUrl}/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "rotate@example.com", password: "correct horse" }),
  });
  const refreshCookie = register.headers.getSetCookie()[0].split(";")[0];
  const refreshed = await fetch(`${baseUrl}/refresh`, {
    method: "POST",
    headers: { cookie: refreshCookie },
  });

  assert.equal(refreshed.status, 200);
  assert.ok((await refreshed.json()).accessToken);
  assert.notEqual(refreshed.headers.getSetCookie()[0].split(";")[0], refreshCookie);
  server.close();
});

test("email login does not register an unknown email", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/auth/email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "unknown@example.com", password: "correct horse" }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /register first/);
  server.close();
});
