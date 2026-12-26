// Entry point: menus, HUD, the fixed-step loop.

import { accept, counted, mustAsk, mustTell, setCounted, tell } from './consent'; // first: it looks at what is stored before anything else writes
import { isSimple, setMenuLevel, menuLevel, ADVANCED_LOCKED, veteran } from './menus'; // after consent: it asks consent who is new

import { WFX, WfxLevel, saveWfx, weatherLabel } from './weather';
import { dayNight, clockText, DN_SET } from './daynight';
import { DAYNIGHT } from './data';
import { Game, RItem, soloSetup, VIEW, setIso, lockIso, setTurn, TurnMode, POWERS_TITLE } from './game';
import { OnlineUi } from './online-ui';
import { OnlineMatch } from './match';
import { relayUrl } from './net';
import { Input } from './input';
import { SAYS } from './say';
import { render, renderMinimap } from './render';
import { TICK_HZ, RULES, TIERS, sec, TEAM_COLORS, SPEEDS, SpeedKey, SPEED_NAMES, POWERS, POWER_KEYS, powersFor, powerOf, PCOL, WIN_MODES, WIN_KEYS, WinKey, TeamsKey, TEAM_PRESETS, COLOR_NAMES, WEATHER, WEATHER_SETTINGS, WEATHER_KEYS, WeatherSetting, Side, SIDES, SIDE_KEYS, SUPERS, BLDS } from './data';
import { FOG, setDustMotion } from './vision';
import { AiLevel } from './ai';
import { MAPS, mapsFor, pickMap, MapSet, isRandom } from './map';
import { registerDropdown, mountDropdowns, refreshDropdowns, ddNav, ddKey, ddConfirm, ddBack, close as closeDropdown } from './dropdown';
import { playMusic } from './assets';
import { Guide } from './guide';
import { PowersUi, myLoadout, isUsual } from './powers-ui';
import { StoreUi } from './store-ui';
import { TagUi } from './tag-ui';
import { myTag, onMyTag, setMyTag, tagSvg, who } from './tags';
import { STORE, openSides, sideOpen, onUnlock, isCore } from './unlocks';
import { GORE, setBlood } from './vfx';
import { BFX, saveBfx } from './boomfx';
import { AudioSettings, saveAudio, unlock, updateMusic, matchEnd, musicDebug, soundStatus, forceMedia, TRACKS, trackOn, setTrackOn, previewTrack, previewing, Mood } from './music';
import { MissionDef, MissionRun, Diff, DIFFS as TDIFFS, DIFF_NAMES, missionSetup, loadProgress, saveWin, powerNames } from './mission-kit';
import { CAMPAIGNS, Campaign, campaignBy, campaignOf, doneIn, finished, owned, shut, nextMission, upNext, sidesFor } from './campaigns';
import { Watch, viewer } from './watch';
import { baseReport, withRelative, saveHistory, loadHistory, grade, DEVICE_NAMES, Device, HistoryRow, Report } from './report';
const UI_MINI: Record<string, number> = { normal: 1, large: 1.15, xl: 1.3 }; // minimap grows a little with the interface
let uiSize = (() => { try { const v = localStorage.getItem('brinkline.uisize'); return v && ['auto', 'normal', 'large', 'xl'].includes(v) ? v : 'auto'; } catch { return 'auto'; } })();
const isPhone = () => { try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600; } catch { return false; } };

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const cv = $<HTMLCanvasElement>('#cv');
const ctx = cv.getContext('2d')!;
const mini = $<HTMLCanvasElement>('#mini');
const mctx = mini.getContext('2d')!;

let game: Game | null = null;
let match: OnlineMatch | null = null;
let reportShown = ''; // '', 'elim' (shown while the match goes on) or 'over'
let stallFor = 0;
let lastLevel: AiLevel = 'normal';
let lastMission: MissionDef | null = null; // Training: the mission being played (Play again / Restart replay it)
const input = new Input(cv, () => game);
let dpr = 1;
let debug = false;

// ---------- layout ----------
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const tv = document.body.classList.contains('tv'), uk = UI_MINI[uiEff()] || 1;
  document.body.dataset.ui = uiEff();
  const mw = Math.round(uk * Math.min(tv ? 300 : 200, Math.max(130, w * (tv ? 0.16 : 0.18)))), mh = Math.round(mw * (game ? game.world.map.h / game.world.map.w : 1760 / 2880));
  document.body.style.setProperty('--mh', mh + 'px');
  mini.width = mw * dpr; mini.height = mh * dpr; mini.style.width = mw + 'px'; mini.style.height = mh + 'px';
  if (game) { game.view = { w, h }; game.clampCam(); }
  document.body.classList.toggle('portrait', h > w);
}
window.addEventListener('resize', resize);
resize();
// TV size (larger HUD and menus): a controller on a wide screen. In a match the HUD decides it; in the menus a controller press does.
setInterval(() => { if (game) return; const tv = input.padActive && window.innerWidth >= 1200; if (tv !== document.body.classList.contains('tv')) { document.body.classList.toggle('tv', tv); resize(); } }, 300);

// ---------- menus ----------
const overlays = ['#press', '#start', '#training', '#brief', '#pause', '#over', '#online', '#join', '#lobby', '#quick', '#msg', '#friend', '#invite', '#incoming', '#me', '#pairq', '#fourway', '#scores', '#clan', '#guide', '#powers', '#store', '#tag', '#welcome', '#notice', '#recask', '#doc'];
function show(id: string | null) {
  if (id === '#start') id = mustAsk() ? '#welcome' : mustTell() ? '#notice' : online?.friends?.recs.mustAsk() ? '#recask' : id; // the agreement, the notice about statistics and the question about recording come before the menu
  if (id !== '#start' && id !== '#pause') previewTrack(null); // music previews belong to the settings screens
  for (const o of overlays) $(o).classList.toggle('show', o === id);
  closeDropdown();
  closeSheet(false);
  menuIdx = 0;
  const bs = menuButtons(); const af = bs.findIndex(b => b.hasAttribute('data-autofocus')); if (af >= 0) menuIdx = af;
  if (id === '#pause' && game) setText($('#p-meta'), `${game.world.map.name} · ${$('#clock').textContent || '0:00'} · ${game.speed < 1 ? 'slow' : game.speed > 1 ? 'fast' : 'normal'} speed`);
  focusMenu();
}
function openOverlay() { return overlays.map(o => $(o)).find(o => o.classList.contains('show')) || null; }
let menuIdx = 0;
function menuButtons() { const ov = openOverlay(), o = ov?.querySelector<HTMLElement>('.sh.show') || ov; return o ? [...o.querySelectorAll<HTMLElement>('.mb')].filter(b => b.offsetParent && !(b as HTMLButtonElement).disabled) : []; }
function focusMenu() {
  const bs = menuButtons(); if (menuIdx >= bs.length) menuIdx = Math.max(0, bs.length - 1);
  document.querySelectorAll('.mb.focus').forEach(b => { if (!bs.includes(b as HTMLElement)) b.classList.remove('focus'); }); // e.g. the card behind an open panel
  bs.forEach((b, i) => b.classList.toggle('focus', i === menuIdx));
  if (bs[menuIdx] && (game?.mode === 'gamepad' || input.padActive)) bs[menuIdx].focus({ preventScroll: true });
  bs[menuIdx]?.scrollIntoView?.({ block: 'nearest' });
}
input.menuOpen = () => !!openOverlay();
// spatial menu navigation: D-pad / stick / arrows move to the nearest button in that direction (works for the letter grid)
input.menuNav = (dx, dy) => {
  if (guide.isOpen()) { guide.nav(dx, dy); return; }
  if (ddNav(menuButtons()[menuIdx], dx, dy)) return;
  if (dy && $('#store').classList.contains('show')) { // the packs are for reading: up and down scroll them, then move on to the button at that end
    const l = $('#store .panel'), was = l.scrollTop; l.scrollTop += dy * l.clientHeight * 0.6; if (Math.abs(l.scrollTop - was) > 4) return;
  }
  if (dy && $('#me').classList.contains('show')) { // the account page: scroll where there is no button that way, or the one we are on is out of sight
    const p = $('#me .panel'), box = p.getBoundingClientRect(), all = menuButtons(), at = all[menuIdx]?.getBoundingClientRect();
    const last = !!at && !all.some(b => (b.getBoundingClientRect().y - at.y) * dy > 4);
    if (at && (last || at.bottom < box.top || at.top > box.bottom)) { const was = p.scrollTop; p.scrollTop += dy * p.clientHeight * 0.6; if (last || Math.abs(p.scrollTop - was) > 4) return; }
  }
  if (dy && $('#doc').classList.contains('show')) { const p = $('#doc .panel'); p.scrollTop += dy * p.clientHeight * 0.6; return; }
  const bs = menuButtons(); const n = bs.length; if (!n) return;
  const cur = bs[menuIdx]; if (!cur) { menuIdx = 0; focusMenu(); return; }
  const r0 = cur.getBoundingClientRect(), cx = r0.x + r0.width / 2, cy = r0.y + r0.height / 2;
  // nearest button in that direction, preferring one that lies beyond this one's edge and roughly in line (so left from START goes to the cards, not the box below)
  let best = -1, bs2 = 1e18, cone = -1, bc = 1e18;
  bs.forEach((b, i) => {
    if (i === menuIdx) return;
    const r = b.getBoundingClientRect(), x = r.x + r.width / 2 - cx, y = r.y + r.height / 2 - cy;
    const along = x * dx + y * dy; if (along <= 4) return;
    const across = Math.abs(dx ? y : x);
    const score = along + across * 3;
    if (score < bs2) { bs2 = score; best = i; }
    // edge to edge: the gap in that direction, and how far it sits off to the side (0 when they line up)
    const gap = dx > 0 ? r.left - r0.right : dx < 0 ? r0.left - r.right : dy > 0 ? r.top - r0.bottom : r0.top - r.bottom;
    const side = dx ? Math.max(0, r.top - r0.bottom, r0.top - r.bottom) : Math.max(0, r.left - r0.right, r0.left - r.right);
    if (gap >= -4 && side <= gap + 40 && gap + side * 2 < bc) { bc = gap + side * 2; cone = i; }
  });
  if (cone >= 0) best = cone;
  if (best < 0) best = (menuIdx + (dx + dy > 0 ? 1 : -1) + n) % n; // wrap around at the edges
  menuIdx = best; focusMenu();
};
input.menuKey = e => {
  if (guide.isOpen()) return guide.key(e);
  if (online.menuKey(e)) return true;
  const cur = menuButtons()[menuIdx];
  if (ddKey(e, cur)) return true;
  if ((e.key === 'Enter' || e.key === ' ') && !(e.target instanceof HTMLInputElement) && cur) { e.preventDefault(); input.menuConfirm?.(); return true; }
  return false;
};
input.menuConfirm = () => { unlock(); if (guide.isOpen()) return; if (ddConfirm()) return; const b = menuButtons()[menuIdx]; if (!b) return; if (b instanceof HTMLInputElement) b.focus(); else b.click(); };
input.menuBack = () => {
  if (guide.isOpen()) { closeGuide(); return; }
  if (ddBack()) return;
  if (closeSheet(true)) return;
  if ($('#brief').classList.contains('show')) { if (briefFromList) openTraining(); else closeTraining(); return; }
  if ($('#training').classList.contains('show')) { closeTraining(); return; }
  if ($('#powers').classList.contains('show')) { closePowers(); return; }
  if ($('#store').classList.contains('show')) { closeStore(); return; }
  if ($('#tag').classList.contains('show')) { closeTag(); return; }
  if ($('#doc').classList.contains('show')) { closeDoc(); return; }
  if (online.back()) return;
  if ($('#pause').classList.contains('show')) resume();
  else if ($('#join').classList.contains('show') || $('#online').classList.contains('show')) show($('#join').classList.contains('show') ? '#online' : '#start');
};
function refocus() { focusMenu(); }

