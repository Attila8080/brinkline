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
- The browser keeps your nickname and your match history on that device only (localStorage).
- The page loads its font from Google Fonts (as v0.2 did), so Google sees page visits.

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
- Worst case: someone uses up the free plan's daily allowance, and online play stops until midnight UTC.
  The free plan has no card attached, so there is never a bill.

## Known limits (fine for friends, not for strangers)
- Lockstep games give every browser the full game state, so a modified browser could reveal the whole map.
- A player with a modified game can make their own screen disagree with everyone else's; the game shows
  an "Out of sync" warning when that happens.
