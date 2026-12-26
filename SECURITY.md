# Security and privacy notes (online play)

Reviewed 2026-12-09 for v0.3.

## What is public
- This repository and the game page are public. They contain no passwords, keys, emails or real names.
  Commits use GitHub's private no-reply address. The GitHub username appears in the game's web address.
- The relay's address (a `workers.dev` name you choose) is baked into the game page. Pick a neutral name.
- The Cloudflare deploy key lives only in GitHub's encrypted repository secrets, never in code or logs.

## What players share
- Players connect only to the relay, never to each other, so nobody sees anyone else's IP address.
  Cloudflare, like any web host, sees the address of whoever connects.
- The relay receives a nickname, the room code and game orders. It keeps them in memory while the room
  is open and stores or logs nothing. Rooms close when empty, after 10 idle minutes, or after 4 hours.
- Each account keeps totals only: wins and losses by side, units, masts, buildings, powers and time, plus the last five
  results. There is no longer match history on the server. Also kept: gamer tag, insignia, friends, packs, campaign
  missions won, passkeys and signed-in devices. No email, real name, card or address is stored.
  An account that is never used is erased after 30 days. Players can download their data or close the account on
  the account page; a closed account is erased after 30 days, and leaves the backups within another 30.
- Online season scores: one short row per player (rating, season points, records, how many matches were disputed) and one per
  clan member. No match is kept beyond the last five. Old seasons keep the top 100 players and 20 clans. Other players see
  gamer tag, clan, points, skill and records in the high score tables, never an account id or friend code. Clan members see
  each other's friend code. Clan names pass a word filter and can be reported; the points of an erased member stay with the
  clan under a random id.
- The browser keeps a copy of the account, and a match history of its own, on that device only (localStorage).
- The page loads nothing from other companies: its font (Chakra Petch, SIL Open Font License 1.1) is served with the game.
- Match statistics (`src/stats.ts`, `server/stats.ts`): totals for balancing the game, in a database of their own
  (`StatsDO`) that is only ever told numbers to add, never who played. New players are counted only after saying yes on
  the welcome page, apart from accepting the player agreement; people who played before are told by a notice and can switch
  it off there or in Settings. The relay leaves out anyone who switched it off. Numbers sent by a browser (matches against
  the computer, missions, first steps) are checked for shape and limited to 80 a day per account.
- A new player's browser contacts the relay, and so gets an account, only after they accept the player agreement
  (`src/consent.ts`). The texts are in `legal/`; the build prints what is still missing in `legal/legal.json`.

## Abuse protection
- Room codes: 5 letters from 20 (3.2 million codes). Each address may open at most 20 connections a
  minute, so guessing a live code is impractical. Rooms lock when the match starts, and the host can
  remove anyone from the lobby.
- Only the game's own web page may connect (checked by the browser's Origin header; scripts can fake it,
  but every other limit still applies).
- Per connection: messages up to 16 KB, at most 60 a second (a match sends 20), at most 4 people a room.
  Breaking a limit disconnects that player.
- Orders from other players are checked for shape before they run, and the game checks that every order
  is for the sender's own units and buildings. The relay stamps who sent each message, so nobody can
  give orders for someone else.
- Quick messages are ready-made lines only (`src/say.ts`); nobody can type. The relay passes on known lines
  only, rebuilds each one so nothing else can ride along, sends team lines to the team only, and drops more
  than 4 at once or one every 3 seconds. Players can mute each other for the match. Nothing is stored.
- Worst case: someone uses up the free plan's daily allowance, and online play stops until midnight UTC.
  The free plan has no card attached, so there is never a bill.

## Anti-cheat (added December 2026)
- The relay starts every match itself: it checks the host's settings (seats, teams, AI levels, input delay),
  drops anything unknown, cleans names and picks the random seed, so nobody can choose a seed or map roll.
