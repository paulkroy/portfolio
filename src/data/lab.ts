// The Lab: ten web effects rebuilt from scratch for this site.
// Each one gets its own page at /lab/<slug>, with a link to a live site that does it well.

export interface LabEffect {
  slug: string;
  title: string;
  /** One line for the index card */
  blurb: string;
  /** What to do on the demo page */
  hint: string;
  /** How it's built, a few short paragraphs */
  how: string[];
  tech: string[];
  /** A live site that uses the effect, so visitors can see the real thing */
  seenOn: { name: string; url: string };
}

export const lab: LabEffect[] = [
  {
    slug: 'liquid-cursor-reveal',
    title: 'Liquid cursor reveal',
    blurb: 'The cursor melts through one layer to show another underneath.',
    hint: 'Move your cursor (or drag a finger) over the panel.',
    how: [
      'Two full-size layers are drawn to textures, and a WebGL shader decides which one each pixel shows.',
      'The pointer paints soft dots into a small trail canvas that fades a little every frame. The shader reads that trail, warps it with animated noise and runs it through a smoothstep, so the edge looks wet instead of circular.',
    ],
    tech: ['three.js', 'GLSL', 'Canvas 2D'],
    seenOn: { name: 'Lando Norris', url: 'https://landonorris.com' },
  },
  {
    slug: '3d-page-flythrough',
    title: '3D page flythrough',
    blurb: 'Scrolling flies the camera along a page laid flat in 3D space.',
    hint: 'Scroll down to fly along the page.',
    how: [
      'The page sections are ordinary HTML panels in a CSS 3D scene. A sticky stage pins the scene while the tall wrapper scrolls past it.',
      'Scroll progress moves the whole track toward the viewer with translateZ and tilts it back with rotateX. No canvas, so the text stays crisp and selectable.',
    ],
    tech: ['CSS 3D transforms', 'Scroll progress', 'TypeScript'],
    seenOn: { name: 'Shopify Editions', url: 'https://www.shopify.com/editions' },
  },
  {
    slug: 'object-click-momentum',
    title: 'Object click momentum',
    blurb: 'Every object has weight. Click and they scatter, then drift back.',
    hint: 'Click or tap the shapes. Drag across them to shove a few.',
    how: [
      'Ninety cross-shaped pieces are a single InstancedMesh, so they cost one draw call.',
      'A small hand-written physics loop gives each piece velocity, spin, a pull back toward the centre and sphere-to-sphere collisions. A click casts a ray, finds the piece under the pointer and pushes it and its neighbours away.',
    ],
    tech: ['three.js', 'InstancedMesh', 'Raycasting', 'Custom physics'],
    seenOn: { name: 'Lusion', url: 'https://lusion.co' },
  },
  {
    slug: 'particle-disintegration',
    title: 'Particle disintegration',
    blurb: '150,000 particles hold a 3D shape, then come apart as you scroll.',
    hint: 'Scroll to break the shape apart. Move the pointer to push particles.',
    how: [
      'Points are sampled across the surface of a torus knot with MeshSurfaceSampler. Each point also gets a random direction and delay.',
      'All the movement happens in the vertex shader. One uniform carries scroll progress, and noise pushes each particle out along its own path, so the CPU never touches the 150,000 positions after setup.',
    ],
    tech: ['three.js', 'GLSL', 'MeshSurfaceSampler'],
    seenOn: { name: 'igloo inc.', url: 'https://www.igloo.inc' },
  },
  {
    slug: 'genie-scroll',
    title: 'Genie scroll',
    blurb: 'Cards get sucked into a point as they leave, like a window minimising.',
    hint: 'Scroll down through the cards.',
    how: [
      'Each card is drawn to a canvas in thin horizontal strips. As a card scrolls up, every strip is squeezed toward a point at the top, with the strips nearest the point squeezed first.',
      'Because the squeeze runs on a curve per strip, the sides bend like the macOS genie animation instead of shrinking evenly.',
    ],
    tech: ['Canvas 2D', 'Scroll progress', 'Easing curves'],
    seenOn: { name: 'Synchronized Studio', url: 'https://synchronized.studio' },
  },
  {
    slug: '3d-product-flip',
    title: '3D product flip',
    blurb: 'A product spins and changes sides as the story scrolls past.',
    hint: 'Scroll down. The can turns to face each section.',
    how: [
      'The can is one lathed profile (domed base, shoulder, neck and rolled lip) lit by a generated studio environment, so the aluminium has real reflections. The 4K label is drawn on a canvas at runtime with a clearcoat finish.',
      'Each text section sets a target: which side of the screen, how far to turn and the background colour. Scroll progress between sections blends from one target to the next with eased interpolation.',
    ],
    tech: ['three.js', 'CanvasTexture', 'Scroll progress'],
    seenOn: { name: 'Mana Yerba Mate', url: 'https://manayerbamate.com' },
  },
  {
    slug: 'hyperspace-tunnel',
    title: 'Hyperspace tunnel',
    blurb: 'Fly down a tunnel lined with project images.',
    hint: 'Scroll or drag to speed up. It keeps cruising on its own.',
    how: [
      'Big screenshots of my client sites line the inside of a cylinder, laid lengthwise so the text reads level as you fly past. The camera moves forward, and any ring that passes behind it jumps to the far end, so the tunnel never runs out.',
      'Scroll and drag add speed that decays over time. Speed also widens the field of view slightly, which sells the jump to hyperspace.',
    ],
    tech: ['three.js', 'Object pooling', 'Fog'],
    seenOn: { name: 'Outpace Studios', url: 'https://outpacestudios.com' },
  },
  {
    slug: 'clip-path-reveal',
    title: 'Clip-path reveal',
    blurb: 'Images open out of a thin slit as they scroll into view.',
    hint: 'Scroll down.',
    how: [
      'Each image starts clipped to a thin vertical slit with clip-path: inset(). Scroll progress widens the inset until the image fills its frame, while the image inside scales down from 1.3 to 1.',
      'The headline splits around the image so the reveal pushes the words apart.',
    ],
    tech: ['CSS clip-path', 'Scroll progress'],
    seenOn: { name: 'MetaLab', url: 'https://www.metalab.com' },
  },
  {
    slug: 'cylinder-carousel',
    title: 'Cylinder carousel',
    blurb: 'Basically a carousel, wrapped around a giant 3D cylinder.',
    hint: 'Drag or scroll sideways to spin it. Arrow keys work too.',
    how: [
      'The cards are HTML elements placed around a circle with rotateY and translateZ, inside a parent with CSS perspective.',
      'Dragging sets a target angle, and the cylinder eases toward it with inertia. Cards facing away fade out, and the arrow keys step one card at a time.',
    ],
    tech: ['CSS 3D transforms', 'Pointer events', 'Inertia'],
    seenOn: { name: 'Offbrand', url: 'https://www.offbrand.studio' },
  },
  {
    slug: 'agentic-build',
    title: 'Agentic build',
    blurb: 'A team of Claude cursors builds the page in front of you.',
    hint: 'Press Build. Press it again to watch a fresh build.',
    how: [
      'A wireframe layout is measured from real HTML blocks. A team of Claude cursors is assigned to each block. They fly to its outline and trace it, and then the block fades in.',
      'A log on the side narrates what each agent is doing. It is how I build client sites with AI agents: a fixed framework, with every step checked.',
    ],
    tech: ['Canvas 2D', 'Path2D', 'Steering behaviours'],
    seenOn: { name: 'Sahir Veerancheri', url: 'https://www.instagram.com/sahirveerancheri' },
  },
];

export const labIndex = (slug: string) => lab.findIndex((e) => e.slug === slug);
