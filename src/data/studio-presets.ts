// Hand-written starter sketches for the studio, in Python. They load instantly, cost nothing,
// and show visitors the kind of piece the agents make. Each follows the same contract as the
// agents' code (see studio-runtime.ts and CODER_PROMPT in worker/studio.ts).

import lakesideSeasons from './presets/lakeside_seasons.py?raw';
import moonlitHarbour from './presets/moonlit_harbour.py?raw';
import campfireNight from './presets/campfire_night.py?raw';

export interface Preset {
  title: string;
  idea: string;
  code: string;
}

export const presets: Preset[] = [
  {
    title: 'Lakeside seasons',
    idea: 'A tree with a swing by a lake, in coloured ASCII, drifting from summer to autumn to winter, with the scene mirrored in the rippling water',
    code: lakesideSeasons,
  },
  {
    title: 'Moonlit harbour',
    idea: 'Pixel art of a harbour at night: a striped lighthouse, a pier with a glowing lantern, a small boat and a shimmering moon path on the sea',
    code: moonlitHarbour,
  },
  {
    title: 'Campfire night',
    idea: 'A campfire crackling in a pine clearing at night, sparks drifting up, its warm light flickering on a tent',
    code: campfireNight,
  },
];

export const ideaSuggestions = [
  'A rainy evening street with glowing shop signs reflected in the puddles',
  'A cosy cabin in falling snow, smoke curling from the chimney',
  'A Japanese garden with a koi pond and cherry blossoms drifting down',
  'A sunset over the ocean, waves rolling onto the sand',
];
