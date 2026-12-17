// Every adjustable setting. The settings panel is built from this list.
// rand: [lo, hi] range used by the Randomise button (defaults to the full range).

// Bump when defaults change, so old saved settings are replaced.
export const SETTINGS_VERSION = 9;

// The essentials shown in the panel. Everything else lives under "Fine tuning".
export const SECTIONS = [
  { id: 'timing', title: 'Timing' },
  { id: 'transitions', title: 'Transition styles' },
  { id: 'idle', title: 'Idle animation' },
  { id: 'background', title: 'Background' },
  { id: 'look', title: 'Look' },
];
export const ADVANCED_SECTIONS = [
  { id: 'transitions', title: 'Transition details' },
  { id: 'idle', title: 'Idle details' },
  { id: 'image', title: 'Image' },
  { id: 'feed', title: 'Feed' },
  { id: 'performance', title: 'Performance' },
];

export const PARAMS = [
  // Timing
  { key: 'idleSeconds', basic: true, section: 'timing', label: 'Idle time', randomKey: 'idleRandom', randomLabel: 'Idle time: anything up to', type: 'duration', min: 5, max: 3600, def: 30,
    presets: [10, 30, 60, 120, 300, 900, 1800, 3600],
    hint: 'How long each image just breathes and drifts before it starts changing. Up to an hour.' },
  { key: 'idleRandom', basic: true, section: 'timing', label: 'Random', type: 'toggle', def: false, small: true,
    hint: 'Each image idles for a random time, anything up to the idle time above, so you never know when it will start to change.' },
  { key: 'morphSeconds', basic: true, section: 'timing', label: 'Change time', randomKey: 'morphRandom', randomLabel: 'Change time: anything up to', type: 'duration', min: 10, max: 3600, def: 45,
    presets: [20, 45, 90, 180, 600, 1800, 3600],
    hint: 'How long the slow change into the next image takes. Longer is dreamier. Up to an hour.' },
  { key: 'morphRandom', basic: true, section: 'timing', label: 'Random', type: 'toggle', def: false, small: true,
    hint: 'Each change takes a random time, anything up to the change time above.' },
  { key: 'morphBoost', section: 'timing', label: 'Idle motion during change', type: 'range', min: 0, max: 3, step: 0.05, def: 1.2,
    hint: 'How much the idle warping and colour movement swell up in the middle of a change, then settle again.', rand: [0.4, 2.2] },

  // Transition styles
  { key: 'transitionStyle', basic: true, section: 'transitions', label: 'How images change', type: 'choice', def: 'shape',
    choices: [
      ['shape', 'Shape morph', 'The picture warps while its shapes slide toward the matching shapes of the next image, which slowly surfaces through it.'],
      ['liquid', 'Liquid morph', 'Big swirling currents stir the old image into the new one, like paint being mixed.'],
      ['breathe', 'Breathing morph', 'Everything flows outward from the centre: the old image swells away while the new one grows in.'],
      ['mix', 'Mix it up', 'Picks one of the three at random for each change.'],
    ],
    hint: 'Every change uses one of these. Pick one, or Mix it up to rotate between them.' },
  { key: 'morphWarp', section: 'transitions', label: 'Warp during change', type: 'range', min: 0, max: 2, step: 0.05, def: 1,
    hint: 'How heavily the image warps in the middle of a change.', rand: [0.6, 1.6] },
  { key: 'shapePull', section: 'transitions', label: 'Shape pull', type: 'range', min: 0, max: 2, step: 0.05, def: 1,
    hint: 'How strongly shapes slide toward the matching shapes of the next image.' },
  { key: 'harmonize', section: 'transitions', label: 'Colour matching', type: 'range', min: 0, max: 1, step: 0.01, def: 0.8,
    hint: 'Blends the two images\u2019 colour palettes during a change so it never looks like a double exposure.' },
  { key: 'spread', section: 'transitions', label: 'Unevenness', type: 'range', min: 0, max: 1, step: 0.01, def: 0.45,
    hint: 'Low: the new image appears everywhere at once. High: some areas arrive earlier than others.' },

  // Idle animation
  { key: 'motion', basic: true, section: 'idle', label: 'Motion', type: 'range', min: 0, max: 1, step: 0.01, def: 0.32,
    hint: 'Overall strength of the idle animation: how much the image breathes, warps, crawls and shifts colour.', rand: [0.3, 0.8] },
  { key: 'speed', basic: true, section: 'idle', label: 'Speed', type: 'range', min: 0, max: 1, step: 0.01, def: 0.16,
    hint: 'How fast everything moves. Left is glacial, right is lively.', rand: [0.3, 0.7] },
  { key: 'breathOn', basic: true, section: 'idle', label: 'Breathing', type: 'toggle', def: true,
    hint: 'A slow swelling and relaxing, strongest in the middle of the image.' },
  { key: 'breathRate', section: 'idle', label: '  Breath length', type: 'range', min: 2, max: 30, step: 0.5, def: 7, unit: 's', group: 'breathOn',
    hint: 'Seconds per breath.' },
  { key: 'breathDepth', section: 'idle', label: '  Breath depth', type: 'range', min: 0, max: 1, step: 0.01, def: 0.6, group: 'breathOn',
    hint: 'How much it swells.', rand: [0.2, 0.7] },

  { key: 'flowOn', basic: true, section: 'idle', label: 'Flowing warp', type: 'toggle', def: true,
    hint: 'The image is gently pushed around by invisible currents: the “walls are moving” look.' },
  { key: 'flowStrength', section: 'idle', label: '  Strength', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, group: 'flowOn',
    hint: 'How far pixels get pushed.', rand: [0.15, 0.6] },
  { key: 'flowScale', basic: true, section: 'idle', label: 'Waviness', type: 'range', min: 0.3, max: 8, step: 0.1, def: 2, group: 'flowOn',
    hint: 'Low: a few big lazy waves. High: lots of small ripples across the screen.', rand: [0.8, 4] },
  { key: 'flowSpeed', section: 'idle', label: '  Speed', type: 'range', min: 0, max: 2, step: 0.01, def: 0.6, group: 'flowOn',
    hint: 'How fast the currents drift.', rand: [0.15, 0.8] },
  { key: 'flowDetail', section: 'idle', label: '  Detail', type: 'range', min: 1, max: 6, step: 1, def: 3, group: 'flowOn',
    hint: 'Layers of finer ripples on top of the big waves.', rand: [2, 5] },
  { key: 'flowSwirl', section: 'idle', label: '  Swirliness', type: 'range', min: 0, max: 2, step: 0.01, def: 1, group: 'flowOn',
    hint: 'Folds the currents into themselves so they curl and eddy instead of just waving.' },

  { key: 'crawlOn', basic: true, section: 'idle', label: 'Texture crawl', type: 'toggle', def: false,
    hint: 'Patterns slowly creep along the image’s own edges and textures, so surfaces look like they’re growing.' },
  { key: 'crawlStrength', section: 'idle', label: '  Strength', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5, group: 'crawlOn',
    hint: 'How much the textures move.', rand: [0.15, 0.7] },
  { key: 'crawlSpeed', section: 'idle', label: '  Speed', type: 'range', min: 0, max: 2, step: 0.01, def: 0.6, group: 'crawlOn',
    hint: 'How fast the crawling ripples travel.' },
  { key: 'crawlSwell', section: 'idle', label: '  Light swell', type: 'range', min: 0, max: 1, step: 0.01, def: 0.4, group: 'crawlOn',
    hint: 'Bright areas gently bulge outward and back.' },

  { key: 'driftOn', basic: true, section: 'idle', label: 'Colour drift', type: 'toggle', def: false,
    hint: 'Hues slowly cycle in bands, so shadows and highlights shift colour at different times.' },
  { key: 'driftAmount', section: 'idle', label: '  Amount', type: 'range', min: 0, max: 1, step: 0.01, def: 0.2, group: 'driftOn',
    hint: 'How far the colours shift.', rand: [0.1, 0.5] },
  { key: 'driftSpeed', section: 'idle', label: '  Speed', type: 'range', min: 0, max: 2, step: 0.01, def: 0.4, group: 'driftOn',
    hint: 'How fast the colour bands travel.' },
  { key: 'driftBands', section: 'idle', label: '  Bands', type: 'range', min: 0.2, max: 6, step: 0.1, def: 1, group: 'driftOn',
    hint: 'How many colour bands are spread across dark to light.' },

  { key: 'ripplesOn', basic: true, section: 'idle', label: 'Ripples', type: 'toggle', def: true,
    hint: 'Slow rings spread through the image from a few drifting points, like raindrops landing on a pond.' },
  { key: 'vortexOn', basic: true, section: 'idle', label: 'Vortex', type: 'toggle', def: true,
    hint: 'A soft whirlpool wanders around the picture, slowly twisting it one way and then the other.' },
  { key: 'hazeOn', basic: true, section: 'idle', label: 'Heat haze', type: 'toggle', def: false,
    hint: 'A fine shimmer rises up through the image, like air above a hot road.' },
  { key: 'fringeOn', basic: true, section: 'idle', label: 'Colour fringing', type: 'toggle', def: false,
    hint: 'Red, green and blue slide slightly apart wherever the image moves, leaving rainbow edges that come and go.' },
  { key: 'pulseOn', basic: true, section: 'idle', label: 'Light pulse', type: 'toggle', def: true,
    hint: 'Slow waves of brightness travel through the picture from its shadows to its highlights.' },
  { key: 'shimmerOn', section: 'idle', label: 'Shimmer', type: 'toggle', def: true,
    hint: 'Faint film grain and a soft glow on bright areas.' },
  { key: 'grain', section: 'idle', label: '  Grain', type: 'range', min: 0, max: 1, step: 0.01, def: 0.25, group: 'shimmerOn', hint: 'Film grain.' },
  { key: 'glow', section: 'idle', label: '  Glow', type: 'range', min: 0, max: 1.5, step: 0.01, def: 0.35, group: 'shimmerOn', hint: 'Soft bloom around highlights.' },

  { key: 'trailsOn', section: 'idle', label: 'Trails', type: 'toggle', def: false,
    hint: 'Movement leaves faint after-images, even when not changing image.' },
  { key: 'trailAmount', section: 'idle', label: '  Trail length', type: 'range', min: 0, max: 0.95, step: 0.01, def: 0.6, group: 'trailsOn', hint: 'How long the after-images last.' },

  { key: 'driftCam', section: 'idle', label: 'Slow camera drift', type: 'range', min: 0, max: 1, step: 0.01, def: 0.5,
    hint: 'A very slow zoom and pan, like a documentary camera.' },

  // Image
  { key: 'anchor', basic: true, section: 'look', label: 'Keep shape', type: 'range', min: 0, max: 1, step: 0.01, def: 0.2,
    hint: 'Keeps the image recognisable. High: shapes stay put and only surfaces move. Low: things can really melt.', rand: [0.5, 0.85] },
  { key: 'bgMode', basic: true, section: 'background', label: '', type: 'choice', def: 'dream',
    choices: [
      ['dream', 'Dream extension', 'Invents more of the picture: its colours keep spreading outward and its textures carry on, fading and softening the further they go. No visible edge.'],
      ['melt', 'Melt', 'The picture itself oozes outward past its edges, getting runnier, softer and darker the further it flows.'],
      ['aura', 'Aura', 'The image constantly sheds its edges outward, so a slow, swirling halo of itself streams off it like smoke.'],
      ['radiance', 'Radiance', 'Light from the picture shines outward in soft rays, as if it were lit from behind.'],
      ['mirror', 'Mirror', 'The image carries on past its edges as soft reflections of itself, which warp with it.'],
      ['glow', 'Soft glow', 'A big, blurry, glowing copy of the image. Calm and simple.'],
    ],
    hint: 'What fills the space around the image, and how the image blends into it.' },
  { key: 'nightOn', basic: true, section: 'look', label: 'Night mode', type: 'toggle', def: false,
    hint: 'For sleeping with it on: much darker, warmer colours (less blue light), softened highlights and no glow.' },
  { key: 'nightLevel', basic: true, section: 'look', label: 'Night brightness', type: 'range', min: 0.03, max: 0.6, step: 0.01, def: 0.2, group: 'nightOn',
    hint: 'How bright it is in night mode. This goes much darker than your screen\u2019s lowest brightness setting.' },
  { key: 'sleepTimer', basic: true, section: 'look', label: 'Sleep timer', type: 'select', def: '0',
    options: [['0', 'Off'], ['900', '15 minutes'], ['1800', '30 minutes'], ['2700', '45 minutes'], ['3600', '1 hour'], ['5400', '1.5 hours'], ['7200', '2 hours'], ['10800', '3 hours']],
    hint: 'Slowly fades to black, then stops so your computer can sleep. Counts from when Feed Dream opens or when you change it. Click or press a key to wake it.' },
  { key: 'imageSize', section: 'image', label: 'Image size', type: 'range', min: 0.5, max: 1.15, step: 0.01, def: 0.96,
    hint: 'Height of the image compared to the screen (whole image mode).' },
  { key: 'feather', section: 'image', label: 'Edge softness', type: 'range', min: 0, max: 1, step: 0.01, def: 0.6,
    hint: 'How softly the image edges melt into the background.' },
  { key: 'bgDim', section: 'image', label: 'Background brightness', type: 'range', min: 0, max: 1, step: 0.01, def: 0.55,
    hint: 'Brightness of the blurred glow behind the image.' },
  { key: 'saturation', basic: true, section: 'look', label: 'Colour intensity', type: 'range', min: 0, max: 2, step: 0.01, def: 1,
    hint: 'Overall colour intensity.', rand: [0.9, 1.5] },
  { key: 'vignette', section: 'image', label: 'Vignette', type: 'range', min: 0, max: 1, step: 0.01, def: 0.35, hint: 'Darkens the screen edges.' },

  // Feed
  { key: 'colourOrder', section: 'feed', label: 'Order by colour', type: 'toggle', def: true,
    hint: 'Each image is followed by the one with the most similar colours, so changes are gradual journeys.' },
  { key: 'mood', basic: true, section: 'look', label: 'Mood filter', type: 'select', def: 'all',
    options: [['all', 'Everything'], ['cool', 'Cool tones'], ['warm', 'Warm tones'], ['dark', 'Dark & moody'], ['bright', 'Light & airy'], ['vivid', 'Vivid'], ['muted', 'Muted']],
    hint: 'Only show images whose colours fit a mood.' },
  { key: 'feedSize', section: 'feed', label: 'Pins to collect', type: 'range', min: 30, max: 400, step: 10, def: 30,
    hint: 'How many pins to grab from your home feed each refresh.' },
  { key: 'refreshHours', section: 'feed', label: 'Refresh every', type: 'range', min: 1, max: 72, step: 1, def: 8, unit: 'h',
    hint: 'How old the saved feed can get before it quietly refreshes in the background.' },

  // Performance
  { key: 'autoQuality', section: 'performance', label: 'Auto quality', type: 'toggle', def: true,
    hint: 'Automatically lowers the render resolution if the frame rate drops below about 50 fps, and raises it again when there is headroom.' },
  { key: 'renderScale', section: 'performance', label: 'Max resolution', type: 'range', min: 0.4, max: 1, step: 0.05, def: 1,
    hint: 'Upper limit for the render resolution. Lower this if things stutter.' },
];

