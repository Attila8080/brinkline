# Setting up the admin console

The console is published together with the game, but stays shut ("Not set up yet") until these steps are done.
Never paste any of these values into a chat. Once published, its address is `https://brinkline-admin.<your subdomain>.workers.dev`.

## 1. Turn on the first lock (Cloudflare)
1. Open the Cloudflare dashboard, then **Workers & Pages**, then **brinkline-admin**.
2. Open **Settings**, then **Domains & Routes**. On the `workers.dev` line, turn on **Cloudflare Access**.
   If this is your first time, Cloudflare asks you to pick a team name and a plan.
3. The box that opens shows two values: the application's **AUD** tag and your team address
   (`https://<team>.cloudflareaccess.com`). Keep it open for the next step.
4. Open the Access application's policy and allow only your own email address.

## 2. Give the values to GitHub
In the repository: **Settings**, **Secrets and variables**, **Actions**, **New repository secret**. Add four:

| Name | Value |
|---|---|
| `ACCESS_AUD` | the AUD tag |
| `ACCESS_TEAM` | the team address |
| `ADMIN_EMAIL` | the email you allowed in step 1 |
| `ADMIN_SETUP_KEY` | a long phrase you make up, 12 characters or more |

Then open **Actions**, **Build and deploy to GitHub Pages**, **Run workflow**.

## 3. Make your passkeys
1. Open the console's address on your phone. Cloudflare emails you a code; type it in.
2. Type the setup key and press **Make my admin passkey**. The setup key works only once.
3. Open **Passkeys** and add a spare, on another device or in another password manager.

## If you lose every passkey
Change `ADMIN_SETUP_KEY` in GitHub to a new phrase and run the workflow again. The new key makes one more passkey.
Remove the lost ones under **Passkeys**.