function guessMode(): Game['mode'] { return game?.mode || (input.padActive ? 'gamepad' : matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'); }
function useGame(g: Game | null, m: OnlineMatch | null) {
  const count = online.friends?.count, recs = online.friends?.recs; if (game && game !== g && !match && !game.replay) { count?.left(game); recs?.finish(game); }
  if (g && g !== game && !g.replay) { count?.start(g, !!m); recs?.begin(g); }
  $('#rec-on').hidden = !g?.recording;
  game = g; match = m; reportShown = ''; if (g) $('#over-score').hidden = true;
  document.body.classList.toggle('is-online', !!m);
  document.body.classList.remove('elim');
  if (!g) document.body.classList.remove('has-score');
  lockIso(!!g && !!g.world.map.elev); // Elevated maps: iso for the match, the player's own view back afterwards
  if (g) {
    g.view = { w: window.innerWidth, h: window.innerHeight };
    g.cam.zoom = g.defaultZoom(); g.clampCam();
    radialKey = null; acc = 0;
    if (g.world.tick === 0) g.issue({ t: 'loadout', kinds: g.setup.loadout || myLoadout(g.pl.side) }); // the powers picked before the match
    resize();
    show(null);
    playMusic('main');
  }
}
function start(level: AiLevel) {
  lastLevel = level; lastMission = null;
  const prevMode = guessMode();
  const seed = (Date.now() & 0xffff) + 1;
  if (isSimple()) { // Simple menus: one AI and the usual match (the Advanced choices stay saved for later)
    const g = new Game(soloSetup(level, seed, SPEEDS.normal, 2, pickMap('random-flat', 2, seed), { teams: 'ffa', color: 0, side: soloSide, aiSides: [aiSide()], win: 'destroy', weather: 'random', supers: true }));
    g.mode = prevMode; useGame(g, null); return;
  }
  const n = level === 'passive' ? 2 : +soloPlayers;
  const g = new Game(soloSetup(level, seed, SPEEDS[soloSpeed], n, pickMap(soloMapFor(n), n, seed), { teams: soloTeamsFor(n), color: +soloColor, side: soloSide, aiSides: Array.from({ length: n - 1 }, aiSide), win: level === 'passive' ? 'destroy' : soloWin, weather: soloWeather, supers: soloSupers !== 'off' }));
  g.mode = prevMode;
  useGame(g, null);
}
// solo game speed, remembered on this device
const SPEED_KEY = 'brinkline.speed';
let soloSpeed: SpeedKey = (() => { try { const v = localStorage.getItem(SPEED_KEY); return v && Object.prototype.hasOwnProperty.call(SPEEDS, v) ? v as SpeedKey : 'normal'; } catch { return 'normal'; } })();
// remembered start-menu choices (mode and difficulty)
// Settings > Interface size: Auto = Large on phones (MC, 24 Dec: too small on a phone), Normal elsewhere
const UI_KEY = 'brinkline.uisize';
function uiEff() { const v = uiSize; return v === 'auto' ? (isPhone() ? 'large' : 'normal') : v; }
registerDropdown('uisize', { get: () => uiSize, set: v => { uiSize = v; store(UI_KEY, v); resize(); },
  opts: () => [['auto', 'Auto', isPhone() ? 'Large on this phone' : 'Normal on this screen'], ['normal', 'Normal'], ['large', 'Large', 'bigger top bar and text'], ['xl', 'Extra large']] });
// Settings > Menus: Simple or Advanced (src/menus.ts). Advanced can be locked for new players later (ADVANCED_LOCKED, off for now).
const advancedOpen = () => !ADVANCED_LOCKED || veteran() || isCore();
function applyMenus(v: string) {
  if (v === 'advanced' && !advancedOpen()) { toStore(); return; }
  setMenuLevel(v === 'simple' ? 'simple' : 'advanced');
  if (isSimple() && soloMode === 'sandbox') { setMode('ai'); return; }
  refreshDropdowns(); startLabels();
}
registerDropdown('menus', { get: menuLevel, set: applyMenus, locked: () => toStore(),
  opts: () => [['simple', 'Simple', 'only what you need to start a match'], ['advanced', 'Advanced', 'every option: players, teams, maps, rules, camera, effects', !advancedOpen()]] });
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const recall = (k: string, def: string, ok: string[]) => { try { const v = localStorage.getItem(k); return v && ok.includes(v) ? v : def; } catch { return def; } };
const MODES = ['ai', 'sandbox', 'online', 'training'];
const DIFFS: AiLevel[] = ['recruit', 'easy', 'normal', 'hard'];
let soloMode = recall('brinkline.mode', 'ai', MODES);
let trainDiff = recall('brinkline.traindiff', 'normal', TDIFFS) as Diff;
let camp: Campaign = campaignBy((() => { try { return localStorage.getItem('brinkline.campaign') || ''; } catch { return ''; } })()); // the campaign last looked at
let soloDiff = recall('brinkline.diff', 'easy', DIFFS) as AiLevel;
registerDropdown('mode', { get: () => soloMode, set: v => { soloMode = v; store('brinkline.mode', v); refreshDropdowns(); startLabels(); },
  opts: () => [['ai', 'Vs AI'], ['sandbox', 'Sandbox', 'passive AI, 5000 supply'], ['online', 'Online', '2-4 players, room code']] });
registerDropdown('diff', { get: () => soloDiff, set: v => { soloDiff = v as AiLevel; store('brinkline.diff', v); startLabels(); },
  opts: () => [['recruit', 'Recruit', 'learning'], ['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']] });
// players (vs AI: you plus 1-3 AI, free-for-all) and map, remembered per device; the map list follows the player count
let soloPlayers = recall('brinkline.players', '2', ['2', '3', '4']);
// Terrain: Flat (the first 9 maps) or Elevated (9 iso-only maps with high ground); each set keeps its own map pick
let soloSet = recall('brinkline.mapset', 'flat', ['flat', 'elev', 'large']) as MapSet;
const mapKey = (n: number, set: MapSet) => 'brinkline.map' + n + (set === 'elev' ? 'e' : set === 'large' ? 'l' : '');
const soloMaps: Record<string, string> = {};
for (const n of [2, 3, 4]) for (const set of ['flat', 'elev', 'large'] as MapSet[]) soloMaps[mapKey(n, set)] = recall(mapKey(n, set), 'random-' + set, ['random-' + set, ...mapsFor(n, set).map(m => m.id)]);
const soloMapFor = (n: number) => soloMaps[mapKey(n, soloSet)] || 'random-' + soloSet;
const BIOME_NAME: Record<string, string> = { desert: 'desert', grassland: 'grassland', rocky: 'rocky', wasteland: 'wasteland' };
const curN = () => (soloMode === 'sandbox' ? 2 : +soloPlayers);
registerDropdown('players', { get: () => soloPlayers, set: v => { soloPlayers = v; store('brinkline.players', v); refreshDropdowns(); startLabels(); },
  opts: () => [['2', '1 v 1', 'you and one AI'], ['3', '3 players', 'you and two AI'], ['4', '4 players', 'you and three AI']] });
registerDropdown('terrain', { get: () => soloSet, set: v => { soloSet = v as MapSet; store('brinkline.mapset', v); refreshDropdowns(); startLabels(); },
  opts: () => [['flat', 'Flat', 'the first 9 maps'], ['elev', 'Elevated', 'high ground, iso view'], ['large', 'Large', 'bigger maps, more bases, derricks']] });
registerDropdown('map', { get: () => soloMapFor(curN()), set: v => { soloMaps[mapKey(curN(), soloSet)] = v; store(mapKey(curN(), soloSet), v); startLabels(); },
  opts: () => [['random-' + soloSet, 'Random', 'any ' + curN() + '-player ' + ({ flat: 'flat', elev: 'elevated', large: 'large' } as Record<MapSet, string>)[soloSet] + ' map'], ...mapsFor(curN(), soloSet).map(m => [m.id, m.name, BIOME_NAME[m.biome]] as [string, string, string])] });
// teams (vs AI with 3-4 players), your colour and how the match is won, remembered per device
const TEAM_KEYS = Object.keys(TEAM_PRESETS) as TeamsKey[];
const soloTeams: Record<string, string> = { 3: recall('brinkline.teams3', 'ffa', TEAM_KEYS), 4: recall('brinkline.teams4', 'ffa', TEAM_KEYS) };
const soloTeamsFor = (n: number) => (TEAM_PRESETS[soloTeams[n] as TeamsKey]?.n.includes(n) ? soloTeams[n] as TeamsKey : 'ffa');
const TEAM_SUB: Record<TeamsKey, string> = { ffa: 'everyone for themselves', '2v2': 'you + 1 AI ally vs 2 AI', '1v2': 'you alone vs 2 allied AI', '2v1': 'you + 1 AI ally vs 1 AI', '1v3': 'you alone vs 3 allied AI', '3v1': 'you + 2 AI allies vs 1 AI' };
registerDropdown('teams', { get: () => soloTeamsFor(curN()), set: v => { soloTeams[curN()] = v; store('brinkline.teams' + curN(), v); startLabels(); },
  opts: () => TEAM_KEYS.filter(k => TEAM_PRESETS[k].n.includes(curN())).map(k => [k, TEAM_PRESETS[k].name, TEAM_SUB[k]]) });
let soloColor = recall('brinkline.color', '0', ['0', '1', '2', '3']);
registerDropdown('color', { get: () => soloColor, set: v => { soloColor = v; store('brinkline.color', v); startLabels(); },
  opts: () => COLOR_NAMES.map((c, i) => [String(i), c, 'allies share it'] as [string, string, string]) });
// who you fight as (also used online) and who the AI fights as
if (recall('brinkline.side', '', ['drift'])) store('brinkline.side', recall('brinkline.clan', 'veil', ['elders', 'shards', 'veil'])); // the Drift's clans became sides of their own
let soloSide = recall('brinkline.side', 'us', openSides()) as Side;
let soloAiSide = recall('brinkline.aiside', 'random', ['random', ...openSides()]);
const aiSide = (): Side => { const open = openSides(); return soloAiSide === 'random' ? open[Math.floor(Math.random() * open.length)] : soloAiSide as Side; };
const SIDE_OPTS = () => SIDE_KEYS.map(k => [k, SIDES[k].name, SIDES[k].skill ? `${SIDES[k].skill!.name}: ${SIDES[k].info}` : SIDES[k].info, !sideOpen(k)] as [string, string, string, boolean]);
const toStore = () => openStore();
registerDropdown('side', { get: () => soloSide, set: v => { soloSide = v as Side; store('brinkline.side', v); refreshDropdowns(); startLabels(); powerLabels(); }, opts: SIDE_OPTS, locked: toStore });
registerDropdown('aiside', { get: () => soloAiSide, set: v => { soloAiSide = v; store('brinkline.aiside', v); startLabels(); }, locked: toStore,
  opts: () => [['random', 'Random', 'a surprise each match'], ...SIDE_OPTS()] });
let soloWin = recall('brinkline.win', 'destroy', WIN_KEYS) as WinKey;
registerDropdown('win', { get: () => soloWin, set: v => { soloWin = v as WinKey; store('brinkline.win', v); startLabels(); },
  opts: () => WIN_KEYS.map(k => [k, WIN_MODES[k].name, WIN_MODES[k].info]) });
let soloWeather = recall('brinkline.weather', 'random', WEATHER_KEYS) as WeatherSetting;
registerDropdown('weather', { get: () => soloWeather, set: v => { soloWeather = v as WeatherSetting; store('brinkline.weather', v); startLabels(); },
  opts: () => WEATHER_KEYS.map(k => [k, WEATHER_SETTINGS[k].name, WEATHER_SETTINGS[k].info]) });
let soloSupers = recall('brinkline.supers', 'on', ['on', 'off']);
registerDropdown('supers', { get: () => soloSupers, set: v => { soloSupers = v; store('brinkline.supers', v); startLabels(); }, opts: () => [['on', 'On', 'Tier 3, one per player'], ['off', 'Off']] });
registerDropdown('speed', { get: () => soloSpeed, set: v => { soloSpeed = v as SpeedKey; store(SPEED_KEY, v); startLabels(); },
  opts: () => (Object.keys(SPEEDS) as SpeedKey[]).map(k => [k, SPEED_NAMES[k].replace(/ \(.*\)/, ''), SPEEDS[k] === 1 ? undefined : SPEEDS[k] + '×']) });
function startLabels() {
  const online = soloMode === 'online';
  $('#row-diff').style.display = soloMode === 'ai' ? '' : 'none';
  $('#row-players').style.display = soloMode === 'ai' ? '' : 'none';
  $('#row-teams').style.display = soloMode === 'ai' && curN() > 2 ? '' : 'none';
  $('#row-color').style.display = online ? 'none' : '';
  $('#row-onname').style.display = online ? '' : 'none';
  $('#row-aiside').style.display = online ? 'none' : '';
  $('#row-win').style.display = soloMode === 'ai' ? '' : 'none';
  $('#row-supers').style.display = online ? 'none' : '';
  $('#row-map').style.display = online ? 'none' : '';
  $('#row-terrain').style.display = online ? 'none' : '';
  $('#row-weather').style.display = online ? 'none' : '';
  const mp = soloMapFor(curN()), mapName = (isRandom(mp) ? 'random map' : MAPS.find(x => x.id === mp)?.name || 'random map') + (soloSet === 'elev' ? ' (elevated)' : soloSet === 'large' ? ' (large)' : '');
  $('#row-speed').style.display = online ? 'none' : '';
  const sp = SPEED_NAMES[soloSpeed].replace(/ \(.*\)/, '');
  $('#b-go').firstChild!.textContent = online ? 'QUICK MATCH' : 'START';
  const tm = soloMode === 'training' ? nextTraining() : null;
  const dn = soloDiff[0].toUpperCase() + soloDiff.slice(1);
  if (isSimple() && soloMode === 'ai') $('#go-sub').textContent = `vs ${dn} AI · random map`;
  else $('#go-sub').textContent = online ? ($<HTMLButtonElement>('#b-quick').disabled ? 'online play is not switched on yet' : 'anyone online · the AI fills empty seats after 45 s') : soloMode === 'training' ? (tm ? `${camp.name} · mission ${tm.num} · ${tm.title}` : noNext()) : soloMode === 'sandbox' ? `sandbox · ${mapName} · ${sp} speed` : `${curN() > 2 && soloTeamsFor(curN()) !== 'ffa' ? TEAM_PRESETS[soloTeamsFor(curN())].name + ' · ' : 'vs ' + (+soloPlayers > 2 ? +soloPlayers - 1 + ' ' : '')}${soloDiff[0].toUpperCase() + soloDiff.slice(1)} AI · ${WIN_MODES[soloWin].name} · ${mapName} · ${sp} speed`;
  updateCards();
}
// Simple start screen: two cards, pressing one changes it
$('#s-side').addEventListener('click', () => { const o = openSides(); soloSide = o[(o.indexOf(soloSide) + 1) % o.length]; store('brinkline.side', soloSide); refreshDropdowns(); startLabels(); powerLabels(); });
$('#s-diff').addEventListener('click', () => { const o: AiLevel[] = ['easy', 'normal', 'hard']; soloDiff = o[(o.indexOf(soloDiff) + 1) % o.length]; store('brinkline.diff', soloDiff); refreshDropdowns(); startLabels(); });
document.querySelectorAll<HTMLButtonElement>('[data-menus]').forEach(b => b.addEventListener('click', () => { applyMenus(b.dataset.menus!); const i = menuButtons().indexOf(b); if (i >= 0) { menuIdx = i; focusMenu(); } }));
$('#b-go').addEventListener('click', () => {
  if (soloMode === 'online') $('#b-quick').click();
  else if (soloMode === 'training') { const m = nextTraining(); if (m) openBrief(m); else openTraining(); }
  else start(soloMode === 'sandbox' ? 'passive' : soloDiff);
});
// the hidden "Play online" button (links and older tests): the Online tab of the start screen
$('#b-online').addEventListener('click', () => { setMode('online'); show('#start'); });
$('#b-friends').addEventListener('click', () => show('#online'));
function toMenu() { online.leave(); useGame(null, null); show('#start'); }
const online = new OnlineUi({ show, setGame: useGame, refocus, prevMode: guessMode, mySide: () => soloSide, current: () => { const o = openOverlay(); return o ? '#' + o.id : null; }, toast: t => game?.toast(t, 'note') });
// choose the powers to bring: from the Commander panel, the online screen or the lobby (there the seat decides the side)
let powersFrom = { screen: '#start', sheet: false, btn: null as HTMLElement | null };
const powersUi = new PowersUi(() => powerLabels());
function powerLabels() { document.querySelectorAll<HTMLElement>('.pwopen').forEach(b => { b.textContent = `${isUsual(soloSide) ? 'Usual set' : 'Your own'}: ${myLoadout(soloSide).map(k => powerOf(soloSide, k).name).join(', ')}`; }); }
function openPowers(btn: HTMLElement) {
  powersFrom = { screen: '#' + openOverlay()!.id, sheet: !!btn.closest('.sh.show'), btn };
  powersUi.open(btn.dataset.powers === 'lobby' ? online.lobbySide() : soloSide);
  show('#powers');
  menuIdx = Math.max(0, menuButtons().findIndex(b => b.classList.contains('pwr'))); focusMenu();
}
function closePowers() {
  show(powersFrom.screen);
  if (powersFrom.sheet) openSheet('commander');
  const i = menuButtons().indexOf(powersFrom.btn!); if (i >= 0) { menuIdx = i; focusMenu(); }
}
document.querySelectorAll<HTMLElement>('[data-powers]').forEach(b => b.addEventListener('click', () => openPowers(b)));
$('#b-pw-done').addEventListener('click', closePowers);
powerLabels();
// the tag designer: from the Commander panel, the Friends screen or the store. Leaving it saves
const tagUi = new TagUi({
  name: () => $<HTMLInputElement>('#on-name').value || 'Commander',
  member: () => online.friends?.fc.fw?.member || null,
  rename: n => { if (online.friends) online.friends.rename(n); else online.saveName(n); },
  save: code => { setMyTag(code, true); online.friends?.fc.saveTag(code); }, // counts as unsent until the server's answer has it, so closing the page right away loses nothing
  focus: b => { const i = menuButtons().indexOf(b); if (i >= 0) { menuIdx = i; focusMenu(); } },
});
let tagFrom = { screen: '#start', sheet: false, btn: null as HTMLElement | null };
function openTag(btn: HTMLElement) {
  tagFrom = { screen: '#' + openOverlay()!.id, sheet: !!btn.closest('.sh.show'), btn };
  tagUi.open(); show('#tag');
  menuIdx = Math.max(0, menuButtons().findIndex(b => b.classList.contains('tgp'))); focusMenu();
}
function closeTag() {
  tagUi.close(); show(tagFrom.screen);
  if (tagFrom.sheet) openSheet('commander');
  const i = menuButtons().indexOf(tagFrom.btn!); if (i >= 0) { menuIdx = i; focusMenu(); }
}
document.querySelectorAll<HTMLElement>('[data-mytag]').forEach(b => b.addEventListener('click', () => openTag(b)));
$('#b-tg-done').addEventListener('click', closeTag);
online.onName = () => { tagUi.labels(); online.friends?.acct?.button(); };
if (online.friends) online.friends.acct.focus = b => { const i = menuButtons().indexOf(b); if (i >= 0) { menuIdx = i; focusMenu(); } };
onMyTag(() => online.friends?.acct.button());
online.friends?.acct.button();
// the store, and what changes in the menus when a side opens or closes
const storeUi = new StoreUi();
onUnlock(() => {
  const open = openSides();
  soloSide = recall('brinkline.side', 'us', open) as Side;
  if (soloAiSide !== 'random' && !open.includes(soloAiSide as Side)) soloAiSide = 'random';
  storeUi.draw(); refreshDropdowns(); startLabels(); powerLabels();
});
function openStore() { storeUi.draw(); show('#store'); }
function closeStore() { show('#start'); menuIdx = Math.max(0, menuButtons().indexOf($('#b-store'))); focusMenu(); }
$('#b-store').addEventListener('click', openStore);
$('#b-store-back').addEventListener('click', closeStore);
$('#b-store-train').addEventListener('click', () => openTraining());
$('#store-list').addEventListener('click', e => { const t = (e.target as HTMLElement).closest<HTMLElement>('[data-design]'); if (t) { openTag(t); return; } const k = (e.target as HTMLElement).closest<HTMLElement>('[data-camp]')?.dataset.camp; if (k) { setCamp(campaignBy(k)); openTraining(); } }); // a pack's free first mission
input.menuAlt = () => online.alt();
function resume() { if (game) game.paused = false; previewTrack(null); show(null); }

// Settings > Music tracks: preview each track, tick which ones play in matches (the last ticked one of a list stays on)
function renderTracks() {
  const esc = (t: string) => t.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const html = (['calm', 'battle'] as Mood[]).map(m => `<h4>${m === 'calm' ? 'Calm tracks (building, scouting)' : 'Battle tracks (fighting near you)'}</h4>` +
    TRACKS[m].map(t => `<div class="trow"><button class="mb tk" data-track="${esc(t.key)}"></button><button class="mb tp" data-preview="${esc(t.key)}" aria-label="Preview ${esc(t.name)}"></button></div>`).join('')).join('');
  document.querySelectorAll('.tracks').forEach(el => { el.innerHTML = html; });
  trackState();
}
function trackState() {
  const names: Record<string, string> = {}; for (const m of ['calm', 'battle'] as Mood[]) for (const t of TRACKS[m]) names[t.key] = t.name;
  const pv = previewing();
  document.querySelectorAll<HTMLElement>('.tracks .tk').forEach(b => { const k = b.dataset.track!, on = trackOn(k); b.textContent = (on ? '☑ ' : '☐ ') + names[k]; b.classList.toggle('off', !on); b.setAttribute('aria-pressed', String(on)); });
  document.querySelectorAll<HTMLElement>('.tracks .tp').forEach(b => { const on = pv === b.dataset.preview; b.textContent = on ? '■' : '▶'; b.classList.toggle('on', on); });
}
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.tracks button'); if (!b) return;
  unlock();
  if (b.dataset.track) setTrackOn(b.dataset.track, !trackOn(b.dataset.track));
  else if (b.dataset.preview) previewTrack(b.dataset.preview);
  trackState();
});
setInterval(() => { if (document.querySelector('.overlay.show .tracks')) trackState(); }, 500);
renderTracks();

