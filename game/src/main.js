// main.js — game rules and turn flow. One job: own the state, resolve
// movement, tactical encounter choices, foe turns, quest completion, the
// changed return journey, and the frozen ?shot= states used for judging.
// World-building lives in world.js, drawing in render.js, keys in input.js.

import { buildWorld, applyReturnChange, makeFoe, clueFor, TILES, GEAR, W, H } from './world.js';
import { render } from './render.js';
import { keyToAction } from './input.js';

const els = {
  title: document.getElementById('region-title'),
  map: document.getElementById('map'),
  panel: document.getElementById('panel'),
  bottom: document.getElementById('bottom'),
  banner: document.getElementById('phase-banner'),
  outcome: document.getElementById('outcome'),
};

const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed'));
const SEED = Number.isInteger(seedParam) && params.has('seed') ? seedParam : 7;
const SHOT = params.get('shot');

function newGame(seed) {
  const world = buildWorld(seed);
  const start = world.regions[0].entry;
  return {
    world, seed, regionIdx: 0,
    player: { x: start.x + 1, y: start.y, hp: 20, maxHp: 20 },
    gear: new Set(), stones: 5, tonics: 1, turn: 0,
    phase: 'out', questDone: false, outcome: null,
    foesDefeated: 0, brace: false, gearCooldown: 0,
    encounter: null, choices: null, footing: '',
    log: [
      `The mountain calls. Quest: ${world.quest.title} — ${world.quest.goal}`,
      world.clue,
      'Follow the firm trail (.) east and up through 9 regions. Bump ? clue stones; take gear (+) before its gate.',
    ],
  };
}

const region = (s) => s.world.regions[s.regionIdx];
const tileAt = (s, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : region(s).grid[y][x]);
const foeAt = (s, x, y) => region(s).foes.find((f) => f.alive && f.x === x && f.y === y) || null;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const say = (s, msg) => { s.log.push(msg); if (s.log.length > 40) s.log.shift(); };

function footingText(s) {
  const t = TILES[tileAt(s, s.player.x, s.player.y)] || {};
  if (tileAt(s, s.player.x, s.player.y) === '=')
    return 'Your footing: the BRIDGE — a chokepoint. Only one foe can reach you, and it hits for 1 less.';
  if (t.firm) return 'Your footing: FIRM TRAIL — safe ground. Foe hits land for 1 less here.';
  if (t.scree) return 'Your footing: SCREE — beasts move at half pace through loose stone, but you take full hits.';
  return 'Your footing: rough ground — no bonus. The firm trail (.) or a bridge (=) would serve you better.';
}

function passableForPlayer(s, x, y) {
  const t = TILES[tileAt(s, x, y)];
  if (!t || t.solid) return false;
  if (t.gate && !s.gear.has(t.gate)) return false;
  return true;
}

// ---- combat -------------------------------------------------------------

function hurtFoe(s, foe, dmg, how) {
  foe.hp -= dmg;
  if (foe.kind === 'B' && foe.hp <= 4 && !s.questDone) {
    foe.alive = false;
    region(s).grid[foe.y][foe.x] = '.';
    s.foesDefeated++;
    completeQuest(s);
    return;
  }
  if (foe.hp <= 0) {
    foe.alive = false;
    s.foesDefeated++;
    say(s, `${how} The ${foe.name} is driven off! (+1 foe defeated)`);
  } else {
    say(s, `${how} The ${foe.name} reels (HP ${foe.hp}/${foe.maxHp}).`);
  }
}

function hurtPlayer(s, dmg, source) {
  const t = TILES[tileAt(s, s.player.x, s.player.y)] || {};
  let taken = dmg;
  if (t.firm) taken = Math.max(0, taken - 1);
  if (s.brace) { taken = Math.floor(taken / 2); s.brace = false; }
  s.player.hp -= taken;
  say(s, taken === 0
    ? `The ${source} lunges — your footing saves you. No damage.`
    : `The ${source} hits you for ${taken} (HP ${Math.max(0, s.player.hp)}/${s.player.maxHp}).`);
  if (s.player.hp <= 0) {
    s.outcome = 'lose';
    say(s, 'Darkness. The mountain keeps you.');
  }
}

