// Makes robot-voice PLACEHOLDER recordings for every line in src/voice-lines.ts, so the voice system
// can be tested before the real Suno / ElevenLabs recordings exist. Real files simply replace these
// (same names in audio/voice/). Needs espeak-ng and ffmpeg.
//   npm run voices            -> only makes files that are missing
//   npm run voices -- --all   -> remakes every file (overwrites real recordings, careful)
import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, rmSync } from 'fs';
import { VOICE_LINES, voiceFile, VoiceEvent } from '../src/voice-lines';

// espeak voice, pitch (0-99), speed (words/min), and an ffmpeg filter for the character
const RADIO = 'highpass=f=320,lowpass=f=3300,acompressor=threshold=-20dB:ratio=4';
const CAST: Record<string, { v: string; p: number; s: number; fx?: string }> = {
  rifle: { v: 'en-us+m3', p: 38, s: 165 },
  rocket: { v: 'en-us+f4', p: 62, s: 185 },
  engineer: { v: 'en-gb+m7', p: 45, s: 150 },
  sniper: { v: 'en-gb+f2', p: 40, s: 135, fx: 'volume=0.8' },
  scout: { v: 'en-us+m1', p: 65, s: 200, fx: RADIO },
  apc: { v: 'en-gb+f3', p: 48, s: 160, fx: RADIO },
  tank: { v: 'en-us+m2', p: 25, s: 150, fx: RADIO },
  artillery: { v: 'en-gb-x-rp+m4', p: 32, s: 135, fx: RADIO },
  gunship: { v: 'en-us+f5', p: 50, s: 170, fx: RADIO },
  warden: { v: 'en-us+m6', p: 10, s: 120, fx: 'asetrate=22050*0.85,aresample=22050,flanger=delay=2:depth=2,aecho=0.8:0.6:30:0.3' },
  carrier: { v: 'en-gb+f1', p: 35, s: 140, fx: 'aecho=0.8:0.7:60|120:0.35|0.2' },
};

const all = process.argv.includes('--all');
const dir = 'audio/voice', tmp = '/tmp/brinkline-voice.wav';
mkdirSync(dir, { recursive: true });
let made = 0, kept = 0;
for (const [unit, events] of Object.entries(VOICE_LINES)) {
  const c = CAST[unit]; if (!c) continue; // the alien races have their own recordings
  for (const [ev, lines] of Object.entries(events) as [VoiceEvent, string[]][]) {
    lines.forEach((text, i) => {
      const out = `${dir}/${voiceFile(unit, ev, i + 1)}`;
      if (existsSync(out) && !all) { kept++; return; }
      execFileSync('espeak-ng', ['-v', c.v, '-p', String(c.p), '-s', String(c.s), '-w', tmp, text.replace(/\.\.\./g, ',')]);
      // character filter, trim silence at both ends (reverse trick), 30 ms lead-in, short fade out, level to about -18 LUFS
      const trim = 'silenceremove=start_periods=1:start_threshold=-50dB';
      const af = [c.fx, trim, 'areverse', trim, 'afade=t=in:d=0.04', 'areverse', 'adelay=30', 'loudnorm=I=-18:TP=-1.5'].filter(Boolean).join(',');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-af', af,
        '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '64k', out]);
      made++;
    });
  }
}
rmSync(tmp, { force: true });
console.log(`voice placeholders: ${made} made, ${kept} already there (kept)`);