$('#b-resume').addEventListener('click', resume);

// ---------- sound settings (buttons, so touch, mouse and controller all work the same) ----------
const VOL: [string, string][] = [...Array(11)].map((_, i) => [String(100 - i * 10), (100 - i * 10) + '%']);
function soundLabels() { refreshDropdowns(); }
function toggleMute() { AudioSettings.muted = !AudioSettings.muted; saveAudio(); soundLabels(); }
registerDropdown('snd', { get: () => (AudioSettings.muted ? 'off' : 'on'), set: v => { AudioSettings.muted = v === 'off'; saveAudio(); }, opts: () => [['on', 'On'], ['off', 'Off', 'M key toggles']] });
for (const k of ['music', 'sfx', 'voice'] as const) registerDropdown(k, {
  get: () => String(Math.round(AudioSettings[k] * 10) * 10),
  set: v => { AudioSettings[k] = +v / 100; if (AudioSettings.muted && +v > 0) AudioSettings.muted = false; saveAudio(); },
  opts: () => VOL });
registerDropdown('subs', { get: () => (AudioSettings.subs ? 'on' : 'off'), set: v => { AudioSettings.subs = v === 'on'; saveAudio(); }, opts: () => [['off', 'Off'], ['on', 'On', 'shows what units say']] });
window.addEventListener('keydown', e => { if ((e.key === 'm' || e.key === 'M') && !(e.target instanceof HTMLInputElement)) toggleMute(); });
// browsers only start sound after the player touches, clicks or presses something
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true });
// About: the unit guide
const guide = new Guide(() => closeGuide());
function closeGuide() { show('#start'); menuIdx = Math.max(0, menuButtons().indexOf($('#b-guide'))); focusMenu(); }
$('#b-guide').addEventListener('click', () => { show('#guide'); guide.opened(input.padActive); });
input.menuTab = d => { if (guide.isOpen()) guide.side(d); else if ($('#me').classList.contains('show')) online.friends?.acct.step(d); };
input.menuScroll = (v, dt) => { if ($('#doc').classList.contains('show')) { $('#doc .panel').scrollTop += v * Math.abs(v) * 2200 * dt; return true; } if (!guide.isOpen()) return false; guide.scroll(v, dt); return true; };
$('#b-settings').addEventListener('click', () => openSheet('settings', $('#b-settings')));
// pause menu: the same Settings and Controls panels as the start screen, and the powers brought into this match
$('#b-p-settings').addEventListener('click', () => openSheet('settings', $('#b-p-settings')));
$('#b-p-help').addEventListener('click', () => openSheet('controls', $('#b-p-help')));
$('#b-p-powers').addEventListener('click', () => {
  if (!game) return; const side = game.pl.side, box = $('#mypw'); box.innerHTML = '';
  for (const k of game.pl.loadout) { const d = powerOf(side, k), c = el('div'); c.append(el('b', '', d.name), el('small', '', `${d.cost}★ · Tier ${d.tier} · ${d.cd}s wait`), el('p', '', d.info)); box.appendChild(c); }
  openSheet('mypowers', $('#b-p-powers'));
});
// Start menu: mode tabs, four cards that say what is set, and a panel ("sheet") per card. Never more than two steps:
// open a card or Settings, then change a value (left / right steps it, A or a tap shows the list).
function setMode(v: string) { soloMode = v; store('brinkline.mode', v); refreshDropdowns(); startLabels(); }
document.querySelectorAll<HTMLButtonElement>('.segb[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode!)));
// A panel opens over whichever screen is showing (Settings and Controls also open from the pause menu) and goes home when it closes.
let sheetFrom: HTMLElement | null = null;
const sheetHome = new Map<Element, Element>();
document.querySelectorAll('.sh').forEach(sh => sheetHome.set(sh, sh.parentElement!));
function openSheet(id: string, from?: HTMLElement) {
  closeDropdown();
  const sh = $('#sh-' + id); if (!sh) return;
  const ov = openOverlay(); if (ov && sh.parentElement !== ov) ov.appendChild(sh);
  sheetFrom = from || [...document.querySelectorAll<HTMLElement>(`[data-sheet="${id}"]`)].find(b => b.offsetParent) || null;
  if (id === 'settings') setTab('settings', settingsTab);
  if (id === 'controls') { const m = guessMode(); setTab('controls', m === 'gamepad' ? 'pad' : m === 'touch' ? 'touch' : 'keys'); }
  sh.classList.add('show');
  const bs = menuButtons(); menuIdx = Math.max(0, bs.findIndex(b => b.classList.contains('ddb') || b.classList.contains('tab'))); focusMenu();
}
function closeSheet(refocusCard: boolean) {
  const sh = document.querySelector('.sh.show'); if (!sh) return false;
  closeDropdown(); sh.classList.remove('show');
  const home = sheetHome.get(sh); if (home && sh.parentElement !== home) home.appendChild(sh);
  startLabels();
  if (refocusCard && sheetFrom) { const i = menuButtons().indexOf(sheetFrom); if (i >= 0) { menuIdx = i; focusMenu(); } }
  return true;
}
let settingsTab = recall('brinkline.settab', 'display', ['display', 'effects', 'sound', 'privacy']);
function setTab(sheet: string, t: string) {
  if (sheet === 'settings') { settingsTab = t; store('brinkline.settab', t); }
  document.querySelectorAll<HTMLElement>(`#sh-${sheet} [data-tab]`).forEach(e => e.classList.toggle('on', e.dataset.tab === t));
}
document.querySelectorAll<HTMLButtonElement>('.sh .tab').forEach(b => b.addEventListener('click', () => { setTab(b.closest('.sh')!.id.slice(3), b.dataset.tab!); const i = menuButtons().indexOf(b); if (i >= 0) { menuIdx = i; focusMenu(); } }));
document.querySelectorAll<HTMLButtonElement>('[data-sheet]').forEach(b => b.addEventListener('click', () => openSheet(b.dataset.sheet!)));
document.querySelectorAll<HTMLButtonElement>('[data-shclose]').forEach(b => b.addEventListener('click', () => closeSheet(true)));
document.querySelectorAll<HTMLElement>('.sh').forEach(sh => sh.addEventListener('pointerdown', e => { if (e.target === sh) { e.preventDefault(); closeSheet(true); } }));
const ddText = (k: string) => document.querySelector(`#start .dd[data-dd="${k}"] .v`)?.textContent || '';
const rowOn = (k: string) => { const r = document.querySelector<HTMLElement>(`#start .dd[data-dd="${k}"]`)?.closest<HTMLElement>('.row'); return !!r && r.style.display !== 'none'; };
function updateCards() {
  document.querySelectorAll<HTMLElement>('.segb').forEach(b => b.classList.toggle('on', b.dataset.mode === soloMode));
  document.querySelectorAll<HTMLElement>('[data-menus]').forEach(b => b.classList.toggle('on', b.dataset.menus === menuLevel()));
  const st = $('#start'); st.classList.toggle('m-training', soloMode === 'training'); st.classList.toggle('m-online', soloMode === 'online');
  const sideName = document.body.classList.contains('portrait') ? SIDES[soloSide]?.short || ddText('side') : ddText('side');
  const sum: Record<string, [string, string]> = {
    commander: [[sideName, ...(rowOn('color') ? [ddText('color')] : [])].join(' · '), soloMode === 'online' ? 'side and powers; colour and team are picked in the room' : 'side, powers and colour'],
    opponents: soloMode === 'sandbox' ? ['Passive AI · 5000 supply', `AI side ${ddText('aiside').toLowerCase()}`] : [`${ddText('players')} · ${ddText('diff')} AI`, `${curN() > 2 ? ddText('teams') : 'no teams'} · AI side ${ddText('aiside').toLowerCase()}`],
    battlefield: [`${ddText('map')} · ${ddText('terrain').toLowerCase()}`, `weather ${ddText('weather').toLowerCase()}`],
    rules: [rowOn('win') ? ddText('win') : 'Total destruction', `${ddText('speed').toLowerCase()} speed · superweapons ${ddText('supers').toLowerCase()}`],
  };
  const keys: Record<string, string[]> = { commander: ['side', 'color'], opponents: ['players', 'teams', 'diff', 'aiside'], battlefield: ['terrain', 'map', 'weather'], rules: ['win', 'speed', 'supers'] };
  const card = (c: Element, a: string, b: string) => { for (const [sel, t] of [['.cs', a], ['.cs2', b]]) { const e = c.querySelector(sel)!; if (e.textContent !== t) e.textContent = t; } };
  // Simple tab cards
  card($('#s-side'), SIDES[soloSide]?.name || ddText('side'), SIDES[soloSide]?.info || '');
  card($('#s-diff'), `${ddText('diff')} AI · 1 v 1`, 'Easy · Normal · Hard');
  // Online tab: who you are, and your friends
  const name = $<HTMLInputElement>('#on-name').value || 'Commander';
  card($('#o-cmd'), `${name} · ${sideName}`, 'name, side and powers; colour and team in the room');
  const frOn = !$('#fr-box').hidden, code = $('#fr-code').textContent || '';
  card($('#b-friends'), frOn ? `Your code ${code}` : 'Friends list', frOn ? 'friends, invites, backup and privacy' : 'add friends, backup and privacy');
  // Campaign tab: the next mission of the campaign last looked at, the difficulty, all campaigns
  const tm = nextTraining();
  card($('#t-next'), tm ? `${camp.name} · mission ${tm.num} · ${tm.title}` : finished(camp) ? `${camp.name}: every mission done` : camp.name, tm ? `${tm.mapName} · about ${tm.minutes} minutes · ${tm.teaches}` : noNext());
  card($('#t-diffc'), DIFF_NAMES[trainDiff], 'press to change');
  card($('#t-all'), `${doneIn(camp)} of ${camp.missions.length} done`, `${camp.name} and ${CAMPAIGNS.length - 1} more campaigns`);
  document.querySelectorAll<HTMLElement>('#start .cards:not(.ocards):not(.tcards) [data-sheet]').forEach(c => {
    const id = c.dataset.sheet!; c.style.display = keys[id].some(rowOn) ? '' : 'none';
    for (const [sel, t] of [['.cs', sum[id][0]], ['.cs2', sum[id][1]]]) { const e = c.querySelector(sel)!; if (e.textContent !== t) e.textContent = t; }
  });
}
// automated browser tests drive the rows directly: show the panels inline there (real players never see this)
if (navigator.webdriver) document.body.classList.add('sheets-inline');
$('#b-restart').addEventListener('click', again);
$('#b-surrender').addEventListener('click', () => { if (game) { game.surrender(); show(null); } });
$('#b-quit').addEventListener('click', toMenu);
$('#b-again').addEventListener('click', again);
$('#b-menu').addEventListener('click', toMenu);
$('#b-watch').addEventListener('click', () => show(null));
document.querySelectorAll<HTMLButtonElement>('[data-help]').forEach(b => b.addEventListener('click', () => openSheet('controls', b)));
$('#btn-pause').addEventListener('click', () => game?.act({ a: 'pause' }));

// touch buttons: fire on pointerdown so they feel instant on iPhone
document.querySelectorAll<HTMLButtonElement>('[data-a]').forEach(b => {
  b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (game) { game.act({ a: b.dataset.a as any }); } });
});
$('#target-cancel').addEventListener('pointerdown', e => { e.preventDefault(); game?.act({ a: 'cancel' }); });
$('#target-turn').addEventListener('pointerdown', e => { e.preventDefault(); game?.act({ a: 'turnAim', d: 1 }); });
$('#btn-say').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); game?.act({ a: 'messages' }); });
$('#c-cp').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); game?.act({ a: 'powers' }); });

