// world.js — the mountain itself. One job: turn a seed into nine connected
// pass regions, one of three quests, true clues, gating gear, and the
// transformation that changes the pass for the journey home. No rendering,
// no input, no turn logic lives here.

import { rngFor, int, pick, shuffle } from './random.js';

export const W = 36;
export const H = 18;

// Tile glyphs. Every glyph is explained in the on-screen legend.
export const TILES = {
  '#': { name: 'cliff', cls: 't-wall', solid: true },
  '^': { name: 'peak', cls: 't-peak', solid: true },
  'T': { name: 'pine', cls: 't-pine', solid: true },
  '.': { name: 'firm trail (safe footing)', cls: 't-trail', firm: true },
  ',': { name: 'scree (beasts move slowly here)', cls: 't-rough', scree: true },
  '"': { name: 'meadow grass', cls: 't-grass' },
  '~': { name: 'river (fording hurts)', cls: 't-river', hazard: 'river' },
  '=': { name: 'bridge (chokepoint: one foe can reach you)', cls: 't-bridge', firm: true },
  '*': { name: 'glacier ice (needs crampons)', cls: 't-ice', gate: 'crampons' },
  ';': { name: 'lantern-dark (needs a lantern)', cls: 't-dark', gate: 'lantern' },
  'v': { name: 'chasm (needs a rope)', cls: 't-chasm', gate: 'rope' },
  'R': { name: 'fresh rockfall rubble', cls: 't-changed', solid: true },
  '+': { name: 'gear', cls: 't-gear' },
  'o': { name: 'throwing stones', cls: 't-pickup' },
  '!': { name: 'tonic (heals)', cls: 't-pickup' },
  '?': { name: 'carved clue stone', cls: 't-clue' },
  '>': { name: 'trail onward / up', cls: 't-exit', firm: true },
  '<': { name: 'trail back / down', cls: 't-exit', firm: true },
  '$': { name: 'the Sun Relic', cls: 't-quest' },
  'O': { name: 'the curse-bell', cls: 't-quest' },
  'B': { name: 'the Summit Beast', cls: 't-quest' },
};

export const GEAR = {
  lantern:  { label: 'Lantern',  opens: 'lantern-dark (region 4)', foundIn: 1 }, // region index 1 = #2
  crampons: { label: 'Crampons', opens: 'glacier ice (region 5)',  foundIn: 2 },
  rope:     { label: 'Rope',     opens: 'the chasm (region 6)',    foundIn: 3 },
};

export const QUESTS = [
  { id: 'relic', title: 'Recover the Sun Relic',
    goal: 'Take the Sun Relic ($) from the summit shrine, then come home.',
    doneText: 'The Sun Relic is yours — warm as a held coal.' },
  { id: 'curse', title: 'Break the Curse-Bell',
    goal: 'Ring the curse-bell (O) backwards at the summit, then come home.',
    doneText: 'The bell cracks. The curse sighs out of the pass.' },
  { id: 'beast', title: 'Drive Out the Summit Beast',
    goal: 'Wound the Summit Beast (B) until it flees, then come home.',
    doneText: 'The beast bounds away over the ridge. The pass is yours.' },
];

const REGION_DEFS = [
  { name: 'Trailhead Pines',    hazard: 'wolves in the trees',        fill: '"', deco: 'T', foes: ['w'] },
  { name: 'Stonebridge Ford',   hazard: 'a cold, fast river',         fill: '"', deco: 'T', foes: ['w', 'c'], river: true, gear: 'lantern' },
  { name: 'Scree Slope',        hazard: 'loose stone, rock-goats',    fill: ',', deco: '#', foes: ['g', 'w'], gear: 'crampons' },
  { name: 'The Lantern Dark',   hazard: 'dark that swallows the trail', fill: ';', deco: '#', foes: ['s'], gate: 'lantern', gear: 'rope' },
  { name: 'Glacier Teeth',      hazard: 'ice that throws you down',   fill: ',', deco: '^', foes: ['g', 'c'], gate: 'crampons' },
  { name: 'Chasm of Bells',     hazard: 'a drop with no bottom',      fill: ',', deco: '#', foes: ['c', 's'], gate: 'rope' },
  { name: 'Wind Shrine',        hazard: 'crows ride the updraft',     fill: ',', deco: '^', foes: ['c', 'g'] },
  { name: 'Howling Col',        hazard: 'the pack hunts here',        fill: ',', deco: '#', foes: ['w', 'w', 'g'] },
  { name: 'Summit of Calling',  hazard: 'the mountain is listening',  fill: ',', deco: '^', foes: ['c'] },
];

