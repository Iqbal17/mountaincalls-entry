// render.js — drawing only. One job: turn game state into the map, the
// always-on side panel, the encounter/log strip, and the outcome card.
// It never mutates state; main.js owns every rule.

import { TILES, GEAR, W, H, clueFor } from './world.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function mapHtml(state) {
  const region = state.world.regions[state.regionIdx];
  const changed = new Set(
    (state.world.changedTiles || [])
      .filter((c) => c.region === state.regionIdx)
      .map((c) => c.x + ',' + c.y),
  );
  const foeAt = new Map();
  for (const f of region.foes) if (f.alive) foeAt.set(f.x + ',' + f.y, f);

  let html = '';
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const key = x + ',' + y;
      if (state.player.x === x && state.player.y === y) {
        html += '<span class="t-player">@</span>';
      } else if (foeAt.has(key)) {
        const f = foeAt.get(key);
        const cls = f.hp <= f.maxHp / 2 ? 't-enemy-weak' : 't-enemy';
        html += `<span class="${cls}">${esc(f.kind)}</span>`;
      } else {
        const glyph = region.grid[y][x];
        const tile = TILES[glyph] || { cls: '' };
        const cls = changed.has(key) && glyph !== 'R' ? 't-changed' : tile.cls;
        html += `<span class="${cls}">${esc(glyph)}</span>`;
      }
    }
    if (y < H - 1) html += '\n';
  }
  return html;
}

function panelHtml(state) {
  const { world, player } = state;
  const region = world.regions[state.regionIdx];
  const hpBlocks = '█'.repeat(Math.max(0, player.hp)) + '░'.repeat(Math.max(0, player.maxHp - player.hp));
  const gearLines = Object.entries(GEAR).map(([id, g]) => {
    const has = state.gear.has(id);
    return has
      ? `<span class="gear-on">✓ ${g.label}</span> — opens ${g.opens}`
      : `<span class="gear-off">✗ ${g.label}</span> — sleeps in region ${g.foundIn + 1}, opens ${g.opens}`;
  }).join('<br>');
  const questStatus = state.questDone
    ? '<span class="warn">DONE — now get home to region 1 (&lt;)</span>'
    : world.quest.goal;
  return `
    <h2>THE CLIMB</h2>
    <div>Seed <b>${state.seed}</b> · Turn <b>${state.turn}</b> · ${state.phase === 'return' ? '<span class="warn">JOURNEY HOME</span>' : 'OUTWARD CLIMB'}</div>
    <div class="big">Region ${state.regionIdx + 1}/9 — ${esc(region.name)}</div>
    <div>Hazard: ${esc(region.hazard)}</div>
    <h2>ADVENTURER @</h2>
    <div>HP <b>${player.hp}/${player.maxHp}</b> <span class="hpbar">${hpBlocks}</span></div>
    <div>Stones <b>${state.stones}</b> (throw: key 2) · Tonics <b>${state.tonics}</b> (drink: key 5)</div>
    <div>Foes driven off: <b>${state.foesDefeated}</b></div>
    <h2>QUEST — ${esc(world.quest.title.toUpperCase())}</h2>
    <div>${questStatus}</div>
    <div class="clue">${esc(clueFor(world, state.regionIdx))}</div>
    <h2>GEAR (gates it opens)</h2>
    <div>${gearLines}</div>
    <h2>LEGEND</h2>
    <div class="legend">@ you · w wolf · g rock-goat · c storm-crow · s cave-snake<br>
    . firm trail (safe) · , scree (slows beasts) · = bridge<br>
    ~ river · * ice · ; lantern-dark · v chasm · #/^ rock<br>
    T pine · + gear · o stones · ! tonic · ? clue · &gt; up · &lt; down</div>`;
}

function bottomHtml(state) {
  const controls = 'Move: arrows / WASD / vi keys (hjkl + yubn diagonals) · wait: . · tonic: q · new run same seed: r · change seed: ?seed=N';
  if (state.encounter && state.choices) {
    const f = state.encounter;
    const choices = state.choices.map((c) =>
      `<div class="choice"><b>[${c.key}] ${esc(c.label)}</b> — ${esc(c.detail)} <span class="cost">${esc(c.cost)}</span></div>`,
    ).join('');
    return `<h2>⚔ ENCOUNTER — ${esc(f.name)} (HP ${f.hp}/${f.maxHp}) is on you. Choose:</h2>
      <div>${esc(state.footing)}</div>
      <div class="choices">${choices}</div>`;
  }
  const lines = state.log.slice(-3).map((l, i, a) =>
    `<div class="log${i < a.length - 1 ? ' old' : ''}">${esc(l)}</div>`).join('');
  return `${lines}<div class="controls">${controls}</div>`;
}

const MOUNTAIN_ART = [
  '        /\\        ',
  '       /  \\  /\\   ',
  '   /\\ / ^^ \\/  \\  ',
  '  /  \\/    \\    \\ ',
  ' / @  \\  .   \\  . \\',
].join('\n');

function outcomeHtml(state) {
  const win = state.outcome === 'win';
  const title = win ? 'THE MOUNTAIN ANSWERED' : 'THE MOUNTAIN KEEPS YOU';
  const story = win
    ? `${state.world.quest.doneText} You came home over a changed pass, and the trailhead pines bow as you pass.`
    : `Your lantern gutters out in ${esc(state.world.regions[state.regionIdx].name)}. The pass keeps its secret — this seed, at least.`;
  return `<div class="card">
    <div class="art">${esc(MOUNTAIN_ART)}</div>
    <h2>${win ? '★ ' : '✝ '}${title}</h2>
    <div>${story}</div>
    <div class="stats">Quest: ${esc(state.world.quest.title)} — ${state.questDone ? 'completed' : 'unfinished'}<br>
    Seed ${state.seed} · ${state.turn} turns · ${state.foesDefeated} foes driven off · HP ${Math.max(0, state.player.hp)}/${state.player.maxHp}<br>
    Gear carried home: ${[...state.gear].map((g) => GEAR[g].label).join(', ') || 'none'}</div>
    <div class="again">Press <b>r</b> to climb seed ${state.seed} again, or open <b>?seed=N</b> for a new mountain.</div>
  </div>`;
}

export function render(state, els) {
  const region = state.world.regions[state.regionIdx];
  els.title.innerHTML =
    `Region ${state.regionIdx + 1}/9 · ${esc(region.name)} ` +
    `<span class="hazard">— ${esc(region.hazard)}${region.gate ? ` · gate: ${region.gate}` : ''}</span>`;
  els.map.innerHTML = mapHtml(state);
  els.panel.innerHTML = panelHtml(state);
  els.bottom.innerHTML = bottomHtml(state);
  els.bottom.className = state.encounter && state.choices ? 'encounter' : '';
  if (state.phase === 'return' && state.outcome === null) {
    els.banner.textContent = '↩ JOURNEY HOME — ' + state.world.changeText + '.';
    els.banner.className = 'show';
  } else {
    els.banner.className = '';
    els.banner.textContent = '';
  }
  if (state.outcome) {
    els.outcome.innerHTML = outcomeHtml(state);
    els.outcome.className = 'show';
  } else {
    els.outcome.className = '';
    els.outcome.innerHTML = '';
  }
}
