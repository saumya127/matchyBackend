# WhatsApp channels

This document explains how Matchy reads job posts from the WhatsApp channels you follow.

## The idea

1. A small listener runs either on its own (`npm run whatsapp`) or inside the backend (`WHATSAPP_ENABLED=true`).
2. The listener links to your WhatsApp the same way WhatsApp Web does, as a "linked device".
3. When one of your chosen channels posts something, the listener:
   - skips posts that do not look like jobs (no job words, or no link or email to apply),
   - follows short links such as `bit.ly` to the real job page,
   - reads the post with your saved LLM key, or with simple rules if there is no key,
   - saves the jobs with the source name `whatsapp`.
4. The jobs go through the same cleaning and duplicate rules as every other source (see [JOBS-README.md](JOBS-README.md)). A job that is already saved from the jobs feed gets `whatsapp` added to its sources instead of a second copy.

## Set it up

1. **Choose the channels.** Put their links in `backend/.env`, separated by commas:

   ```env
   WHATSAPP_CHANNELS=https://whatsapp.com/channel/0029Va...,https://whatsapp.com/channel/0029Vb...
   ```

   To get a link, open the channel in WhatsApp, tap its name, and use **Share** or **Copy link**.
   You can also leave it empty the first time. The listener then prints the ID of every channel that posts, and you can copy those IDs (`...@newsletter`) into `WHATSAPP_CHANNELS`.

2. **Choose how posts are read (recommended).** Save an LLM key on the **Configure your API keys** page, then set your Matchy email:

   ```env
   WHATSAPP_LLM_EMAIL=you@example.com
   ```

   Without a key, the listener still works, but it uses simple rules that only understand posts such as `Role: SDE-1` and `Apply: https://...`.

3. **Start the listener:**

   ```bash
   cd backend
   npm run whatsapp
   ```

4. **Link your phone.** On your phone, open WhatsApp → **Settings** → **Linked devices** → **Link a device**, and scan the QR code shown in the terminal.
   If scanning is awkward, set `WHATSAPP_PAIRING_NUMBER` to your number with the country code (for example `919876543210`). The terminal then shows an 8-character code to enter under **Link with phone number instead**.

5. **Keep it running.** New jobs appear on the dashboard as posts arrive. Reload the page to see them.

The login is saved in MongoDB, in the `whatsappauth` collection, so you only link once, even when the server restarts. Anyone who can read that collection can read your WhatsApp, so keep the database password private.

Because the login lives in the database, you can link once from your computer and the deployed backend uses the same login. See [Run it on Render](#run-it-on-render).

## Run it on Render

Render's free plan runs one process and wipes its disk on every restart. So the listener runs inside the backend, and the login is kept in MongoDB.

1. Link your phone once from your computer, against the **same** database as Render:
   - In `backend/.env`, set `MONGODB_URI` to the Render database, and `LLM_CREDENTIAL_ENCRYPTION_KEY` to the same value as on Render.
   - Run `npm run whatsapp` and scan the QR code.
   - When it says `connected`, stop it with Ctrl+C.
2. On Render, set `WHATSAPP_ENABLED=true`, along with `WHATSAPP_CHANNELS` and the other settings below. Then redeploy.
3. The Render logs should show `WhatsApp: connected as ...`.

Run only one listener per login. If you start `npm run whatsapp` while Render is running, WhatsApp disconnects one of them.

## Settings

| Variable | What it does |
| --- | --- |
| `WHATSAPP_CHANNELS` | Channel links, invite codes, or channel IDs, separated by commas. Use `all` to read every channel you follow. |
| `WHATSAPP_LLM_EMAIL` | The Matchy account whose saved LLM key reads the posts. If only one account has a key, it is used automatically. |
| `WHATSAPP_LLM_PROVIDER` | `openai`, `anthropic`, `google`, or `xai`, if that account has more than one key. |
| `WHATSAPP_LLM_MODEL` | A model to use instead of the one saved with the key, for example a cheap "flash" model. |
| `WHATSAPP_PAIRING_NUMBER` | Link with an 8-character code instead of the QR code. |
| `WHATSAPP_ENABLED` | `true` runs the listener inside the backend (`npm start`). Leave it unset when you use `npm run whatsapp`. |

## What is saved

- **`jobs` collection.** Each job keeps the original post as its `description`, and the dashboard shows it under **Original post**. Its source ID is `<channel id>:<message id>:<number>`.
- **`whatsappposts` collection.** Every post from your chosen channels, with its text and what happened to it:
  - `saved` means jobs were found.
  - `ignored` means it was not a job post. The `reason` field says why.
  - `failed` means something went wrong. The `error` field says what.

  A post that was handled successfully is never sent to the LLM twice.

## When the LLM fails

- **Temporary errors** (the provider is busy or rate limits you, or the network drops) are retried after 5 seconds and again after 20 seconds.
- **Failed posts from the last 3 days** are tried again:
  - every time the listener starts, so a post that failed before you fixed a setting is picked up after a restart;
  - every 15 minutes, up to 5 attempts in total.
- **Nothing from your personal chats or groups.** The listener drops every message that is not a channel post.

## Limits

- Only posts that arrive while the listener is running are collected. Older posts are not fetched.
- Posts older than 3 days are skipped, so a reconnect cannot flood the list.
- Edited posts are not read again.
- Images without a caption are skipped.

## Safety

- WhatsApp does not allow unofficial clients, and using one can get a number banned.
  - Only reading channels, at this low volume, is lower risk than sending messages, but it is not risk-free.
  - Channels are public, so the safest setup is to follow them from a spare number and link that number instead of your main one.
- The listener never sends messages, never marks anything as read, and stays "offline". This keeps notifications working on your phone.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `WhatsApp logged this device out` | The saved login is removed on its own. Run `npm run whatsapp` (or restart the backend) and link again. |
| `Another listener connected with the same WhatsApp login` | Run only one listener at a time. |
| `you don't follow "..."` | Follow the channel in WhatsApp. Posts only arrive from channels you follow. |
| `skipped a post from "..."` | That channel is not in `WHATSAPP_CHANNELS`. Add the ID the message shows. |
| `reading posts with simple rules, because ...` | Save an LLM key in Matchy and set `WHATSAPP_LLM_EMAIL`. |
| `could not read a post: ... model ... is no longer available` | The provider retired that model. Set `WHATSAPP_LLM_MODEL` to a current one and restart. The failed post is retried on start. |
| `could not read a post: ... high demand` | The provider is overloaded. The listener retries on its own. If it keeps happening, try another model. |
