import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { addProvider, createUser, findUserByEmail, findUserByGoogleId } from "../repositories/user.repository.js";

export function configurePassport() {
  const required = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_CALLBACK_URL"];
  if (required.some((key) => !process.env[key])) return false;

  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL,
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const email = profile.emails?.[0]?.value?.trim().toLowerCase();
          if (!email) return done(new Error("Google did not provide an email address."));

          let user = await findUserByGoogleId(profile.id);
          let created = false;
          if (!user) user = await findUserByEmail(email);
          if (!user) {
            user = await createUser({
              email,
              name: profile.displayName || email.split("@")[0],
              provider: "google",
              googleId: profile.id,
            });
            created = true;
          } else {
            user = await addProvider(user, "google", { googleId: profile.id });
          }
          return done(null, user, { created });
        } catch (error) {
          return done(error);
        }
      },
    ),
  );

  return true;
}