export const DEFAULTS = Object.fromEntries(PARAMS.map((p) => [p.key, p.def]));

export const TRANSITIONS = [
  { key: 'shape', id: 1, name: 'Shape morph' },
  { key: 'liquid', id: 2, name: 'Liquid morph' },
  { key: 'breathe', id: 3, name: 'Breathing morph' },
];
export const BG_MODES = { glow: 0, mirror: 1, dream: 2, melt: 3, radiance: 4, aura: 5 };

export const BUILTIN_PRESETS = {
  'Default': {},
  'Barely alive': {
    idleSeconds: 60, morphSeconds: 120, morphBoost: 0.8, motion: 0.35, speed: 0.15, bgMode: 'glow', anchor: 0.8, glow: 0.3,
  },
  'Liquid dream': {
    idleSeconds: 30, morphSeconds: 60, morphBoost: 2.2, motion: 0.65, speed: 0.45, flowScale: 1.3, flowSwirl: 1.5,
    anchor: 0.45, morphWarp: 1.5, transitionStyle: 'liquid', bgMode: 'melt',
  },
  'Deep trip': {
    idleSeconds: 20, morphSeconds: 45, morphBoost: 2.6, motion: 0.9, speed: 0.5, bgMode: 'aura', transitionStyle: 'mix', flowScale: 3, flowDetail: 5,
    flowSwirl: 1.6, driftBands: 3, anchor: 0.3, saturation: 1.45, glow: 0.8, trailsOn: true, trailAmount: 0.55, morphWarp: 1.8,
  },
  'Gentle morphs': {
    morphSeconds: 90, morphWarp: 0.6, shapePull: 0.7, spread: 0.3, motion: 0.5, transitionStyle: 'shape',
  },
};