// minimap: tap or drag to move the camera
const miniJump = (e: PointerEvent) => {
  if (!game) return; const r = mini.getBoundingClientRect(); const m = game.world.map;
  const s = Math.min(r.width / m.w, r.height / m.h);
  game.lookAt((e.clientX - r.left) / s, (e.clientY - r.top) / s);
};
mini.addEventListener('pointerdown', e => { e.preventDefault(); mini.setPointerCapture(e.pointerId); miniJump(e); });
mini.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') miniJump(e); });
window.addEventListener('keydown', e => { if (e.key === '`') debug = !debug; if ((e.key === 'v' || e.key === 'V') && !(e.target instanceof HTMLInputElement) && game) toggleView(); });
// Camera: top-down or isometric (start menu, pause menu, V key); a plain menu button, so the controller reaches it too
function toggleView() {
  if (VIEW.isoLock) { game?.toast('Elevated maps are played in the isometric view', 'note'); refreshDropdowns(); return; }
  setIso(!VIEW.iso); if (game) game.clampCam(); refreshDropdowns();
}
// Camera turning: quarter turns (default, the art never steps), free, or locked north.
registerDropdown('view', { get: () => (VIEW.iso ? 'iso' : 'top'), set: v => { if ((v === 'iso') !== VIEW.iso) toggleView(); }, opts: () => VIEW.isoLock ? [['iso', 'Isometric', 'this map is iso only']] : [['top', 'Top-down'], ['iso', 'Isometric', 'V key']] });
registerDropdown('rot', { get: () => VIEW.turn, set: v => setTurn(v as TurnMode), opts: () => [['quarter', 'Quarter turns', 'swings 90°'], ['free', 'Free turning', 'art steps'], ['off', 'Locked north']] });
// weather on screen (per device; the weather's effect on the match is the same for everyone)
registerDropdown('wfx', { get: () => WFX.level, set: v => { WFX.level = v as WfxLevel; saveWfx(); }, opts: () => [['full', 'Full'], ['light', 'Light', 'less rain, no splashes'], ['off', 'Off', 'icon only']] });
registerDropdown('wflash', { get: () => (WFX.flash ? 'on' : 'off'), set: v => { WFX.flash = v === 'on'; saveWfx(); }, opts: () => [['on', 'On'], ['off', 'Off']] });
registerDropdown('wshake', { get: () => (WFX.shake ? 'on' : 'off'), set: v => { WFX.shake = v === 'on'; saveWfx(); }, opts: () => [['on', 'On'], ['off', 'Off']] });
registerDropdown('fxshake', { get: () => BFX.shake, set: v => { BFX.shake = v as typeof BFX.shake; saveBfx(); }, opts: () => [['full', 'Full'], ['light', 'Light'], ['off', 'Off']] });
registerDropdown('fxq', { get: () => BFX.quality, set: v => { BFX.quality = v as typeof BFX.quality; saveBfx(); }, opts: () => [['full', 'Full'], ['lite', 'Lite', 'half the sparks and smoke, for slow devices']] });
registerDropdown('blood', { get: () => (GORE.blood ? 'on' : 'off'), set: v => setBlood(v === 'on'), opts: () => [['on', 'On', 'small marks, fade away'], ['off', 'Off']] });
registerDropdown('dust', { get: () => (FOG.motion ? 'on' : 'off'), set: v => setDustMotion(v === 'on'), opts: () => [['on', 'Drifting'], ['off', 'Still']] });
registerDropdown('stats', { get: () => (counted() ? 'on' : 'off'), set: v => setCounted(v === 'on'), opts: () => [['on', 'On', 'totals only, no names'], ['off', 'Off', 'nothing is counted']] });
registerDropdown('rec', { get: () => (online.friends?.recs.yes ? 'on' : 'off'), set: v => { if (!online.friends?.recs.answer(v === 'on')) recNote(); }, opts: () => [['on', 'Yes', 'only if everyone in it said yes'], ['off', 'No', 'and delete the ones I am in']] });
mountDropdowns();
startLabels();

