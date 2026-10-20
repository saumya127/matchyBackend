import mongoose from "mongoose";

export const MONGOOSE_CONNECTION_STATES = Object.freeze({
  disconnected: 0,
  connected: 1,
  connecting: 2,
  disconnecting: 3,
});

export function isDatabaseConnected() {
  return mongoose.connection.readyState === MONGOOSE_CONNECTION_STATES.connected;
}

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) {
    throw new Error("MONGODB_URI is required.");
  }

  if (isDatabaseConnected()) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === MONGOOSE_CONNECTION_STATES.connecting) {
    await mongoose.connection.asPromise();
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === MONGOOSE_CONNECTION_STATES.disconnecting) {
    await new Promise((resolve) => mongoose.connection.once("disconnected", resolve));
  }

  await mongoose.connect(uri);
  return mongoose.connection;
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== MONGOOSE_CONNECTION_STATES.disconnected) {
    await mongoose.disconnect();
  }
}
