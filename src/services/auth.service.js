import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { addProvider, createUser, findUserByEmail } from "../repositories/user.repository.js";

const scrypt = promisify(scryptCallback);

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function validateCredentials({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail.includes("@")) throw new Error("A valid email is required.");
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("A password with at least 8 characters is required.");
  }
  return normalizedEmail;
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [salt, storedKey] = storedHash.split(":");
  const key = await scrypt(password, salt, 64);
  return timingSafeEqual(Buffer.from(storedKey, "hex"), key);
}

async function authenticate({ email, password, provider, name }) {
  const normalizedEmail = validateCredentials({ email, password });
  const existingUser = await findUserByEmail(normalizedEmail);

  if (!existingUser && provider === "google") {
    if (!password) {
      const error = new Error("Choose a password to finish creating your account.");
      error.statusCode = 422;
      throw error;
    }
    return {
      user: await createUser({ email: normalizedEmail, passwordHash: await hashPassword(password), name: name?.trim() || normalizedEmail.split("@")[0], provider }),
      created: true,
    };
  }
  if (!existingUser) throw new Error("No account exists for this email. Please register first.");
  if (provider !== "google" && (!existingUser.passwordHash || !(await verifyPassword(password, existingUser.passwordHash)))) {
    throw new Error("Invalid email or password.");
  }
  return { user: await addProvider(existingUser, provider), created: false };
}

export async function registerWithEmailAndPassword({ email, password, name }) {
  const normalizedEmail = validateCredentials({ email, password });
  if (await findUserByEmail(normalizedEmail)) {
    const error = new Error("An account with this email already exists.");
    error.statusCode = 409;
    throw error;
  }

  return createUser({
    email: normalizedEmail,
    passwordHash: await hashPassword(password),
    name: name?.trim() || normalizedEmail.split("@")[0],
    provider: "email",
  });
}

export function loginWithEmailAndPassword(input) {
  return authenticate({ ...input, provider: "email" });
}

export function loginWithGoogle(input) {
  return authenticate({ ...input, provider: "google" });
}

export async function setPassword(user, password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("A password with at least 8 characters is required.");
  }
  user.passwordHash = await hashPassword(password);
  if (!user.providers.includes("email")) user.providers.push("email");
  return user.save();
}
