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

// The Drift. Files: audio/voice/<clan>/, or audio/voice/shared/ for the units that sound the same in every clan (SHARED).
// Hounds have no words, so no subtitles. CLAN_LINES: where one clan says something else than the text above.
Object.assign(VOICE_LINES, {
  trooper: { select: ["We shimmer.", "The light holds.", "We are awake.", "Ask, small voice.", "The veil is whole."], move: ["We drift.", "The path bends.", "Between the grains.", "We are already there."], attack: ["Unmake them.", "Dim their fires.", "Let the light bite."], hurt: ["The veil thins!"], click: ["You tap, and tap. Is it a language?"] },
  piercer: { select: ["We see their seams.", "Metal is soft.", "Every shell has a door.", "We are sharpened.", "Show us the thick ones."], move: ["The angle shifts.", "We turn the edge.", "Closer to the crack.", "We slide."], attack: ["Open the shell.", "Through, and through.", "Split it."], hurt: ["We are cracking!"], click: ["Your own shell is very thin."] },
  skiff: { select: ["The wind listens.", "We skim.", "We have seen the far side.", "Light, and lighter.", "What shall we find?"], move: ["Over water, over stone.", "The edge calls.", "We outrun the echo.", "Faster than the dust."], attack: ["Sting, and fade.", "Touch and gone.", "Prick them."], hurt: ["They see us!"], click: ["We were gone. You did not notice."] },
  binder: { select: ["What is broken?", "We mend.", "The threads are ready.", "Hold still.", "All things join."], move: ["The threads stretch.", "We follow the wound.", "Softly, over there.", "We come to close it."], attack: ["We do not cut. We bind.", "This is not our work.", "Tie their hands."], hurt: ["The thread frays!"], click: ["You are held together so badly."] },
  drifter: { select: ["The ground is not needed.", "We float above it.", "The weight is gone.", "The heavy light is ready.", "We hang here."], move: ["We glide.", "The tide carries us.", "No road. Never a road.", "We pour forward."], attack: ["Burn them, quietly.", "Press them flat.", "Pour the light."], hurt: ["The skin is torn!"], click: ["You built wheels. How brave."] },
  aegis: { select: ["Stand beneath us.", "The dome sleeps.", "Come under.", "We are the roof of the world.", "Nothing falls here."], move: ["The sky moves with us.", "Walk inside the circle.", "The shelter shifts.", "Stay close, little ones."], attack: ["We have no teeth. Only walls.", "We will not strike.", "Let them waste their fire."], hurt: ["The dome is drinking fire!"], click: ["It rains metal here. Is that usual?"] },
  manta: { select: ["The high ones hear you.", "We wear the sky.", "We circle.", "Your clouds are thin.", "We are above, always."], move: ["The current turns.", "We bank on nothing.", "Higher, then nearer.", "The air opens."], attack: ["Fall upon them.", "Let the shadow land.", "Sing them down."], hurt: ["The wing is burning!"], click: ["Your birds would not talk to us."] },
  needle: { select: ["One line of light.", "We are patient.", "The star is caged.", "Point, and it ends.", "We hold our breath."], move: ["We carry the star.", "Gently. It wakes easily.", "The line must move.", "We find the long view."], attack: ["Let the star speak.", "Draw the line.", "Nothing behind it remains."], hurt: ["Too near. Too near!"], click: ["Do not look into it. Truly."] },
  strider: { select: ["I was old before your sun.", "I wake.", "Speak, brief thing.", "I have slept on worse worlds.", "You may climb down now."], move: ["The ground remembers me.", "One step is enough.", "I come.", "Mountains have moved for less."], attack: ["Be small. Be gone.", "I end this.", "Kneel, or be under me."], hurt: ["You have scratched the old one."], click: ["I counted your stars while you decided."] },
  hound: { select: ['', '', ''], move: ['', ''], attack: ['', ''], hurt: [''] },
});
export const SHARED = ['hound', 'strider'];
export const CLAN_LINES: Record<string, Record<string, string>> = {
  elders: { trooper_select_4: "Speak, little one.", trooper_attack_1: "Send them to the dark.", piercer_select_1: "We know where armour breaks.", piercer_move_1: "We turn, slowly." },
};

export const voiceFile = (unit: string, ev: VoiceEvent, n: number) => `${unit}_${ev}_${n}.m4a`;