export const FOE_TYPES = {
  w: { name: 'wolf',       hp: 7,  dmg: 2, speed: 1 },
  g: { name: 'rock-goat',  hp: 9,  dmg: 3, speed: 1 },
  c: { name: 'storm-crow', hp: 5,  dmg: 1, speed: 2 },
  s: { name: 'cave-snake', hp: 6,  dmg: 2, speed: 1 },
  B: { name: 'Summit Beast', hp: 16, dmg: 3, speed: 1 },
};

function blank(fill) {
  return Array.from({ length: H }, () => Array(W).fill(fill));
}

function buildRegion(seed, index, quest) {
  const def = REGION_DEFS[index];
  const rng = rngFor(seed, 'region-' + index);
  const grid = blank(def.fill);

  // Rocky rim so the region reads as a place, not a void.
  for (let x = 0; x < W; x++) { grid[0][x] = rng() < 0.4 ? '^' : '#'; grid[H - 1][x] = rng() < 0.4 ? '^' : '#'; }
  for (let y = 0; y < H; y++) { grid[y][0] = '#'; grid[y][W - 1] = '#'; }

  // Decoration scatter (never on the carved trail below).
  for (let i = 0; i < 46; i++) {
    const x = int(rng, 1, W - 2), y = int(rng, 1, H - 2);
    if (rng() < 0.62) grid[y][x] = def.deco;
  }

  // The trail: a winding firm-footing path west -> east. This is the safe
  // terrain tactical retreats aim for, so it must always exist and connect.
  const trailY = [];
  let y = int(rng, 7, 10);
  for (let x = 1; x < W - 1; x++) {
    trailY[x] = y;
    grid[y][x] = '.';
    if (rng() < 0.35) y = Math.max(3, Math.min(H - 4, y + pick(rng, [-1, 1])));
    grid[y][x] = '.';
  }
  const entry = { x: 1, y: trailY[1] };
  const exit = { x: W - 2, y: trailY[W - 2] };

  // River region: water band crossed by one bridge on the trail line.
  let bridge = null;
  if (def.river) {
    const rx = int(rng, 16, 20);
    for (let yy = 1; yy < H - 1; yy++) { grid[yy][rx] = '~'; grid[yy][rx + 1] = '~'; }
    bridge = { x: rx, y: trailY[rx] };
    grid[bridge.y][rx] = '='; grid[bridge.y][rx + 1] = '=';
  }

  // Gate band: a full column of gate terrain. The trail crosses it, so the
  // gear is genuinely required — but gear is always found 1-2 regions
  // earlier, and the way back is always open, so nobody can soft-lock.
  let gateX = null;
  if (def.gate) {
    gateX = int(rng, 20, 25);
    const glyph = def.gate === 'lantern' ? ';' : def.gate === 'crampons' ? '*' : 'v';
    for (let yy = 1; yy < H - 1; yy++) {
      grid[yy][gateX] = glyph;
      if (def.gate !== 'rope') grid[yy][gateX + 1] = glyph;
    }
    // Keep the trail visible up to the gate on both sides.
    grid[trailY[gateX - 1]][gateX - 1] = '.';
    const after = Math.min(W - 2, gateX + 2);
    grid[trailY[after]][after] = '.';
  }
  if (index === 3) { // the Dark: most of the east half is shadow
    for (let yy = 1; yy < H - 1; yy++)
      for (let xx = 12; xx < W - 1; xx++)
        if (grid[yy][xx] === ';' || grid[yy][xx] === '#') grid[yy][xx] = ';';
    grid[trailY[W - 2]][W - 2] = '.';
  }
  if (index === 4) { // glacier: broad ice field east of the gate
    for (let yy = 1; yy < H - 1; yy++)
      for (let xx = (gateX || 20); xx < W - 1; xx++)
        if (grid[yy][xx] !== '^') grid[yy][xx] = '*';
    grid[trailY[W - 2]][W - 2] = '.';
  }

  // Exits: '<' back/down at west, '>' onward/up at east (summit has none,
  // trailhead '<' is the way home).
  grid[entry.y][entry.x] = '<';
  if (index < 8) grid[exit.y][exit.x] = '>';

  const region = {
    index, name: def.name, hazard: def.hazard, grid, entry, exit, bridge,
    gate: def.gate || null, gateX, foes: [], items: [],
  };

  const freeSpot = (minX, maxX) => {
    for (let tries = 0; tries < 200; tries++) {
      const x = int(rng, minX, maxX), yy = int(rng, 2, H - 3);
      const t = grid[yy][x];
      if (t === def.fill || t === ',' || t === '"') return { x, y: yy };
    }
    return { x: minX, y: 3 };
  };

  // Gear sits off-trail on a short detour: taking it is a decision (extra
  // turns near foes) that pays off two regions later.
  if (def.gear) {
    const s = freeSpot(6, 14);
    grid[s.y][s.x] = '+';
    region.items.push({ x: s.x, y: s.y, kind: 'gear', gear: def.gear });
  }
  // Stones and a tonic: the limited resources tactical choices spend.
  const stones = freeSpot(4, W - 6);
  grid[stones.y][stones.x] = 'o';
  region.items.push({ x: stones.x, y: stones.y, kind: 'stones' });
  if (index % 2 === 0) {
    const tonic = freeSpot(4, W - 6);
    grid[tonic.y][tonic.x] = '!';
    region.items.push({ x: tonic.x, y: tonic.y, kind: 'tonic' });
  }
  // A clue stone near the trail in every region but the summit.
  if (index < 8) {
    const cx = int(rng, 4, 10);
    const cy = Math.max(1, Math.min(H - 2, trailY[cx] + pick(rng, [-2, 2])));
    if (!TILES[grid[cy][cx]].solid) {
      grid[cy][cx] = '?';
      region.items.push({ x: cx, y: cy, kind: 'clue' });
    }
  }

  // Foes: seeded kinds and posts, kept off the trail so the player chooses
  // when to engage — encounters are decisions, not ambushes by default.
  for (const kind of def.foes) {
    const s = freeSpot(12, W - 4);
    region.foes.push(makeFoe(kind, s.x, s.y));
  }

  // Summit: the quest object, ringed by peaks, at the end of the trail.
  if (index === 8) {
    const qx = W - 5, qy = trailY[W - 5];
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -1; dx <= 2; dx++)
        if (Math.abs(dy) === 2 || dx === 2) grid[qy + dy][qx + dx] = '^';
    grid[qy][qx] = quest.id === 'relic' ? '$' : quest.id === 'curse' ? 'O' : 'B';
    region.questSpot = { x: qx, y: qy };
    if (quest.id === 'beast') region.foes.push(makeFoe('B', qx, qy));
  }
  return region;
}