function foeTurn(s) {
  if (s.outcome) return;
  let bridgeAttackUsed = false;
  for (const foe of region(s).foes) {
    if (!foe.alive || s.outcome) continue;
    if (foe.stunned > 0) { foe.stunned--; say(s, `The ${foe.name} is stunned and loses its turn.`); continue; }
    const d = dist(foe, s.player);
    if (d === 1) {
      if (tileAt(s, s.player.x, s.player.y) === '=') {
        if (bridgeAttackUsed) { say(s, `The ${foe.name} cannot reach you past the bridge chokepoint.`); continue; }
        bridgeAttackUsed = true;
      }
      hurtPlayer(s, foe.dmg, foe.name);
      continue;
    }
    if (d > 7) continue; // it has not scented you yet
    // Scree slows beasts: a foe standing in loose stone moves every 2nd turn.
    const onScree = (TILES[tileAt(s, foe.x, foe.y)] || {}).scree;
    if (onScree && s.turn % 2 === 0) continue;
    const steps = foe.speed;
    for (let i = 0; i < steps; i++) {
      if (dist(foe, s.player) <= 1) break;
      const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dx, dy]) => ({ x: foe.x + dx, y: foe.y + dy }))
        .filter((p) => {
          const t = TILES[tileAt(s, p.x, p.y)];
          // Beasts belong to their terrain: gates stop you, not them.
          return t && !t.solid && !t.hazard &&
            !(p.x === s.player.x && p.y === s.player.y) && !foeAt(s, p.x, p.y);
        })
        .sort((a, b) => dist(a, s.player) - dist(b, s.player));
      if (options.length && dist(options[0], s.player) < dist(foe, s.player)) {
        foe.x = options[0].x; foe.y = options[0].y;
      } else break;
    }
  }
}

// ---- tactical encounter choices (the heart of ordinary fights) ----------

function nearestFoe(s) {
  let best = null;
  for (const f of region(s).foes) {
    if (!f.alive) continue;
    const d = dist(f, s.player);
    if (d <= 3 && (!best || d < dist(best, s.player))) best = f;
  }
  return best;
}

function gearTrick(s) {
  if (s.gear.has('lantern')) return { label: 'Dazzle with the lantern', detail: 'stun the foe for 2 turns, no damage to you', cost: '(gear, 4-turn cooldown)' };
  if (s.gear.has('rope')) return { label: 'Snare with the rope', detail: '2 damage and stun for 1 turn', cost: '(gear, 4-turn cooldown)' };
  if (s.gear.has('crampons')) return { label: 'Crampon kick', detail: '3 damage and knock the foe back', cost: '(gear, 4-turn cooldown)' };
  return { label: 'Brace', detail: 'halve the next hit you take', cost: '(no gear yet — brace instead)' };
}

function buildChoices(s, foe) {
  const d = dist(foe, s.player);
  const firm = (TILES[tileAt(s, s.player.x, s.player.y)] || {}).firm;
  const back = Math.max(0, foe.dmg - (firm ? 1 : 0));
  return [
    { key: 1, label: d === 1 ? 'Strike' : 'Advance & strike',
      detail: d === 1 ? `deal 4 damage; the ${foe.name} hits back ~${back}` : `close in and deal 3 if you reach it; it may hit back ~${back}`,
      cost: '(free, risky)' },
    { key: 2, label: 'Throw a stone',
      detail: s.stones > 0 ? `deal 2 damage from range ${d}, no hit back` : 'no stones left — find o piles',
      cost: `(${s.stones} stones left)` },
    { key: 3, label: 'Retreat to firm trail',
      detail: 'move up to 2 tiles to safe footing (. or =); foe hits land for 1 less there, scree slows its pursuit',
      cost: '(gives ground)' },
    { key: 4, ...gearTrick(s), detail: s.gearCooldown > 0 ? `recovering — ready in ${s.gearCooldown} turns` : gearTrick(s).detail },
    { key: 5, label: 'Drink a tonic',
      detail: s.tonics > 0 ? `heal 6 HP now (HP ${s.player.hp}/${s.player.maxHp}), foe still acts` : 'no tonics left — find ! flasks',
      cost: `(${s.tonics} tonics left)` },
  ];
}