// ---------- HUD ----------
const setText = (el: HTMLElement, t: string) => { if (el.textContent !== t) el.textContent = t; };
const fmt = (n: number) => Math.floor(n).toString();
function hud() {
  const g = game; if (!g) return;
  const pl = g.pl; const r = g.world.rates(g.me);
  setText($('#r-sup'), `${fmt(pl.supply)}`); setText($('#r-sup-i'), `+${r.s.toFixed(1)}/s${r.underdog ? ' ▲' : ''}${r.upkeep ? ' ▼' : ''}`);
  setText($('#r-pow'), `${fmt(pl.power)}`);
  setText($('#r-pop'), `${Math.ceil(pl.pop - 0.01)}/${pl.popCap}`);
  const readyN = g.pl.loadout.filter(k => g.powerReady(k)).length;
  const superReady = !!g.mySuper() && !g.superBlock(), readyAll = readyN + (superReady ? 1 : 0);
  setText($('#r-cp'), `${Math.floor(pl.cp)}`); setText($('#r-cp-i'), readyAll ? `${readyAll} ready` : '');
  setText($('#c-cp-k'), g.mode === 'gamepad' ? 'LT' : 'T'); setText($('#b-pow-n'), readyAll ? `${readyAll} ready` : `${Math.floor(pl.cp)}★`);
  document.body.classList.toggle('pow-ready', readyAll > 0 && pl.alive);
  powerTip(g);
  $('#c-cp').title = `Commander points: earned by destroying enemies and taking masts. Spend them on powers (LT / T / ★). Cheapest: ${Math.min(...g.pl.loadout.map(k => g.power(k).cost))}★`;
  const nt = TIERS[pl.tier + 1];
  const total = g.world.map.towers.length;
  setText($('#r-tier'), `${pl.tier}`);
  setText($('#r-tier-i'), pl.tier < 3 && pl.tierProg ? `→${pl.tier + 1} ${Math.floor(100 * pl.tierProg / sec(nt!.time))}%` : '');
  $('#c-tier').title = pl.tier >= 3 ? 'Tier 3: everything unlocked' : `Tier ${pl.tier}. Tier ${pl.tier + 1}: ${nt!.s} supply${nt!.p ? ' + ' + nt!.p + ' power' : ''} (Tech up at your Command base)`;
  setText($('#r-pow-i'), `${r.p >= r.drain ? '+' : ''}${(r.p - r.drain).toFixed(1)}/s · ${pl.towers}/${total} masts`);
  $('#c-pow').title = `Power comes only from signal masts. You hold ${pl.towers} of ${total}. Tap one of yours to fit a laser.`;
  scoreBar(g);
  objectives(g);

  // online: who we are waiting for, desyncs, lost connection
  let net = '';
  if (match) {
    const s = g.session;
    if (g.netLost) net = 'Connection lost. The match cannot continue: open the menu to leave.';
    else if (s.desync && !s.dropAt.has(s.desync.player)) net = `Out of sync with ${g.nameOf(s.desync.player)} at ${Math.floor(s.desync.tick / TICK_HZ)}s. Please report this match.`;
    else if (stallFor > 0.6 && s.stalledOn.length) net = `Waiting for ${s.stalledOn.map(p => g.nameOf(p)).join(', ')}…`;
  }
  setText($('#netbar'), net); $('#netbar').classList.toggle('show', !!net);
  const lim = g.world.timeLimit;
  const t = Math.floor((lim ? Math.max(0, lim - g.world.tick) : g.world.tick) / g.hz); // real time (counts down in timed modes)
  setText($('#clock'), `${lim ? '⏱ ' : ''}${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}${g.speed < 1 ? ' · slow' : g.speed > 1 ? ' · fast' : ''}`);
  $('#clock').parentElement!.classList.toggle('warn', !!lim && t < 60);
  // one status chip: weather icon (its name only when it isn't clear, or a change is coming), time of day, match clock
  const wl = weatherLabel(g.world, g.hz), tchip = $('#c-time'), wxEl = $('#wx');
  const wxWarn = !!wl && wl.text.includes(' in 0:');
  setText($('#wx-i'), wl ? wl.icon : '');
  setText(wxEl, wl && (wxWarn || wl.text !== 'Clear') ? wl.text : '');
  wxEl.classList.toggle('warn', wxWarn);
  const tips: string[] = [];
  if (wl) tips.push(wl.tip);
  const dn = dayNight(g.world);
  if (DN_SET.on) {
    setText($('#tod-i'), dn.label === 'Night' ? '🌙' : dn.label === 'Day' ? '☀' : '🌅'); setText($('#tod'), clockText(dn).replace(/^\D+/, ''));
    tips.push(g.world.night > 0 ? `${dn.label}: units see ${Math.round((1 - DAYNIGHT.sight) * g.world.night * 100)}% and shoot ${Math.round((1 - DAYNIGHT.range) * g.world.night * 100)}% less far (bases are floodlit)` : `${dn.label}: full sight and range`);
  } else { setText($('#tod-i'), ''); setText($('#tod'), ''); }
  tips.push(lim ? 'Time left in the match' : 'Match time');
  tchip.title = tips.join('\n');

  // toasts
  const now = performance.now();
  g.toasts = g.toasts.filter(x => now - x.t < x.life);
  const shown = [...g.toasts].sort((a, b) => +(b.kind === 'alert') - +(a.kind === 'alert')); // danger on top
  const tt = shown.map(x => x.kind + x.text + x.n).join('\n');
  const te = $('#toasts');
  if (te.dataset.t !== tt) { te.dataset.t = tt; te.innerHTML = ''; for (const x of shown) { const d = el('div', x.kind, x.text); if (x.n > 1) d.append(el('b', '', ` ×${x.n}`)); te.appendChild(d); } }
  document.body.classList.toggle('has-target', !!g.targetMode || !!g.steering()); document.body.classList.toggle('has-net', !!net); // messages move down under the aiming bar and the connection bar

  sayFeed(g);

  // target mode banner
  $('#target').classList.toggle('show', !!g.targetMode);
  const turn = g.aimTurns();
  $('#target').classList.toggle('turn', turn);
  if (g.targetMode) setText($('#target span'), g.targetMode.label + (g.mode === 'gamepad' ? (g.targetMode.power || g.targetMode.super ? ': aim, A or X to call in' : g.targetMode.bunker ? ': aim, A or X to build here' : ': aim and press X') + (turn ? ' · LB/RB turn' : '') : g.mode === 'touch' ? ': tap the map' : ': click the map' + (turn ? ' · Q/E turn' : '')));

  // steering the Hunting Wind
  const wind = g.steering();
  setText($('#target-cancel'), wind && !g.targetMode ? 'Let go' : 'Cancel');
  if (wind && !g.targetMode) {
    $('#target').classList.add('show');
    setText($('#target span'), `${SUPERS.veil.name}: steer with ${g.mode === 'gamepad' ? 'the left stick' : g.mode === 'touch' ? 'your finger' : 'the mouse'} · ${Math.ceil((wind.end - g.world.tick) / g.hz)}s`);
  }
  superBar(g);

  // info line: radial item details, else selection summary
  let info = g.selectionSummary();
  if (g.radial) { const it = g.radial.items[g.radial.hi]; if (g.mode === 'touch' && !(wheelPress && now - wheelPress.at > 250)) info = g.selBld ? info : ''; // touch: hold an option to read about it
    else if (it && g.radial.wide) { const why = it.enabled() ? '' : it.reason?.() || ''; info = `${it.label}: ${it.info}${why ? `. ${why}` : ''}`; } // a power you can't use yet still says what it does
    else if (it) info = `${it.label}: ${it.enabled() ? (it.info || '') : (it.reason ? it.reason() : 'Not available')}`; }
  setText($('#info'), info);
  $('#info').classList.toggle('show', !!info);

  document.body.dataset.mode = g.mode;
  document.body.classList.toggle('hints', newbie(g) && g.world.tick < 60 * g.hz); // controls reminder: the first minute of your first three matches (always in the pause menu)
  document.body.classList.toggle('rad-open', !!g.radial);
  const tv = g.mode === 'gamepad' && window.innerWidth >= 1200;
  if (tv !== document.body.classList.contains('tv')) { document.body.classList.toggle('tv', tv); resize(); }
  const tb = Math.ceil($('#top').getBoundingClientRect().bottom);
  if (tb !== hudTop) { hudTop = tb; document.body.style.setProperty('--tb', tb + 'px'); }
  document.body.classList.toggle('has-sel', g.sel.size > 0);
  drawRadial(g, true);

  if (g.paused && !openOverlay()) show('#pause');
  if (!g.paused && $('#pause').classList.contains('show')) show(null);
  if (g.replay) return;
  if (g.over && reportShown !== 'over') { reportShown = 'over'; gameOver(g); }
  else if (g.eliminated && !g.over && !reportShown && !g.mission) { reportShown = 'elim'; gameOver(g); }
}

// quick messages from the people in the match: newest at the bottom. Tap one that marks a place to look there.
let sayKey = '';
function sayFeed(g: Game) {
  const can = g.canSay(); if (can !== document.body.classList.contains('can-say')) document.body.classList.toggle('can-say', can);
  const list = g.heardNow(), key = list.map(h => h.n).join(); if (key === sayKey) return; sayKey = key;
  $('#says').replaceChildren(...list.map(h => {
    const b = document.createElement('button'), who = el('b', '', h.pid === g.me ? 'You' : g.nameOf(h.pid)); b.style.setProperty('--c', PCOL[h.pid]);
    b.append(who); if (!h.all) b.append(el('small', '', 'team')); b.append(el('span', '', SAYS[h.key].text));
    if (h.x !== undefined) { b.className = 'go'; b.title = 'Look there'; b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); game?.lookAt(h.x!, h.y!); }); }
    return b;
  }));
}

// every superweapon on the map with its countdown, and what is on its way down. Tap one to look at it, or to fire your own.
let superKey = '';
function superBar(g: Game) {
  const w = g.world, box = $('#supers'), clock = (t: number) => { const s = Math.ceil(t / g.hz); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const rows: { id: string; col: string; cls: string; name: string; t: string; x: number; y: number; own: boolean }[] = [];
  for (const s of w.shots) if (w.tick < s.start) rows.push({ id: 's' + s.id, col: PCOL[s.owner], cls: s.owner === g.me || w.isAlly(g.me, s.owner) ? '' : 'hot', name: SUPERS[s.side].name, t: `lands in ${Math.ceil((s.start - w.tick) / g.hz)}s`, x: s.x, y: s.y, own: false });
  for (const e of w.ents.values()) if (e.type === 'bld' && e.kind === 'super') {
    const low = w.starved(e), left = e.built ? e.chg : BLDS.super.time * TICK_HZ - e.prog;
    rows.push({ id: 'b' + e.id, col: PCOL[e.owner], cls: !e.built || e.sellT ? '' : low ? 'low' : e.chg ? '' : 'rdy', name: SUPERS[w.players[e.owner].side].name, t: e.sellT ? 'selling' : low ? `no power ${clock(left)}` : !e.built ? `building ${clock(left)}` : e.chg ? clock(left) : e.owner === g.me ? 'READY: fire' : 'READY', x: e.x, y: e.y, own: e.owner === g.me && e.built && !e.chg });
  }
  const key = rows.map(r => r.id + r.cls + r.t).join(); if (key === superKey) return;
  const same = superKey && box.children.length === rows.length && rows.every((r, i) => (box.children[i] as HTMLElement).dataset.id === r.id); superKey = key;
  if (!same) box.innerHTML = '';
  rows.forEach((r, i) => {
    let b = box.children[i] as HTMLElement | undefined;
    if (!b) {
      b = document.createElement('button'); b.dataset.id = r.id; b.append(document.createElement('span'), document.createElement('b')); box.appendChild(b);
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); game?.superChip(b!.dataset.id!); });
    }
    b.className = r.cls; b.style.setProperty('--c', r.col); setText(b.children[0] as HTMLElement, r.name); setText(b.children[1] as HTMLElement, r.t);
  });
}

