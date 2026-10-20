import { User } from "../models/user.model.js";

export function findUserByEmail(email) {
  return User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
}

export function findUserByGoogleId(googleId) {
  return User.findOne({ googleId }).select("+passwordHash");
}

export function findUserById(id) {
  return User.findById(id).select("+passwordHash");
}

export function createUser(data) {
  const { provider, ...userData } = data;
  return User.create({
    ...userData,
    email: data.email.toLowerCase(),
    providers: [provider],
  });
}

export function addProvider(user, provider, options = {}) {
  if (!user.providers.includes(provider)) user.providers.push(provider);
  if (provider === "google" && options.googleId) user.googleId = options.googleId;
  return user.save();
}