function refreshEncounter(s) {
  s.encounter = s.outcome ? null : nearestFoe(s);
  s.choices = s.encounter ? buildChoices(s, s.encounter) : null;
  s.footing = footingText(s);
}

// BFS to the nearest firm-footing tile; retreat walks up to 2 steps of it.
function retreat(s) {
  const start = { x: s.player.x, y: s.player.y };
  const prev = new Map([[start.x + ',' + start.y, null]]);
  const queue = [start];
  let target = null;
  while (queue.length && !target) {
    const cur = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = { x: cur.x + dx, y: cur.y + dy };
      const key = p.x + ',' + p.y;
      if (prev.has(key) || !passableForPlayer(s, p.x, p.y) || foeAt(s, p.x, p.y)) continue;
      if (tileAt(s, p.x, p.y) === '~') continue; // never retreat into the river
      prev.set(key, cur);
      if ((TILES[tileAt(s, p.x, p.y)] || {}).firm && dist(p, start) > 0) { target = p; break; }
      queue.push(p);
    }
  }
  if (!target) { s.brace = true; say(s, 'No firm ground in reach — you brace where you stand.'); return; }
  const path = [];
  for (let cur = target; cur && !(cur.x === start.x && cur.y === start.y); cur = prev.get(cur.x + ',' + cur.y)) path.unshift(cur);
  const steps = path.slice(0, 2);
  const last = steps[steps.length - 1];
  s.player.x = last.x; s.player.y = last.y;
  say(s, `You give ground to the firm trail (${steps.length} tile${steps.length > 1 ? 's' : ''}) — safer footing, foe must come to you.`);
  onEnterTile(s);
}

function doChoice(s, n) {
  const foe = s.encounter;
  if (!foe) { say(s, 'No foe is close enough for that. Move, or wait with .'); return; }
  if (n === 1) {
    if (dist(foe, s.player) > 1) {
      const dx = Math.sign(foe.x - s.player.x), dy = Math.sign(foe.y - s.player.y);
      const tries = Math.abs(foe.x - s.player.x) >= Math.abs(foe.y - s.player.y)
        ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
      for (const [mx, my] of tries) {
        if ((mx || my) && passableForPlayer(s, s.player.x + mx, s.player.y + my) && !foeAt(s, s.player.x + mx, s.player.y + my)) {
          s.player.x += mx; s.player.y += my; onEnterTile(s); break;
        }
      }
      if (dist(foe, s.player) === 1) hurtFoe(s, foe, 3, 'You advance and strike for 3.');
      else say(s, `You advance on the ${foe.name}, but cannot quite reach it.`);
    } else {
      hurtFoe(s, foe, 4, 'You strike for 4.');
    }
  } else if (n === 2) {
    if (s.stones <= 0) { say(s, 'Your stone pouch is empty.'); return; }
    s.stones--;
    hurtFoe(s, foe, 2, `Your thrown stone cracks home for 2 (${s.stones} left).`);
  } else if (n === 3) {
    retreat(s);
  } else if (n === 4) {
    if (s.gearCooldown > 0) { say(s, `Your gear trick is still recovering (${s.gearCooldown} turns).`); return; }
    if (s.gear.has('lantern')) { foe.stunned = 2; s.gearCooldown = 4; say(s, `Lantern-light bursts in the ${foe.name}'s eyes — stunned for 2 turns!`); }
    else if (s.gear.has('rope')) { foe.stunned = 1; s.gearCooldown = 4; hurtFoe(s, foe, 2, 'Your rope snares it for 2 — stunned!'); }
    else if (s.gear.has('crampons')) {
      s.gearCooldown = 4;
      const kx = foe.x + Math.sign(foe.x - s.player.x), ky = foe.y + Math.sign(foe.y - s.player.y);
      hurtFoe(s, foe, 3, 'Crampon kick for 3!');
      if (foe.alive && passableForPlayer(s, kx, ky) && !foeAt(s, kx, ky)) { foe.x = kx; foe.y = ky; }
    } else { s.brace = true; say(s, 'You brace — the next hit will land at half strength.'); }
  } else if (n === 5) {
    if (!drinkTonic(s)) return;
  } else return;
  endTurn(s);
}

