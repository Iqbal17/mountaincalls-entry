// input.js — keyboard translation only. One job: turn a key press into a
// game action object. Arrows, WASD, and vi keys all move; number keys pick
// tactical choices during an encounter.

const MOVES = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
  y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
  K: [0, -1], J: [0, 1], H: [-1, 0], L: [1, 0],
  Y: [-1, -1], U: [1, -1], B: [-1, 1], N: [1, 1],
};

export function keyToAction(key) {
  if (key in MOVES) {
    const [dx, dy] = MOVES[key];
    return { type: 'move', dx, dy };
  }
  if (key >= '1' && key <= '5') return { type: 'choice', n: Number(key) };
  if (key === '.' || key === ' ') return { type: 'wait' };
  if (key === 'q' || key === 'Q') return { type: 'tonic' };
  if (key === 'r' || key === 'R') return { type: 'restart' };
  return null;
}