// Top score / Capture the flag: running totals per side and a tug-of-war bar in the sides' colours
let sbKey = '', hudTop = 0;
function scoreBar(g: Game) {
  const w = g.world, m = WIN_MODES[g.win], box = $('#scorebar');
  box.classList.toggle('show', m.kind !== 'destroy');
  document.body.classList.toggle('has-score', m.kind !== 'destroy');
  if (m.kind !== 'destroy') { // sit just under the resource chips, however many rows they wrap to; toasts go below it
    const top = Math.ceil($('#top').getBoundingClientRect().bottom) + 4;
    if (box.style.top !== top + 'px') box.style.top = top + 'px';
    document.body.style.setProperty('--sbb', top + box.offsetHeight + 6 + 'px');
  }
  if (m.kind === 'destroy' || w.tick % 10 !== 0 && sbKey) return;
  const teams = [...new Set(w.teams)];
  const val = (t: number) => Math.floor(m.kind === 'ctf' ? w.teamPts(t) : w.teamScore(t));
  const rows = teams.map(t => ({ t, v: val(t), out: !w.players.some(p => p.alive && w.teams[p.id] === t), col: PCOL[w.players.find(p => w.teams[p.id] === t)!.id],
    name: w.players.filter(p => w.teams[p.id] === t).map(p => p.name).join(' + '), me: w.teams[g.me] === t }));
  const key = rows.map(r => r.v + (r.out ? 'x' : '')).join(',');
  if (key === sbKey) return; sbKey = key;
  const sum = rows.reduce((a, r) => a + (r.out ? 0 : r.v), 0);
  const best = Math.max(...rows.filter(r => !r.out).map(r => r.v));
  const bar = $('#sb-bar'); bar.innerHTML = '';
  for (const r of rows) {
    if (r.out) continue;
    const seg = el('i'); seg.style.background = r.col; seg.style.flexGrow = String(sum > 0 ? Math.max(0.04, r.v / sum) : 1);
    if (r.v === best && sum > 0) seg.className = 'lead';
    bar.appendChild(seg);
  }
  const nums = $('#sb-nums'); nums.innerHTML = '';
  for (const r of rows) {
    const s = el('span', r.out ? 'out' : r.me ? 'me' : ''); const d = el('i', 'dot'); d.style.background = r.col;
    s.title = r.name; s.append(d, document.createTextNode(String(r.v))); nums.appendChild(s);
  }
  setText($('#sb-title'), m.kind === 'ctf' ? 'Possession points' : 'Score');
}