function drinkTonic(s) {
  if (s.tonics <= 0) { say(s, 'No tonics left.'); return false; }
  if (s.player.hp >= s.player.maxHp) { say(s, 'You are already at full HP.'); return false; }
  s.tonics--;
  s.player.hp = Math.min(s.player.maxHp, s.player.hp + 6);
  say(s, `Tonic down. HP ${s.player.hp}/${s.player.maxHp} (${s.tonics} left).`);
  return true;
}

// ---- movement, tiles, quest ---------------------------------------------

function completeQuest(s) {
  s.questDone = true;
  s.phase = 'return';
  applyReturnChange(s.world);
  say(s, s.world.quest.doneText);
  say(s, `Now get home to region 1 — but ${s.world.changeText}.`);
}

function onEnterTile(s) {
  const r = region(s);
  const glyph = tileAt(s, s.player.x, s.player.y);
  const item = r.items.find((i) => i.x === s.player.x && i.y === s.player.y);
  if (item && glyph === '+') {
    s.gear.add(item.gear);
    r.grid[s.player.y][s.player.x] = '.';
    say(s, `You take the ${GEAR[item.gear].label.toLowerCase()} (+). It opens ${GEAR[item.gear].opens}.`);
  } else if (item && glyph === 'o') {
    s.stones += 3;
    r.grid[s.player.y][s.player.x] = '.';
    say(s, `+3 throwing stones (now ${s.stones}). Choice [2] in a fight spends them.`);
  } else if (item && glyph === '!') {
    s.tonics += 1;
    r.grid[s.player.y][s.player.x] = '.';
    say(s, `+1 tonic (now ${s.tonics}). Drink with q, or choice [5] in a fight.`);
  } else if (glyph === '?') {
    say(s, `Clue stone: ${clueFor(s.world, s.regionIdx)}`);
  } else if ((glyph === '$' || glyph === 'O') && !s.questDone) {
    r.grid[s.player.y][s.player.x] = '.';
    completeQuest(s);
  }
}

function changeRegion(s, nextIdx, atExit) {
  s.regionIdx = nextIdx;
  const r = region(s);
  const spot = atExit ? r.exit : r.entry;
  s.player.x = spot.x + (atExit ? -1 : 1);
  s.player.y = spot.y;
  if (!passableForPlayer(s, s.player.x, s.player.y) || foeAt(s, s.player.x, s.player.y)) {
    s.player.x = spot.x; s.player.y = spot.y;
  }
  say(s, `Region ${nextIdx + 1}/9 — ${r.name}. Hazard: ${r.hazard}.`);
  if (s.phase === 'return') say(s, `Journey home: ${s.world.changeText}.`);
}

function tryMove(s, dx, dy) {
  const nx = s.player.x + dx, ny = s.player.y + dy;
  const foe = foeAt(s, nx, ny);
  if (foe) { // bump-attack is just choice [1] with your feet
    s.encounter = foe;
    hurtFoe(s, foe, 4, 'You strike for 4.');
    endTurn(s);
    return;
  }
  const glyph = tileAt(s, nx, ny);
  const t = TILES[glyph] || {};
  if (t.solid) { say(s, `The ${t.name} blocks you.`); return; }
  if (t.gate && !s.gear.has(t.gate)) {
    const g = GEAR[t.gate];
    say(s, `The ${t.name} stops you cold. You need the ${g.label.toLowerCase()} — it sleeps in region ${g.foundIn + 1}. The way back is open.`);
    return;
  }
  if (glyph === '>' && s.regionIdx < 8) { changeRegion(s, s.regionIdx + 1, false); endTurn(s); return; }
  if (glyph === '<') {
    if (s.regionIdx === 0) {
      if (s.questDone) {
        s.player.x = nx; s.player.y = ny;
        s.outcome = 'win';
        say(s, 'Home. The pines bow. The mountain is answered.');
        refreshEncounter(s);
      } else {
        say(s, 'Home is that way — but the quest is unfinished. The mountain is still calling.');
      }
      return;
    }
    changeRegion(s, s.regionIdx - 1, true);
    endTurn(s);
    return;
  }
  s.player.x = nx; s.player.y = ny;
  if (glyph === '~') {
    s.player.hp -= 2;
    say(s, `You ford the icy river — the current batters you for 2 (HP ${Math.max(0, s.player.hp)}/${s.player.maxHp}). Bridges (=) are kinder.`);
    if (s.player.hp <= 0) { s.outcome = 'lose'; refreshEncounter(s); return; }
  }
  onEnterTile(s);
  endTurn(s);
}

