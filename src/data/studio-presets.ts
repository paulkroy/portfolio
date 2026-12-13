// Hand-written starter sketches for the studio, in Python. They load instantly, cost nothing,
// and show visitors the kind of piece the agents make. Each follows the same contract as the
// agents' code (see studio-runtime.ts and CODER_PROMPT in worker/studio.ts).

import lakesideSeasons from './presets/lakeside_seasons.py?raw';
import moonlitHarbour from './presets/moonlit_harbour.py?raw';
import campfireNight from './presets/campfire_night.py?raw';

export interface Preset {
  title: string;
  idea: string;
  // The art director's brief for the piece, written as the director writes them, so the panel
  // reads the same for a starter scene as for a generated one
  brief: string;
  code: string;
}

export const presets: Preset[] = [
  {
    title: 'Lakeside seasons',
    idea: 'A willow with a rope swing by a lake, drifting from summer to autumn to winter: sunbeams through the leaves, glitter on the water, falling leaves and snow',
    brief: `Title: Lakeside Seasons
Style: dots
Palette: three of its own, one per season, each snapped with light dithering: summer greens and lake blues, autumn rust and gold, winter slate and snow white
Scene: a willow on the right third leans over a still lake, its curtain of strands framing a rope swing; far shore and hills sit low on the horizon, grass in the foreground
Light: a high sun upper left; sunbeams cut through the canopy in summer and autumn, soft overcast light in winter
Form: leaf clumps lit on top and dark underneath, a light edge on the trunk facing the sun, the swing's shadow on the grass
Effects: a rippled reflection of the sky and tree, glitter on the water where the sun hits, haze between the shore and hills
Particles: pollen motes in summer, about 100 falling leaves in autumn, snow in winter
Motion: the swing rocks like a pendulum, strands sway in the wind, and every 11 seconds the season fades into the next
Status: season  sparkles  leaves  flakes  swing angle
Pointer: a warm lantern glow follows it`,
    code: lakesideSeasons,
  },
  {
    title: 'Moonlit harbour',
    idea: 'A harbour at night: a striped lighthouse sweeping its beam, a lantern on the pier, a boat at anchor and a glittering moon path on the sea',
    brief: `Title: Moonlit Harbour
Style: dots
Palette: its own night palette of deep navies and moon silver, with lighthouse red and lantern amber kept for the focal points
Scene: a striped lighthouse on a headland at left, a small sailboat at anchor in the middle, a wooden pier on the right; the horizon on the lower third
Light: a full moon upper right with a soft halo, the lighthouse beam sweeping slowly, a warm lantern at the end of the pier
Form: the boat's sail lit on the moon side, the pier posts outlined against the water
Effects: a silver moon path of glints on the sea, rippled reflections of the lighthouse and lantern, drifting fog bands, a dithered night sky
Particles: twinkling stars and an occasional shooting star
Motion: the beam sweeps, the boat rocks on the tide, the fog drifts, glints shimmer in a loop
Status: night  stars  glints  beam angle  tide
Pointer: none`,
    code: moonlitHarbour,
  },
  {
    title: 'Campfire night',
    idea: 'A campfire crackling in a pine clearing at night: embers swirling up, fireflies, and warm light flickering on a tent',
    brief: `Title: Campfire Night
Style: dots
Palette: its own firelight palette: near-black blues for the night, ember reds to flame white for the fire, with firefly green kept by hand
Scene: a campfire just right of centre in a clearing, a tent on the left catching its light, layered pine ridges behind under a starry sky
Light: the fire is the only real light: a white-yellow core, orange body and red tips, warming the ground and the tent's near side
Form: pine ridges as flat silhouettes in two depths, the tent shaded from lit front to dark back, its shadow thrown away from the fire
Effects: a glow pool on the ground around the fire, smoke drifting up and fading, a dithered sky
Particles: about 80 embers swirling up with sway, 15 fireflies blinking, twinkling stars
Motion: the flame flickers, embers rise and fade, smoke curls, fireflies wander
Status: campfire  embers  fireflies  stars  flame
Pointer: none`,
    code: campfireNight,
  },
];

export const ideaSuggestions = [
  'A rainy evening street with glowing shop signs reflected in the puddles',
  'A cosy cabin in falling snow, smoke curling from the chimney',
  'A Japanese garden with a koi pond and cherry blossoms drifting down',
  'A sunset over the ocean, waves rolling onto the sand',
];