export function makeFoe(kind, x, y) {
  const t = FOE_TYPES[kind];
  return { kind, name: t.name, x, y, hp: t.hp, maxHp: t.hp, dmg: t.dmg, speed: t.speed, stunned: 0, alive: true };
}

// The whole mountain for a seed: quest, regions, true clue, and the return
// transformation (applied later, when the quest is done).
export function buildWorld(seed) {
  const rng = rngFor(seed, 'quest');
  const quest = QUESTS[Math.abs(seed) % 3];
  const regions = REGION_DEFS.map((_, i) => buildRegion(seed, i, quest));

  // The clue is always TRUE: it names the real direction and distance of
  // the quest and the real home of the next piece of gear.
  const clue = `Carved deep: "What you seek waits EAST and UP, ${8} regions on, ` +
    `at the Summit of Calling. Gear sleeps before each gate that needs it."`;

  // Return transformation, seeded: which disaster rewrites the pass.
  const change = pick(rng, ['rockfall', 'river', 'beasts']);
  const changeText = {
    rockfall: 'the pass has changed: a rockfall blocks the old trail in the Scree Slope (region 3) — pick through the scree around it',
    river: 'the pass has changed: meltwater has risen and torn the Stonebridge (region 2) — ford where the stones show',
    beasts: 'the pass has changed: the pack has moved down into the Lantern Dark (region 4) and hunts the trail home',
  }[change];

  return { seed, quest, regions, clue, change, changeText };
}