function endTurn(s) {
  s.turn++;
  if (s.gearCooldown > 0) s.gearCooldown--;
  foeTurn(s);
  refreshEncounter(s);
}

// ---- frozen screenshot states (?shot=start|play|return|end) ------------

function applyShot(s, shot) {
  if (shot === 'start') {
    s.player.x += 3;
    say(s, 'A wolf watches from the pines (w). Get within 3 tiles and the tactical choice panel opens.');
  } else if (shot === 'play') {
    // Mid-climb on the glacier: gear earned, a wolf on the trail, a goat
    // closing — the encounter panel shows every tactical option with costs.
    s.regionIdx = 4;
    s.gear = new Set(['lantern', 'crampons']);
    s.player.hp = 14; s.stones = 4; s.tonics = 1; s.turn = 87; s.foesDefeated = 3;
    const r = region(s);
    let px = 17, py = 9;
    outer: for (let x = 14; x < 22; x++)
      for (let y = 2; y < H - 2; y++)
        if (r.grid[y][x] === '.') { px = x; py = y; break outer; }
    s.player.x = px; s.player.y = py;
    const wolf = makeFoe('w', px + 1, py);
    const goat = makeFoe('g', px + 2, Math.max(1, py - 2));
    const crow = makeFoe('c', px - 4, Math.max(1, py - 3));
    r.foes = [wolf, goat, crow];
    s.log = [
      'The glacier trail narrows. Crampons bite the ice (*) to the east — without them this gate is impassable.',
      'A wolf is on the firm trail with you; a rock-goat closes from the scree. Every choice costs something different.',
    ];
  } else if (shot === 'return') {
    s.gear = new Set(['lantern', 'crampons', 'rope']);
    s.player.hp = 11; s.stones = 2; s.tonics = 1; s.turn = 164; s.foesDefeated = 7;
    s.questDone = true; s.phase = 'return';
    applyReturnChange(s.world);
    const homeRegion = { rockfall: 2, river: 1, beasts: 3 }[s.world.change];
    s.regionIdx = homeRegion;
    const r = region(s);
    // Stand west of the change, on the trail, facing it.
    let px = 10, py = r.entry.y;
    for (let x = 8; x < 15; x++)
      for (let y = 1; y < H - 1; y++)
        if (r.grid[y][x] === '.') { px = x; py = y; }
    s.player.x = px; s.player.y = py;
    s.log = [
      s.world.quest.doneText,
      `Journey home — ${s.world.changeText}. The changed tiles are marked in red.`,
      'Same pass, new problem: the route you climbed no longer exists. Pick your way through.',
    ];
  } else if (shot === 'end') {
    s.gear = new Set(['lantern', 'crampons', 'rope']);
    s.player.hp = 9; s.stones = 1; s.tonics = 0; s.turn = 212; s.foesDefeated = 9;
    s.questDone = true; s.phase = 'return'; s.outcome = 'win';
    applyReturnChange(s.world);
    s.regionIdx = 0;
    const r = region(s);
    s.player.x = r.entry.x + 2; s.player.y = r.entry.y;
    s.log = ['Home. The pines bow. The mountain is answered.'];
  }
  refreshEncounter(s);
}

// ---- boot ----------------------------------------------------------------

const state = newGame(SEED);
if (SHOT) applyShot(state, SHOT); else refreshEncounter(state);
render(state, els);

document.addEventListener('keydown', (ev) => {
  const action = keyToAction(ev.key);
  if (!action) return;
  ev.preventDefault();
  if (action.type === 'restart') {
    location.search = `?seed=${SEED}`;
    return;
  }
  if (state.outcome) return;
  if (action.type === 'move') tryMove(state, action.dx, action.dy);
  else if (action.type === 'choice') doChoice(state, action.n);
  else if (action.type === 'wait') { say(state, 'You wait, listening to the wind.'); endTurn(state); }
  else if (action.type === 'tonic') { if (drinkTonic(state)) endTurn(state); }
  render(state, els);
});
