# Switching on online play (one-time setup, about 10 minutes)

Online matches need a small "relay" server that passes orders between players. It runs free on
Cloudflare. You make a Cloudflare account, create one key, and paste two values into GitHub.
After that, every update to the game also updates the server by itself.

Everything works from an iPhone or a Mac browser. You never paste these values anywhere else,
and they never appear in the public code.

## 1. Make a free Cloudflare account

1. Open https://dash.cloudflare.com/sign-up
2. Enter an email and a password, and confirm the email Cloudflare sends you.
3. If it asks what you want to do, skip or close it. You do not need a website or domain, and you
   do not need to enter a card. The free plan is enough.

## 2. Open Workers once (this sets your server's web address)

1. In the Cloudflare dashboard, open **Workers & Pages** in the left menu (on iPhone, tap the
   menu button at the top left first). It may sit under **Compute**.
2. If it asks you to pick a **workers.dev subdomain**, type a neutral name such as `brinkgames`
   (not your real name: it becomes part of the server's public address) and confirm.
3. On this page, find **Account ID** (right side, or further down on a phone) and press **Copy**.
   Paste it into a note for a moment. It is a long mix of letters and numbers.

## 3. Create the deploy key (API token)

1. Open https://dash.cloudflare.com/profile/api-tokens
2. Press **Create Token**.
3. Next to **Edit Cloudflare Workers**, press **Use template**.
4. Under **Account Resources**, leave it on **Include** and pick your account.
   Under **Zone Resources**, leave **All zones**.
5. Press **Continue to summary**, then **Create Token**.
6. Press **Copy** next to the token. Cloudflare shows it only once. Keep it in your note for the next step.

## 4. Give both values to GitHub (stored as secrets)

1. Open https://github.com/Attila8080/brinkline/settings/secrets/actions
2. Press **New repository secret**.
   - Name: `CLOUDFLARE_API_TOKEN`
   - Secret: paste the token from step 3
   - Press **Add secret**.
3. Press **New repository secret** again.
   - Name: `CLOUDFLARE_ACCOUNT_ID`
   - Secret: paste the Account ID from step 2
   - Press **Add secret**.
4. Delete the note with the two values. GitHub keeps them encrypted; nobody can read them back, not even you.

## 5. Publish

Open https://github.com/Attila8080/brinkline/actions/workflows/pages.yml , press **Run workflow**,
then the green **Run workflow** button. (Any update merged into the game does the same.)
After about two minutes both the game and the server are live.

## 6. Play

1. Open the game (tinyurl.com/brink4way) and choose **Play online**.
2. One person presses **Create room** and reads out the 5-letter code (or shares the link shown).
3. Everyone else presses **Join with code** and types or picks the letters. On Xbox, move with the
   D-pad or stick and press A on each letter.
4. The host can press a seat to add an AI (easy, normal or hard), close it, or remove a player,
   and can switch between free-for-all and 2v2. Then **Start match**.

## If something goes wrong

- The **Play online** screen says online play is not switched on: the secrets are missing or the
  last run failed. Check https://github.com/Attila8080/brinkline/actions (a red cross means it failed;
  open it and send a screenshot to Claude).
- "Could not reach the game server": check the internet connection, then try again.
- A red "Out of sync" bar during a match: the game states on two screens differ. Finish or leave,
  and tell Claude the time it showed.
- Free plan limits: about 20 full 4-player matches a day. If they run out, online play pauses
  until the next day (midnight UTC). Nothing is ever billed on the free plan.