// Apply the return transformation in place. Changed tiles are marked so the
// renderer can highlight them and the player can see the difference.
export function applyReturnChange(world) {
  const changed = [];
  const mark = (region, x, y, glyph) => {
    region.grid[y][x] = glyph;
    changed.push({ region: region.index, x, y });
  };
  if (world.change === 'rockfall') {
    const r = world.regions[2];
    // Rubble seals the middle of the old trail; a scree detour opens south.
    for (let x = 15; x <= 19; x++)
      for (let y = 1; y < H - 1; y++)
        if (r.grid[y][x] === '.') mark(r, x, y, 'R');
    for (let x = 13; x <= 21; x++) if (r.grid[H - 3][x] !== 'R') mark(r, x, H - 3, ',');
    r.foes.push(makeFoe('g', 17, H - 5));
  } else if (world.change === 'river') {
    const r = world.regions[1];
    if (r.bridge) {
      mark(r, r.bridge.x, r.bridge.y, '~');
      mark(r, r.bridge.x + 1, r.bridge.y, '~');
      // Ford stones appear two rows north: crossable, but slow and wet.
      mark(r, r.bridge.x, Math.max(1, r.bridge.y - 3), ',');
      mark(r, r.bridge.x + 1, Math.max(1, r.bridge.y - 3), ',');
    }
    r.foes.push(makeFoe('w', 22, 4));
  } else {
    const r = world.regions[3];
    r.foes.push(makeFoe('w', 18, 8), makeFoe('w', 24, 11), makeFoe('s', 28, 6));
    // Storm-dark spills west: new shadow tiles on the old trail.
    for (let x = 8; x <= 11; x++)
      for (let y = 1; y < H - 1; y++)
        if (r.grid[y][x] === '.') mark(r, x, y, ';');
  }
  world.changedTiles = changed;
  return changed;
}

// Per-region clue text, always pointing truly at the next gate/gear/quest.
export function clueFor(world, regionIndex) {
  const nextGear = Object.entries(GEAR).find(([, g]) => g.foundIn === regionIndex);
  if (regionIndex === 8) return 'The summit stone is blank. The mountain is done talking.';
  if (nextGear) {
    const [id, g] = nextGear;
    return `"Take the ${g.label.toLowerCase()} (+) in this region — ${g.opens} will not let you pass without it."`;
  }
  const gateAhead = REGION_DEFS.findIndex((d, i) => i > regionIndex && d.gate);
  if (gateAhead > -1) {
    const g = GEAR[REGION_DEFS[gateAhead].gate];
    return `"${REGION_DEFS[gateAhead].name} (region ${gateAhead + 1}) demands the ${g.label.toLowerCase()}. It sleeps in region ${g.foundIn + 1}."`;
  }
  return `"East and up, ${8 - regionIndex} regions to the summit. Then — come home changed, or not at all."`;
}

export { shuffle };
