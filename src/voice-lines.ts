// Unit voice lines (original script, see the "Brinkline unit voices plan").
// Files: audio/voice/<unit>_<event>_<n>.m4a, n from 1. The text is used for subtitles and by
// tools/voice-placeholders.ts to make the robot placeholder recordings.
export type VoiceEvent = 'select' | 'move' | 'attack' | 'hurt' | 'click' | 'load' | 'unload';

export const VOICE_LINES: Record<string, Partial<Record<VoiceEvent, string[]>>> = {
  rifle: {
    select: ['Rifles ready.', 'Squad here.', 'On you, Commander.', 'Boots on the line.', 'Say the word.'],
    move: ['Moving up.', 'On our way.', 'Double time.', 'Covering ground.'],
    attack: ["Light 'em up!", 'Weapons free!', 'Engaging!'],
    hurt: ['Taking fire, need cover!'],
    click: ["We've been standing here since breakfast."],
  },
  rocket: {
    select: ['Rockets loaded!', 'Point me at something big.', 'Tubes hot.', 'Rocket team!', 'Ready to make noise.'],
    move: ['Hauling the tubes.', 'Repositioning.', 'Moving, moving.', 'Going!'],
    attack: ['Fire in the hole!', 'Rocket away!', 'Make it burn!'],
    hurt: ['Too close, too close!'],
    click: ["These rockets aren't light, you know."],
  },
  engineer: {
    select: ['Tools out.', 'Engineer here.', 'What needs fixing?', 'Got my kit.', 'Ready to tinker.'],
    move: ['Heading over.', 'On my way with the kit.', 'Walking, not running.', 'Got it.'],
    attack: ["I'm not a fighter!", "Fine, I'll try.", 'Hitting it with a wrench.'],
    hurt: ["Hey, I'm unarmed here!"],
    click: ['Measure twice, click once.'],
  },
  sniper: {
    select: ['Sniper.', 'Watching.', 'In position.', 'Quiet now.', "Scope's clear."],
    move: ['Relocating.', 'Moving quiet.', 'Finding a perch.', 'Shifting.'],
    attack: ['One shot.', 'Target marked.', 'Breathe out.'],
    hurt: ['Spotted, moving!'],
    click: ["You're spoiling my aim."],
  },
  scout: {
    select: ['Scout, ready to roll!', 'Keys in!', 'Fastest wheels on the line.', 'Yo!', "Let's ride."],
    move: ['Floor it!', 'On it!', 'Zooming!', 'Eating dust!'],
    attack: ['Drive-by!', 'Hit and run!', 'Peppering them!'],
    hurt: ["They're on my tail!"],
    click: ['Can I go fast now? Please?'],
  },
  apc: {
    select: ['APC, doors open.', 'Room for three.', 'All aboard.', 'Transport ready.', 'Buckle up.'],
    move: ['Rolling out.', 'Moving the bus.', 'Smooth ride ahead.', 'Heading out.'],
    attack: ['Gunner, open up!', 'Covering fire!', 'Keep their heads down!'],
    hurt: ["Armour's holding, barely!"],
    click: ["No, you can't drive."],
    load: ['Everybody in.'],
    unload: ['Everybody out.'],
  },
  tank: {
    select: ['Tank crew, standing by.', 'Armour ready.', 'Heavy metal here.', 'Main gun loaded.', "Let's crush something."],
    move: ['Treads turning.', 'Advancing.', 'Rolling forward.', 'Making tracks.'],
    attack: ['Main gun, fire!', 'Hammer them!', 'Target locked, firing!'],
    hurt: ['Hull hit, keep going!'],
    click: ["Engine's warm, Commander. Are we going or not?"],
  },
  artillery: {
    select: ['Battery ready.', 'Guns calibrated.', 'Artillery standing by.', 'Awaiting coordinates.', 'Range table loaded.'],
    move: ['Relocating the battery.', 'Limbering up.', 'Moving guns.', 'Repositioning, slowly.'],
    attack: ['Coordinates received. Firing.', 'Shells out.', 'Splash incoming.'],
    hurt: ["Enemy too close, we can't aim!"],
    click: ['Sixteen point four degrees... sorry, what?'],
  },
  gunship: {
    select: ['Gunship on station.', 'Rotors up.', 'Eyes in the sky.', 'Pilot here, go ahead.', 'Airborne.'],
    move: ['Vectoring.', 'Heading in.', 'Copy, en route.', 'Changing course.'],
    attack: ['Guns hot!', 'Strafing run!', 'Rolling in!'],
    hurt: ['Taking hits, pulling up!'],
    click: ["Fuel's not free, Commander."],
  },
  warden: {
    select: ['The Warden stands.', 'Warden online.', 'I am the line.', 'Command me.', 'Unbreakable.'],
    move: ['Advancing.', 'The ground shakes.', 'I go.', 'Forward.'],
    attack: ['Crush them.', 'Overwhelm.', 'None will pass.'],
    hurt: ['Scratches. Nothing more.'],
    click: ['Patience, Commander. I am very large.'],
  },
  carrier: {
    select: ['Carrier, at your command.', 'The fleet answers.', 'Bridge to Commander.', 'All decks ready.', 'Carrier holding altitude.'],
    move: ['Setting course.', 'All ahead, slow.', 'Turning the ship.', 'Course laid in.'],
    attack: ['Launch missiles!', 'All batteries, fire!', 'Drones out!'],
    hurt: ['Hull breach, drones to repair!'],
    click: ['This is a carrier, not a taxi.'],
  },
};

export const voiceFile = (unit: string, ev: VoiceEvent, n: number) => `${unit}_${ev}_${n}.m4a`;
