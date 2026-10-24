import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/server.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";

let mongoServer;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
});

after(async () => {
  await disconnectDatabase();
  await mongoServer.stop();
});

async function withServer(run) {
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test("page views are counted without signing in", async () => {
  await withServer(async (baseUrl) => {
    const first = await fetch(`${baseUrl}/api/stats/page-views`, { method: "POST" });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { count: 1 });

    const second = await fetch(`${baseUrl}/api/stats/page-views`, { method: "POST" });
    assert.deepEqual(await second.json(), { count: 2 });
  });
});