- Players who are not seated when the match starts are removed. After the start, only game frames and quick messages pass
  (at most 50 orders each); before it, only the host may change the lobby and guests may only ask for a colour.
- Out-of-sync vote: every second each player reports a checksum of the game. When a clear majority agrees,
  anyone who disagrees is removed and an AI takes over their side on every screen at the same tick.
  With no majority (1v1, or 2 against 2) the match goes on and everyone sees the out-of-sync warning.
- A player who stops sending while the others play is removed after 20 seconds (an AI takes over).
- Each address may open at most 6 new rooms a minute. Out-of-date game pages are asked to reload.
- The game only sends and runs orders the other screens will accept, so honest players never fall out of sync
  because of an order the others rejected.

## Admin console (added December 2026)
- It is a separate Cloudflare worker at its own address. The game and the public relay hold no admin orders: the
  relay's hub takes them only over a private link between the two workers.
- Lock 1 is Cloudflare Access (one email address), checked again inside the worker by signature, team, application
  and email. Lock 2 is an admin passkey that must use Face ID, a fingerprint or a PIN; game passkeys do not work.
- Every change needs a new passkey check made for that exact order: once, within two minutes. Sessions end after
  15 quiet minutes or two hours. Only the console's own page can call it.
- Every change and refused try goes in a log that has no edit or delete. Keys and recovery codes are never shown in it.
- Recovery codes: 8 letters, stored as a hash, one use, 30 minutes, one per account at a time.
- Deleted accounts are hidden at once and erased after 30 days, then drop out of the backups within another 30.
  Erased ids are remembered (only the random id), so restoring a backup never brings a player back.
- Backups are gzip copies in the console's own database: all of the last 7 days, then one a week up to 30 days.
- Suspending closes an account, not a person: someone could still join a room as a guest.

## Ways into an account (added December 2026)
- The account page lists everything that can open the account: the first browser, devices and passkeys, each with a Remove button.
- Once an account has a passkey that is a week old, these need a fresh check with a passkey (Face ID, fingerprint or PIN),
  good for five minutes on that connection: saving another passkey, removing a way in, signing everything else out,
  approving a QR code and closing the account.
- A device or passkey less than a week old can't remove an older one, sign everything else out or close the account.
- Every new way in is shown on the player's other devices until they answer it. The last eight changes are kept
  (the minute, what happened and the kind of device).
- What was signed out stays out: a short part of its hash is kept for a year, without saying whose it was. It goes into the backups with
  the list of erased accounts, so neither comes back, even when a copy is restored into a new, empty database.
- Restoring everyone leaves the devices and passkeys of accounts that still exist as they are now.
- Not covered: someone holding a device that is over a week old, on an account with no old passkey, has the same powers as the player.

## Known limits
- Lockstep games give every browser the full game state, so a modified browser could reveal the whole map.
  This is true of most RTS games; the fix later is reports, replays and accounts that can be banned.
- Accounts (December 2026): every player has a Brinkline account (name, friend code, friends) keyed by a secret
  kept in their browser; the server stores only a hash. Another device signs in with a one-use 6-letter code
  (5 minutes) from a signed-in device; "Sign out everything else" cancels every other device's key, every
  passkey except the one just used, and the old backup code. In rooms, signed-in players appear under their account name with their friend code; anyone
  else is marked "(guest)". Gamer tags are unique, ignoring capitals,
  spaces and look-alike letters; guests can type any name, so they are marked. The friend code never changes.
- Results against the computer and campaign wins are reported by the player's own browser, so they can be faked.
  They are kept apart from online results, which the relay takes from the majority of the players' games.
- Passkeys: a player can save their account as a passkey (Face ID, fingerprint, Windows Hello; synced by iCloud
  Keychain, Google Password Manager or similar). The server keeps only the public key; signing in checks a fresh
  one-use challenge, the website and the signature. The game also asks the browser to keep its data.
- The connection limits live in each Cloudflare server's memory, so a determined attacker with many addresses
  can still spend the daily allowance.