function el(tag: string, cls = '', text = '') { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

let aiCounted: Game | null = null; // the last match told to the account
function gameOver(g: Game) {
  const w = g.world;
  const win = w.teamWon(g.me);
  const ongoing = !g.over;
  matchEnd(win && !ongoing);
  document.body.classList.toggle('elim', ongoing);
  setText($('#over h2'), ongoing ? 'Eliminated' : win ? 'Victory' : 'Defeat');
  $('#over-tag').innerHTML = tagSvg(myTag(), g.nameOf(g.me), PCOL[g.me]);
  setText($('#over .why'), ongoing ? 'Your command base fell. The match goes on: keep watching or leave.' : w.winReason + (w.players.length > 2 ? ` · winner: ${w.players.filter(p => w.teams[p.id] === w.winTeam).map(p => p.name).join(' + ')}` : ''));
  const device = g.mainDevice() as Device;
  // everyone's report: mine from this device, online humans from the stats their browsers sent, AI as AI
  const reps: Omit<Report, 'relative' | 'relGrade'>[] = w.players.map(p => {
    if (p.id === g.me) return baseReport(w, p.id, g.selections, device, g.speed);
    const meta = g.session.meta.get(p.id);
    const human = g.setup.players[p.id]?.human && (meta || !g.session.dropAt.has(p.id));
    if (human) return baseReport(w, p.id, meta ? meta[0] : 0, (meta ? meta[1] : 'unknown') as Device, g.speed);
    return baseReport(w, p.id, 0, 'ai', g.speed);
  });
  const enemies = w.players.filter(p => w.isEnemy(g.me, p.id)).map(p => p.id);
  const humanFoes = enemies.filter(id => reps[id].device !== 'ai');
  const foes = humanFoes.length ? humanFoes : enemies;
  const foeAbs = foes.length ? foes.reduce((a, id) => a + reps[id].absolute, 0) / foes.length : reps[g.me].absolute;
  const me = withRelative(reps[g.me], foeAbs);
  const vsLabel = !match ? `vs ${g.level === 'passive' ? 'sandbox' : (w.players.length > 2 ? w.players.length - 1 + ' ' : '') + g.level} AI` : humanFoes.length ? `vs ${humanFoes.map(id => w.players[id].name).join(', ')}` : 'vs the AI seats';
  {
    if (!ongoing) saveHistory({ at: new Date().toISOString(), level: g.level, result: win ? 'win' : 'loss', device, apm: Math.round(me.apm), abs: Math.round(me.absolute), absGrade: me.absGrade,
      rel: Math.round(me.relative), relGrade: me.relGrade, minutes: +me.minutes.toFixed(1), cats: Object.fromEntries(me.cats.map(c => [c.key, Math.round(c.score)])) });
  }

  const box = $('#report'); box.innerHTML = '';
  const top = el('div', 'grades');
  const badge = (label: string, gr: string, sub: string) => { const d = el('div', 'grade'); d.append(el('b', 'g' + gr[0], gr), el('span', '', label), el('small', '', sub)); return d; };
  top.append(badge('Absolute grade', me.absGrade, 'fixed targets, same for every player'), badge('Relative grade', me.relGrade, vsLabel));
  const facts = el('div', 'facts');
  for (const [k, v] of [['Played on', DEVICE_NAMES[device]], ['APM', String(Math.round(me.apm))], ['Length', `${Math.floor(me.minutes)}:${String(Math.round((me.minutes % 1) * 60)).padStart(2, '0')}`]]) { const f = el('div'); f.append(el('span', '', k), el('b', '', v)); facts.appendChild(f); }
  top.appendChild(facts);
  box.appendChild(top);

  const cats = el('div', 'cats');
  for (const c of me.cats) {
    const row = el('div', 'cat');
    const bar = el('i'); bar.style.width = Math.round(c.score) + '%';
    const track = el('u'); track.appendChild(bar);
    row.append(el('span', '', c.name), track, el('b', '', String(Math.round(c.score))), el('small', '', c.detail));
    cats.appendChild(row);
  }
  box.appendChild(cats);
  const sw = el('div', 'sw');
  const list = (title: string, items: typeof me.cats, tips: boolean) => { const d = el('div'); d.appendChild(el('h3', '', title)); for (const c of items) { const p = el('p'); p.append(el('b', '', c.name + ': '), document.createTextNode(tips ? c.tip : c.detail)); d.appendChild(p); } return d; };
  sw.append(list('Strengths', me.strengths, false), list('Work on', me.weaknesses, true));
  box.appendChild(sw);
  if (w.players.length > 2 || match) {
    // scoreboard: every player's absolute grade, APM and device
    const t = el('table', 'board'); const hr = el('tr');
    for (const h of ['Player', 'Result', 'Played on', 'Grade', 'APM']) hr.appendChild(el('th', '', h));
    t.appendChild(hr);
    for (const p of w.players) {
      const r = reps[p.id]; const tr = el('tr', p.id === g.me ? 'me' : '');
      const nm = el('td'); let seat: HTMLElement; // people wear their emblem, the AI has a plain dot
      if (g.setup.players[p.id]?.human) seat = who(p.id === g.me ? myTag() : match?.tags[p.id] || '', p.name + (p.id === g.me ? ' (you)' : ''), PCOL[p.id]);
      else { seat = el('span'); const dot = el('i', 'dot'); dot.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:${PCOL[p.id]}`; seat.append(dot, document.createTextNode(p.name + (p.id === g.me ? ' (you)' : ''))); }
      nm.append(seat, document.createTextNode((new Set(w.teams).size < w.players.length ? ` · ${COLOR_NAMES[g.setup.colors?.[p.id] ?? w.teams[p.id]] || 'team'} team` : '') + (g.session.dropAt.has(p.id) ? ' · left' : '')));
      tr.append(nm, el('td', '', w.winTeam >= 0 ? (w.teamWon(p.id) ? 'Won' : 'Lost') : p.alive ? 'Playing' : 'Out'), el('td', '', DEVICE_NAMES[r.device] || '?'), el('td', 'g' + r.absGrade[0], r.absGrade), el('td', '', String(Math.round(r.apm))));
      t.appendChild(tr);
    }
    box.appendChild(t);
    box.appendChild(el('p', 'ai-line', humanFoes.length ? 'Your relative grade compares you with the human players you fought (their absolute grades), so it rises against weaker ones. The absolute grade is the one to track as you improve.' : 'Your relative grade compares you with the opponents you fought. The absolute grade is the one to track as you improve.'));
  } else {
    const foe = reps[1 - g.me];
    box.appendChild(el('p', 'ai-line', `Freeholder AI: absolute ${foe.absGrade}, ${Math.round(foe.apm)} APM. Your relative grade compares you with this opponent, so it rises against weaker ones. The absolute grade is the one to track as you improve.`));
  }
  const hist = loadHistory().filter(h => h.device === device);
  if (hist.length > 1) {
    const avg = (f: (h: HistoryRow) => number) => hist.reduce((a, h) => a + f(h), 0) / hist.length;
    box.appendChild(el('p', 'ai-line', `On ${DEVICE_NAMES[device]} you average ${Math.round(avg(h => h.apm))} APM and an absolute score of ${Math.round(avg(h => h.abs))} (${grade(avg(h => h.abs))}) over ${hist.length} matches on this device.`));
  }

  const st = g.pl.stats;
  $('#over .stats').innerHTML = '';
  for (const [k, v] of [['Enemy units destroyed', st.kills], ['Units lost', st.lost], ['Masts captured', st.towersTaken], ['Crates picked up', st.crates], ['Buildings captured', st.captures], ['Commander powers used', `${st.powers} (${Math.floor(st.cpEarned)}★ earned)`], ['Supply earned', Math.floor(st.supplyEarned)], ['Orders given', st.cmds]] as [string, any][]) {
    const row = el('div'); row.append(el('span', '', k), el('b', '', String(v))); $('#over .stats').appendChild(row);
  }
  missionOver(g, me.absGrade);
  // a match against the computer goes on the account's own list for those; out with no ally left standing is a loss already
  const acct = online.friends?.acct;
  if (acct && !match && !g.mission && g.level !== 'passive' && aiCounted !== g && (g.over || !w.players.some(p => p.id !== g.me && p.alive && w.teams[p.id] === w.teams[g.me]))) { aiCounted = g; acct.aiDone((g.setup.sides?.[g.me] || 'us') as Side, win, me.minutes * 60); }
  const run = g.mission as MissionRun | null, stats = online.friends?.count; // the match statistics, if the player is counted
  if (match ? g.over : run || g.over || !w.players.some(p => p.id !== g.me && p.alive && w.teams[p.id] === w.teams[g.me])) stats?.end(g, run ? run.won : win, !!match);
  if (acct && win && g.over) { const t = acct.hint(); if (t) box.appendChild(el('p', 'ai-line', t)); }
  if (g.over) online.friends?.recs.finish(g);
  show('#over');
}

// ---------- Campaigns (campaigns.ts): campaign and mission list, briefing, objective panel, end of a mission ----------
let briefing: MissionDef | null = null;
let briefSide: Side = 'us'; // who you play, where a mission lets you choose
function setCamp(c: Campaign) { if (c !== camp) { camp = c; store('brinkline.campaign', c.key); } }
/** what to say when nothing in the campaign can be started */
const noNext = () => (finished(camp) ? 'every mission done · pick one to replay' : owned(camp) ? shut(camp.missions[0]) : `the rest comes with the ${camp.pack}`);
function openTraining() {
  const p = loadProgress(), list = $('#t-list'), tabs = $('#t-camps'); list.innerHTML = ''; tabs.innerHTML = '';
  document.querySelectorAll<HTMLElement>('.segt').forEach(b => b.classList.toggle('on', b.dataset.d === trainDiff));
  for (const c of CAMPAIGNS) {
    const b = el('button', 'mb tcamp' + (c === camp ? ' on' : '')); b.dataset.camp = c.key; b.setAttribute('aria-pressed', String(c === camp));
    b.append(el('b', '', `${owned(c) ? '' : '🔒 '}${c.name}`), el('small', '', finished(c, p) ? 'All done' : `${c.side ? SIDES[c.side].short : 'Finale'} · ${doneIn(c, p)}/${c.missions.length}`));
    b.addEventListener('click', () => { setCamp(c); openTraining(); const t = $(`.tcamp[data-camp=${c.key}]`); menuIdx = Math.max(0, menuButtons().indexOf(t)); focusMenu(); });
    tabs.appendChild(b);
  }
  let first: HTMLElement | null = null;
  for (const m of camp.missions) {
    const why = shut(m, p), best = p.done[m.id], pack = why.startsWith('Part of');
    const b = el('button', 'mb tcard' + (best ? ' done' : '')) as HTMLButtonElement;
    b.append(el('span', 'tn', `Mission ${m.num} · ${m.mapName}`), el('b', '', m.title), el('small', '', m.teaches),
      el('span', 'ts', why ? (pack ? '🔒 ' : '') + why : best ? `Done · best grade ${best}` : `${!owned(camp) ? 'Free to play · about' : 'About'} ${m.minutes} minutes`));
    b.disabled = !!why; b.dataset.mission = m.id;
    b.addEventListener('click', () => openBrief(m, true));
    list.appendChild(b);
    if (!why && !best && !first) first = b;
  }
  const item = STORE.find(i => i.name === camp.pack), note = $('#t-pack');
  note.hidden = !item || owned(camp);
  if (item) setText(note, `The ${item.name} is ${item.price} and not on sale yet.${camp.free ? ` Its first mission is free to play now.` : ''}`);
  setText($('#t-title'), camp.name);
  setText($('#t-sub'), `${camp.who} · ${doneIn(camp, p)} of ${camp.missions.length} missions done${camp.title ? (finished(camp, p) ? ` · title earned: ${camp.title}` : ` · finish it for the title ${camp.title}`) : ''}`);
  show('#training');
  if (first) { menuIdx = Math.max(0, menuButtons().indexOf(first)); focusMenu(); }
}
function closeTraining() { setMode('training'); show('#start'); menuIdx = Math.max(0, menuButtons().indexOf($('#t-all'))); focusMenu(); }
// the mission START plays from the Campaign tab: the first open one not yet won
function nextTraining(): MissionDef | null { return upNext(camp); }
let briefFromList = false; // Back from a briefing: to the mission list, or to the Campaign tab
function openBrief(m: MissionDef, fromList = false) {
  const c = campaignOf(m); setCamp(c);
  briefing = m; briefFromList = fromList;
  setText($('#br-kicker'), `${c.name} · Mission ${m.num} of ${c.missions.length} · ${m.mapName}`); setText($('#br-title'), m.title); setText($('#br-from'), m.from || 'Major Ines Varga, Camp Kestrel');
  const txt = $('#br-text'); txt.innerHTML = ''; for (const para of m.brief) txt.appendChild(el('p', '', para));
  const goals = $('#br-goals'); goals.innerHTML = ''; for (const gl of m.goals) goals.appendChild(el('li', '', gl));
  const sides = sidesFor(m), row = $('#br-sides'); if (m.anySide && !sides.includes(briefSide)) briefSide = sides[0];
  $('#br-sidebox').hidden = !m.anySide; row.innerHTML = '';
  if (m.anySide) for (const s of sides) {
    const b = el('button', 'mb' + (s === briefSide ? ' on' : ''), SIDES[s].short); b.dataset.side = s;
    b.addEventListener('click', () => { briefSide = s; row.querySelectorAll<HTMLElement>('button').forEach(x => x.classList.toggle('on', x === b)); }); row.appendChild(b);
  }
  const pw = powerNames(m.newPowers, sides[0]), ul = $('#br-powers'); ul.innerHTML = ''; for (const n of pw) ul.appendChild(el('li', '', n));
  $('#br-pw').hidden = !pw.length;
  setText($('#br-meta'), `${DIFF_NAMES[trainDiff]} · about ${m.minutes} minutes · Tier ${m.maxTier} is the highest you can reach`);
  show('#brief');
}
function startMission(m: MissionDef) {
  const prevMode = guessMode();
  lastMission = m;
  const g = new Game(missionSetup(m, trainDiff, (Date.now() & 0xffff) + 1, m.anySide ? briefSide : undefined));
  g.mode = prevMode;
  const run = new MissionRun(m, trainDiff, g); g.mission = run; run.begin();
  useGame(g, null);
}
function again() { if (lastMission) startMission(lastMission); else start(lastLevel); }
$('#t-all').addEventListener('click', openTraining);
$('#t-next').addEventListener('click', () => { const m = nextTraining(); if (m) openBrief(m); else openTraining(); });
$('#t-diffc').addEventListener('click', () => { trainDiff = TDIFFS[(TDIFFS.indexOf(trainDiff) + 1) % TDIFFS.length] as Diff; store('brinkline.traindiff', trainDiff); document.querySelectorAll<HTMLElement>('.segt').forEach(x => x.classList.toggle('on', x.dataset.d === trainDiff)); startLabels(); });
$('#t-back').addEventListener('click', closeTraining);
document.querySelectorAll<HTMLElement>('.segt').forEach(b => b.addEventListener('click', () => { trainDiff = b.dataset.d as Diff; store('brinkline.traindiff', trainDiff); document.querySelectorAll<HTMLElement>('.segt').forEach(x => x.classList.toggle('on', x === b)); }));
$('#br-start').addEventListener('click', () => { if (briefing) startMission(briefing); });
$('#br-back').addEventListener('click', () => { if (briefFromList) openTraining(); else closeTraining(); });
$('#b-next').addEventListener('click', () => { const n = lastMission && nextMission(lastMission); if (n) openBrief(n); });
$('#b-trainmenu').addEventListener('click', () => { useGame(null, null); openTraining(); });
// the objective panel: finished goals struck through, the current one with its progress
let objKey = '';
function objectives(g: Game) {
  const run = g.mission as MissionRun | null, box = $('#obj');
  box.classList.toggle('show', !!run); document.body.classList.toggle('has-obj', !!run);
  if (!run) return;
  const every = run.lines(), lines = run.def.stages.length > 5 ? every.slice(-2) : every, clock = run.clock(), key = JSON.stringify(lines) + clock;
  if (key !== objKey) {
    objKey = key; setText($('#obj-t'), `Mission ${run.def.num} · ${run.def.title}${clock ? ' · ' + clock : ''}`);
    const ul = $('#obj-l'); ul.innerHTML = '';
    lines.forEach((l, i) => { const li = el('li', l.done ? 'done' : i === lines.length - 1 ? 'cur' : '', l.text); if (l.status) li.appendChild(el('i', '', l.status)); ul.appendChild(li); });
  }
  const top = Math.ceil($('#top').getBoundingClientRect().bottom) + 4;
  if (box.style.top !== top + 'px') box.style.top = top + 'px';
  document.body.style.setProperty('--sbb', top + box.offsetHeight + 6 + 'px');
}
// the end screen of a mission: its own title, the leader's debrief, Next mission, progress saved
function missionOver(g: Game, gradeNow: string) {
  const run = g.mission as MissionRun | null;
  $('#b-trainmenu').hidden = !run; $('#b-next').hidden = true;
  setText($('#b-again'), run ? (run.won ? 'Play it again' : 'Retry mission') : 'Play again');
  const db = $('#over .debrief'); db.hidden = !run || !run.won;
  if (!run) return;
  const c = campaignOf(run.def), before = finished(c);
  if (run.won) { saveWin(run.def.id, gradeNow); online.friends?.acct.missions(); setText(db, `${(run.def.from || 'Major Varga').split(',')[0]}: "${run.def.debrief}"`); }
  const next = run.won ? nextMission(run.def) : null; $('#b-next').hidden = !next; // the next one opens with this win
  const whole = run.won && !!c.title && !before && finished(c); // that was the last one
  setText($('#over h2'), whole ? 'Campaign complete' : run.won ? 'Mission complete' : 'Mission failed');
  if (whole) db.append(el('b', 'title', `Title earned: ${c.title}`));
  if (run.won && !next && !owned(c)) db.append(el('span', 'title', `The rest of ${c.name} comes with the ${c.pack}, which is not on sale yet.`));
}

// ---------- radial menu (DOM, so touch, mouse and pad all use the same element) ----------
let radialKey: any = null;
// the first three matches on this device, counted once a match
let newbieOf: Game | null = null, newbieIs = false;
function newbie(g: Game) {
  if (g.replay) return false;
  if (newbieOf !== g) { newbieOf = g; let n = 0; try { n = +(localStorage.getItem('brinkline.matches') || 0) || 0; } catch { /* private mode */ } newbieIs = n < 3; if (newbieIs) store('brinkline.matches', String(n + 1)); }
  return newbieIs;
}
// until someone has opened the powers wheel on this device, each match says once that a first power is ready (missions have their own tips)
let tipOf: Game | null = null;
function powerTip(g: Game) {
  if (g.radial?.title === POWERS_TITLE) { if (recall('brinkline.powersknown', '', ['1']) !== '1') store('brinkline.powersknown', '1'); return; }
  if (tipOf === g || g.mission || g.over || !g.pl.alive) return;
  const k = g.pl.loadout.find(q => g.powerReady(q)); if (!k) return;
  tipOf = g; if (recall('brinkline.powersknown', '', ['1']) === '1') return;
  g.toast(`${g.power(k).name} is ready. ${g.mode === 'touch' ? 'Tap ★ Powers' : g.mode === 'gamepad' ? 'Press LT for your powers' : 'Press T for your powers'}`);
}
// The wheel. Position and highlight are drawn every frame, so it follows the stick, finger and mouse without lag;
// prices, badges and progress bars change slowly and are refreshed with the rest of the HUD (full = true).
// Touch: press an option, slide to another if you like, lift to choose; lift outside to change your mind.
let wheelPress: { i: number; at: number } | null = null, wheelAng = 0, wheelAt = '', wheelRoom = '';
function drawRadial(g: Game, full: boolean) {
  const el = $('#radial');
  const r = g.radial;
  if (!r) { if (radialKey) { el.innerHTML = ''; el.classList.remove('show'); document.body.classList.remove('wheel-wide'); radialKey = null; wheelPress = null; } return; }
  const n = r.items.length;
  const W = g.view.w, H = g.view.h;
  const tv = document.body.classList.contains('tv');
  // the powers wheel has room for a line on what each option does; tw, th: the size of an option (set here, used in index.html)
  const tall = H > W, tw = tv ? 200 : tall ? 104 : H < 500 ? 138 : 154, th = tv ? 96 : tall ? (H < 700 ? 64 : 76) : H < 500 ? 60 : 74, room0 = H - hudTop - (tall ? 100 : 8); // (upright: with space under it for the words)
  const R = r.wide ? Math.max(90, Math.min(tv ? 218 : tall ? 190 : 168, (room0 - th - 8) / 2)) : Math.max(70, Math.min(tv ? 160 : 118, (Math.min(W, H) - 90) / 2 - (tv ? 44 : 34)));
  const Rx = r.wide ? Math.min(tv ? 325 : 250, (W - tw) / 2 - 8) : (W > H * 1.3 ? R * 1.25 : R) * (n > 8 && W > H * 1.3 ? 1.18 : 1); // wide screens: an oval ring, so the top and bottom options don't overlap; ten options need a wider one
  if (radialKey !== r) {
    full = true; wheelPress = null; wheelAt = ''; wheelAng = (r.hi / n) * 360; radialKey = r; el.innerHTML = ''; el.classList.add('show'); el.classList.toggle('wide', !!r.wide); el.style.setProperty('--tw', tw + 'px'); el.style.setProperty('--th', th + 'px');
    const centre = document.createElement('div'); centre.className = 'rc';
    const title = document.createElement('b'); title.textContent = r.title; centre.appendChild(title);
    if (r.wide) { const have = document.createElement('b'); have.className = 'cs'; centre.appendChild(have); }
    if (newbie(g)) { const hint = document.createElement('small'); hint.textContent = g.mode === 'gamepad' ? 'Stick to aim · A pick · B back' : g.mode === 'mouse' ? 'Click or press 1-' + n : 'Tap one · hold to read'; centre.appendChild(hint); }
    const ptr = document.createElement('i'); ptr.className = 'rp'; centre.appendChild(ptr);
    el.appendChild(centre);
    r.items.forEach((it, i) => {
      const b = document.createElement('button'); b.className = 'ri' + (it.red ? ' red' : '');
      const a = (i / n) * Math.PI * 2;
      const x = Math.sin(a) * Rx, y = -Math.cos(a) * R;
      b.style.left = `${x}px`; b.style.top = `${y}px`; b.style.setProperty('--ix', `${-x * 0.45}px`); b.style.setProperty('--iy', `${-y * 0.45}px`); // slides out from the middle
      const l = document.createElement('span'); l.className = 'l'; l.textContent = it.label;
      const s = document.createElement('span'); s.className = 's';
      const bd = document.createElement('i'); bd.className = 'bd';
      const pr = document.createElement('u'); pr.className = 'pr';
      const k = document.createElement('em'); k.textContent = String(i + 1);
      b.append(l, s, bd, pr, k);
      if (it.does) { const d = document.createElement('span'); d.className = 'd'; d.textContent = it.does; l.after(d); }
      const pick = (j: number) => { if (g.radial === r) g.act({ a: 'radialPick', index: j }); };
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (e.pointerType === 'mouse') pick(i); else { wheelPress = { i, at: performance.now() }; r.hi = i; } });
      b.addEventListener('pointermove', e => {
        if (!wheelPress || e.pointerType === 'mouse') return;
        const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('.ri'), j = o ? [...el.querySelectorAll('.ri')].indexOf(o) : -1;
        if (j !== wheelPress.i) { wheelPress = { i: j, at: wheelPress.at }; if (j >= 0) r.hi = j; }
      });
      b.addEventListener('pointerup', () => { const p = wheelPress; wheelPress = null; if (p && p.i >= 0) pick(p.i); });
      b.addEventListener('pointercancel', () => { wheelPress = null; });
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && g.radial === r) r.hi = i; });
      el.appendChild(b);
    });
    // tapping the dim backdrop closes it
  }
  // anchor: screen centre for the pad, otherwise near the thing that opened it
  let cx = W / 2, cy = H / 2;
  if (g.mode !== 'gamepad') { const s = g.w2s(r.wx, r.wy); cx = s.x; cy = s.y; }
  if (r.wide) { cx = W / 2; cy = H / 2; }
  const m = r.wide ? R + th / 2 : R + (tv ? 60 : 46), mx = r.wide ? Rx + tw / 2 : Rx + (tv ? 60 : 46);
  cx = Math.max(mx, Math.min(W - mx, cx)); cy = r.wide ? Math.max(hudTop + 6 + m, tall ? Math.min(cy, H - 100 - m) : cy) : Math.max(m + 30, Math.min(H - m + 10, cy));
  const at = `translate3d(${Math.round(cx * 2) / 2}px,${Math.round(cy * 2) / 2}px,0)`; if (at !== wheelAt) { wheelAt = at; el.style.transform = at; }
  const btns = el.querySelectorAll<HTMLButtonElement>('.ri'), lit = g.mode !== 'touch' || (!!wheelPress && wheelPress.i >= 0);
  btns.forEach((b, i) => b.classList.toggle('hi', lit && i === r.hi));
  const ptr = el.querySelector<HTMLElement>('.rp');
  if (ptr) { // the pointer on the middle disc turns the short way round to the chosen option
    const a = (r.hi / n) * Math.PI * 2, want = Math.atan2(Math.sin(a) * Rx, Math.cos(a) * R) * 180 / Math.PI;
    wheelAng += ((want - wheelAng) % 360 + 540) % 360 - 180;
    const t = `rotate(${wheelAng.toFixed(1)}deg)`; if (ptr.style.transform !== t) ptr.style.transform = t; ptr.classList.toggle('on', lit);
  }
  if (!full) return;
  // phone: the info line and messages move into the free space beside the ring instead of under it
  const fl = Math.max(0, cx - mx), fr = Math.max(0, W - cx - mx), fw = Math.max(fl, fr) - 12;
  const bs = document.body.style;
  const z = ({ large: 1.2, xl: 1.4 } as Record<string, number>)[document.body.dataset.ui || ''] || 1; // the info line and messages are zoomed by the interface size (index.html): undo it, or they land off screen
  const room = `${fw >= 160}${Math.round(fl)},${Math.round(fr)},${z}`; // (only when it changes: these restyle the whole page)
  if (r.wide) { // the words for the chosen power: right under the wheel, or on a phone held sideways in the middle of it
    const low = Math.max(...r.items.map((_, i) => -Math.cos(i / n * Math.PI * 2))) * R + th / 2;
    const flat = !tall && H < 500; bs.setProperty('--wy', (flat ? cy : cy + low + 14) / z + 'px'); document.body.classList.toggle('wheel-flat', flat);
    setText(el.querySelector('.cs') as HTMLElement, `${Math.floor(g.pl.cp)} ★`);
  }
  document.body.classList.toggle('wheel-wide', !!r.wide);
  if (room === wheelRoom) { /* same */ }
  else if (fw >= 160) { bs.setProperty('--fx', (fr >= fl ? W - fr / 2 - 6 : fl / 2 + 6) / z + 'px'); bs.setProperty('--fw', fw / z + 'px'); }
  else { bs.removeProperty('--fx'); bs.removeProperty('--fw'); }
  wheelRoom = room;
  r.items.forEach((it: RItem, i) => {
    const b = btns[i]; if (!b) return;
    b.classList.toggle('off', !it.enabled());
    setText(b.querySelector('.s') as HTMLElement, it.sub || '');
    setText(b.querySelector('.bd') as HTMLElement, it.badge ? it.badge() : '');
    const p = it.progress ? it.progress() : 0;
    (b.querySelector('.pr') as HTMLElement).style.width = p > 0 ? `${Math.min(100, p * 100)}%` : '0';
  });
}

$('#radial-back').addEventListener('pointerdown', e => { e.preventDefault(); game?.closeRadial(); });

// ---------- loop ----------
let acc = 0, last = performance.now(), fps = 60, hudT = 0, sndT = 0;
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  fps = fps * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
  input.update(dt);
  const g = game;
  updateMusic(dt, g ? 'match' : 'menu');
  sndT -= dt;
  if (sndT <= 0) { sndT = 0.5; const s = soundStatus(); document.querySelectorAll<HTMLElement>('.snd-status').forEach(e => { if (e.textContent !== s.text) e.textContent = s.text; e.classList.toggle('bad', s.bad); }); }
  if (g) {
    let part = 0;
    if (g.replay) part = watch.advance(dt);
    else if (match) {
      // online: the match never pauses; menus open on top while the simulation keeps pace with everyone
      if (!g.over) {
        acc += dt;
        let steps = 0, stalled = false;
        g.session.pump();
        while (acc >= 1 / g.hz && steps < 8) { if (!g.tick()) { stalled = true; break; } acc -= 1 / g.hz; steps++; }
        if (stalled) { acc = Math.min(acc, 2 / g.hz); stallFor += dt; }
        else {
          stallFor = 0;
          // behind the others (frames already waiting): run one extra tick per frame to catch up
          if (g.session.lead() > g.session.online!.delay + 2) g.tick();
        }
      }
    } else if (!g.paused && !g.over && !openOverlay()) {
      acc += dt;
      let steps = 0;
      while (acc >= 1 / g.hz && steps++ < 8) { g.tick(); acc -= 1 / g.hz; }
    }
    for (const f of g.fx) f.life -= dt * 60;
    g.fx = g.fx.filter(f => f.life > 0);
    if (g.steering()) { const p = g.mode === 'gamepad' ? { x: g.view.w / 2, y: g.view.h / 2 } : g.mode === 'mouse' ? input.hover : input.steerPt; if (p) g.steer(g.s2w(p.x, p.y)); }
    render(ctx, g, g.replay ? part : Math.min(1, acc * g.hz), { box: input.box, paintR: input.paintR, cursor: g.mode === 'gamepad' && !g.radial, aim: g.targetMode?.power || g.targetMode?.super || g.targetMode?.bunker ? (g.mode === 'gamepad' ? g.s2w(g.view.w / 2, g.view.h / 2) : g.mode === 'mouse' && input.hover ? g.s2w(input.hover.x, input.hover.y) : null) : null }, dpr);
    hudT -= dt;
    if (hudT <= 0) { hud(); renderMinimap(mctx, g, mini.width / dpr, mini.height / dpr, dpr); hudT = 1 / 20; }
    if (debug) { ctx.fillStyle = '#fff'; ctx.font = '12px monospace'; ctx.fillText(`tick ${g.world.tick}  hash ${g.world.hash().toString(16)}  fps ${fps.toFixed(0)}  ents ${g.world.ents.size}`, 10, g.view.h - 10); }
    drawRadial(g, false);
    $('#radial-back').classList.toggle('show', !!g.radial && g.mode !== 'gamepad');
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#14170f'; ctx.fillRect(0, 0, cv.width, cv.height);
  }
  requestAnimationFrame(frame);
}
// ---------- the player agreement, the privacy page and the choice about statistics (consent.ts) ----------
let docFrom = { screen: '#start', sheet: false, btn: null as HTMLElement | null };
function openDoc(btn: HTMLElement) {
  docFrom = { screen: '#' + openOverlay()!.id, sheet: !!btn.closest('.sh.show'), btn };
  document.querySelectorAll<HTMLElement>('#doc article').forEach(a => { a.hidden = a.dataset.text !== btn.dataset.doc; });
  show('#doc'); $('#doc .panel').scrollTop = 0;
}
function closeDoc() {
  show(docFrom.screen); if (docFrom.sheet) openSheet('settings', sheetFrom || undefined);
  const i = menuButtons().indexOf(docFrom.btn!); if (i >= 0) { menuIdx = i; focusMenu(); }
}
document.querySelectorAll<HTMLElement>('[data-doc]').forEach(b => b.addEventListener('click', () => openDoc(b)));
$('#b-doc-back').addEventListener('click', closeDoc);
let wantStats = false; // a new player is only counted after saying yes
document.querySelectorAll<HTMLElement>('[data-stats]').forEach(b => b.addEventListener('click', () => { wantStats = b.dataset.stats === 'yes'; statsChoice(); }));
function statsChoice() { document.querySelectorAll<HTMLElement>('[data-stats]').forEach(b => { const on = (b.dataset.stats === 'yes') === wantStats; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }
statsChoice();
$('#b-accept').addEventListener('click', () => { accept(wantStats); refreshDropdowns(); show('#start'); });
for (const [id, yes] of [['#b-nt-yes', true], ['#b-nt-no', false]] as const) $(id).addEventListener('click', () => { tell(yes); refreshDropdowns(); show('#start'); });
refreshDropdowns();
// ---------- may matches be recorded? (rec-ui.ts) ----------
function recNote() {
  const r = online.friends?.recs;
  setText($('#rec-note'), !r?.known ? 'Your answer shows here once the game is connected.' : !r.on ? 'No matches are being recorded at the moment.' : r.yes ? `You are in ${r.n} recording${r.n === 1 ? '' : 's'}. No deletes them.` : 'Your matches are not recorded.');
}
if (online.friends) online.friends.recs.onState = () => { recNote(); refreshDropdowns(); if (openOverlay()?.id === 'start' && !openOverlay()!.querySelector('.sh.show') && online.friends!.recs.mustAsk()) show('#start'); };
recNote();
for (const [id, yes] of [['#b-rec-no', false], ['#b-rec-yes', true]] as const) $(id).addEventListener('click', () => { online.friends?.recs.answer(yes); refreshDropdowns(); show('#start'); });
const watch = new Watch(relayUrl(location.search).replace(/^ws/, 'http').replace(/\/+$/, ''), g => { useGame(g, null); }, (t, b) => { setText($('#msg h2'), t); setText($('#msg-text'), b); show('#msg'); });

// first screen: one press (A, tap, click or key) that also lets the browser start sound
$('#b-press').addEventListener('click', () => { unlock(); show('#start'); });
if (viewer) watch.open(); else show('#press');
requestAnimationFrame(frame);
(window as any).__game = () => game; // for automated tests
(window as any).__view = VIEW;
(window as any).__fog = FOG;
(window as any).__music = musicDebug;
(window as any).__forceMedia = forceMedia;
