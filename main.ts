// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
// My own implementation of Herbert Kociemba's two-phase algorithm, written
// from scratch for this entry. Node 22, standard library only, no network,
// deterministic: the search is bounded by a fixed node budget, never the clock.
//
// Usage: node main.ts  (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt)
// Local test: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces in Kociemba order. A facelet string is 54 letters, faces U, R, F, D,
// L, B, nine facelets each, read row by row as the face is seen from outside
// (U up for R, F, L and B; F at the bottom of U's picture, F at the top of D's).
// The solved cube is U*9 R*9 F*9 D*9 L*9 B*9. Centres never move.

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR,
// DF, DL, DB, FR, FL, BL, BR. A move is face*3 + power (0 quarter, 1 half,
// 2 counter-quarter). The six face turns as cubie permutations and orientation
// changes: new[dest] = old[perm[dest]], orientation adds ori[dest].
// (This is the task's own move definition: the 18 moves of cube.txt.)
const BASIC = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions (0-based in the 54-letter string) of each corner and edge.
const F = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube in cubie form: cp/co (8 corners), ep/eo (12 edges). */
class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  /** Apply one face turn (a BASIC entry) to this cube. */
  applyFace(m) {
    const ncp = new Array(8);
    const nco = new Array(8);
    for (let i = 0; i < 8; i++) {
      ncp[i] = this.cp[m.cp[i]];
      nco[i] = (this.co[m.cp[i]] + m.co[i]) % 3;
    }
    const nep = new Array(12);
    const neo = new Array(12);
    for (let i = 0; i < 12; i++) {
      nep[i] = this.ep[m.ep[i]];
      neo[i] = (this.eo[m.ep[i]] + m.eo[i]) % 2;
    }
    this.cp = ncp; this.co = nco; this.ep = nep; this.eo = neo;
    return this;
  }
  /** Apply move number m (face*3 + power). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.applyFace(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  /** The facelet string of this cube. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++)
      for (let n = 0; n < 3; n++)
        out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++)
      for (let n = 0; n < 2; n++)
        out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  /** The cube a facelet string names, or null when it names none a cube can be in. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- coordinates
// Kociemba's coordinates, each a bijection from a cube's state to an index.
// twist (corner orientation, 0..2186), flip (edge orientation, 0..2047),
// FRtoBR (the four middle-slice edges: which positions they hold and in what
// order, 0..11879; its high part, FRtoBR/24, is the "slice" 0..494, and 0 means
// all four are in the middle slice), URFtoDLF (corners 0..5, 0..20159),
// URtoUL and UBtoDF (edges 0..2 and 3..5, 0..1319 each), URtoDF (edges 0..5,
// 0..20159 once the cube is in the two-phase subgroup). parity is the corner
// permutation's parity (0 even, 1 odd).

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) {
    t[n] = [];
    for (let k = 0; k <= 12; k++) t[n][k] = k < 0 || k > n ? 0 : k === 0 || k === n ? 1 : t[n - 1][k - 1] + t[n - 1][k];
  }
  return t;
})();
const Cnk = (n, k) => (n < 0 || k < 0 || k > n ? 0 : CNK[n][k]);

// Lehmer code of a permutation (a bijection onto 0..k!-1).
function lehmerEncode(seq, start) {
  const k = seq.length;
  let b = 0;
  const used = new Array(k).fill(false);
  for (let i = 0; i < k; i++) {
    let L = 0;
    for (let v = 0; v < seq[i] - start; v++) if (!used[v]) L++;
    b += L * FACT[k - 1 - i];
    used[seq[i] - start] = true;
  }
  return b;
}
function lehmerDecode(b, start, k) {
  const seq = new Array(k);
  const avail = [];
  for (let v = start; v < start + k; v++) avail.push(v);
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    const idx = (b / f) | 0;
    b %= f;
    seq[i] = avail[idx];
    avail.splice(idx, 1);
  }
  return seq;
}

// A "subset permutation" coordinate: which positions hold cubies start..end
// (a combination index) and in what order (a Lehmer index). fromEnd counts
// the combination from the far end, so that index 0 means the subset sits in
// the last positions (used for FRtoBR, where 0 means the middle slice is in
// place). Returns a*fact(k) + b.
function subsetGet(perm, start, end, nPos, fromEnd) {
  const k = end - start + 1;
  const pos = [];
  const our = [];
  for (let j = 0; j < nPos; j++) {
    if (perm[j] >= start && perm[j] <= end) {
      pos.push(j);
      our.push(perm[j]);
    }
  }
  let a = 0;
  if (fromEnd) {
    for (let i = 0; i < k; i++) a += Cnk(nPos - 1 - pos[k - 1 - i], i + 1);
  } else {
    for (let i = 0; i < k; i++) a += Cnk(pos[i], i + 1);
  }
  return a * FACT[k] + lehmerEncode(our, start);
}
function subsetSet(perm, start, end, nPos, fromEnd, index) {
  const k = end - start + 1;
  const b = index % FACT[k];
  let a = (index / FACT[k]) | 0;
  const our = lehmerDecode(b, start, k);
  for (let j = 0; j < nPos; j++) perm[j] = -1;
  let x = k - 1;
  if (fromEnd) {
    for (let j = 0; j < nPos && x >= 0; j++) {
      const c = Cnk(nPos - 1 - j, x + 1);
      if (a >= c) {
        perm[j] = our[k - 1 - x];
        a -= c;
        x--;
      }
    }
  } else {
    for (let j = nPos - 1; j >= 0 && x >= 0; j--) {
      const c = Cnk(j, x + 1);
      if (a >= c) {
        perm[j] = our[x];
        a -= c;
        x--;
      }
    }
  }
  return perm;
}

const twistGet = (c) => {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
  return v;
};
const twistSet = (c, v) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = v % 3;
    parity += c.co[i];
    v = (v / 3) | 0;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
};
const flipGet = (c) => {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
  return v;
};
const flipSet = (c, v) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = v % 2;
    parity += c.eo[i];
    v = (v / 2) | 0;
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
};
const frtobrGet = (c) => subsetGet(c.ep, 8, 11, 12, true);
const frtobrSet = (c, v) => subsetSet(c.ep, 8, 11, 12, true, v);
const urftodlfGet = (c) => subsetGet(c.cp, 0, 5, 8, false);
const urftodlfSet = (c, v) => subsetSet(c.cp, 0, 5, 8, false, v);
const urtoulGet = (c) => subsetGet(c.ep, 0, 2, 12, false);
const urtoulSet = (c, v) => subsetSet(c.ep, 0, 2, 12, false, v);
const ubtodfGet = (c) => subsetGet(c.ep, 3, 5, 12, false);
const ubtodfSet = (c, v) => subsetSet(c.ep, 3, 5, 12, false, v);
const urtodfGet = (c) => subsetGet(c.ep, 0, 5, 12, false);
const urtodfSet = (c, v) => subsetSet(c.ep, 0, 5, 12, false, v);
const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};
// A quarter turn (power 0 or 2) flips corner parity; a half turn does not.
const parityAfter = (parity, m) => parity ^ (m % 3 === 1 ? 0 : 1);

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880;
const N_SLICE = 495;
const N_SLICE_PERM = 24;
const N_URFTODLF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;
const N_URTODF = 20160;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2 (they keep the
 *  middle slice in place). */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// ---------------------------------------------------------------- move tables
// For each coordinate, table[coord * 18 + move] = the coordinate after the move.

function buildMoveTable(size, get, set) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    set(cube, i);
    for (let face = 0; face < 6; face++) {
      for (let p = 0; p < 3; p++) {
        cube.applyFace(BASIC[face]);
        table[i * 18 + face * 3 + p] = get(cube);
      }
      cube.applyFace(BASIC[face]); // fourth turn: back to the set state
    }
  }
  return table;
}

const T = {};
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(N_TWIST, twistGet, twistSet);
  T.flip = buildMoveTable(N_FLIP, flipGet, flipSet);
  T.frtobr = buildMoveTable(N_FRTOBR, frtobrGet, frtobrSet);
  T.urftodlf = buildMoveTable(N_URFTODLF, urftodlfGet, urftodlfSet);
  T.urtoul = buildMoveTable(N_URTOUL, urtoulGet, urtoulSet);
  T.ubtodf = buildMoveTable(N_UBTODF, ubtodfGet, ubtodfSet);
  T.urtodf = buildMoveTable(N_URTODF, urtodfGet, urtodfSet);
  // Merge URtoUL + UBtoDF into URtoDF, valid once the cube is in the subgroup
  // (then both are under 336: three edges in eight places). -1 when the two
  // halves claim the same place.
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      urtoulSet(a, x);
      ubtodfSet(b, y);
      let bad = false;
      const ep = new Array(12).fill(-1);
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] !== -1) {
          if (ep[i] !== -1) { bad = true; break; }
          ep[i] = a.ep[i];
        }
        if (b.ep[i] !== -1) {
          if (ep[i] !== -1) { bad = true; break; }
          ep[i] = b.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : urtodfGet({ ep });
    }
  }
  T.ready = true;
}

// ---------------------------------------------------------------- pruning tables
// Breadth-first distances from the solved state, over the coordinate pairs
// the search prunes with. dist1 is the phase-1 distance (how far the cube is
// from the subgroup), dist2 the phase-2 distance (how far inside the subgroup
// it is from solved). A table entry of 255 means unreachable (never queried:
// the search only reaches states the breadth-first search reaches).

function buildPruning(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i];
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (j >= 0 && j < size && table[j] === 255) {
        table[j] = d + 1;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

function initPruning() {
  if (T.pruningReady) return;
  // The middle-slice positions after a move depend only on the positions
  // before it, not on which slice cubie sits where, so the representative
  // with slice-permutation 0 gives the new slice.
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frtobr[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, ALL_MOVES, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frtobr[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
  });
  // Inside the subgroup the middle slice is in place, so the FRtoBR
  // coordinate is just its permutation (0..23) and the move table on it is
  // the new permutation.
  T.sliceURFtoDLFParity = buildPruning(N_SLICE_PERM * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_PERM;
    const c = (i / 2 / N_SLICE_PERM) | 0;
    return (T.urftodlf[c * 18 + m] * N_SLICE_PERM + T.frtobr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceURtoDFParity = buildPruning(N_SLICE_PERM * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_PERM;
    const c = (i / 2 / N_SLICE_PERM) | 0;
    return (T.urtodf[c * 18 + m] * N_SLICE_PERM + T.frtobr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.pruningReady = true;
}

// Moves allowed after a move of face `last` (6 = none yet): never the same
// face twice running, and opposite faces only in the order U D, R L, F B
// (the other order reaches the same states, so it is skipped).
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  const n1 = [];
  const n2 = [];
  for (let face = 0; face < 6; face++) {
    if (last !== 6 && (face === last || face === last - 3)) continue;
    for (let p = 0; p < 3; p++) n1.push(face * 3 + p);
  }
  for (const m of MOVES2) {
    const face = (m / 3) | 0;
    if (last !== 6 && (face === last || face === last - 3)) continue;
    n2.push(m);
  }
  NEXT1[last] = n1;
  NEXT2[last] = n2;
}

// ---------------------------------------------------------------- the search
// Two-phase search with iterative deepening. Phase 1 brings the cube into the
// subgroup (oriented edges and corners, middle-slice edges in the middle
// slice); phase 2 solves inside it with the ten subgroup moves. The search
// keeps the shortest solution it finds and stops when a fixed node budget is
// spent, so it is deterministic and never reads the clock.

const MAX_LENGTH = 22;
const NODES_PER_CUBE = 20000000;

function solveCube(cube, nodeBudget) {
  initTables();
  initPruning();
  const flip0 = flipGet(cube);
  const twist0 = twistGet(cube);
  const frtobr0 = frtobrGet(cube);
  const slice0 = (frtobr0 / N_SLICE_PERM) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = urftodlfGet(cube);
  const urtoul0 = urtoulGet(cube);
  const ubtodf0 = ubtodfGet(cube);

  const twistT = T.twist;
  const flipT = T.flip;
  const frtobrT = T.frtobr;
  const urftodlfT = T.urftodlf;
  const urtoulT = T.urtoul;
  const ubtodfT = T.ubtodf;
  const urtodfT = T.urtodf;
  const mergeT = T.merge;
  const sliceFlipT = T.sliceFlip;
  const sliceTwistT = T.sliceTwist;
  const sliceURtoDFT = T.sliceURtoDFParity;
  const sliceURFtoDLFT = T.sliceURFtoDLFParity;

  const dist1 = (flip, twist, slice) => {
    const a = sliceFlipT[flip * N_SLICE + slice];
    const b = sliceTwistT[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (urtodf, urftodlf, frtobr, parity) => {
    const a = sliceURtoDFT[(urtodf * N_SLICE_PERM + frtobr) * 2 + parity];
    const b = sliceURFtoDLFT[(urftodlf * N_SLICE_PERM + frtobr) * 2 + parity];
    return a > b ? a : b;
  };

  const path = new Int8Array(64);
  let best = null;
  let bestLen = MAX_LENGTH + 1;
  let spent = 0;
  let stop = false;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urtodfT[urtodf * 18 + m], urftodlfT[urftodlf * 18 + m], frtobrT[frtobr * 18 + m], parityAfter(parity, m), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = urftodlfT[urftodlf * 18 + m];
      frtobr = frtobrT[frtobr * 18 + m];
      parity = parityAfter(parity, m);
      urtoul = urtoulT[urtoul * 18 + m];
      ubtodf = ubtodfT[ubtodf * 18 + m];
    }
    const urtodf = mergeT[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[flip * 18 + m], twistT[twist * 18 + m], (frtobrT[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: spent };
}

// ---------------------------------------------------------------- driver
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
initPruning();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let result = solveCube(cube, NODES_PER_CUBE);
  if (result.moves === null) result = solveCube(cube, NODES_PER_CUBE * 10);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (result.moves ?? []).map(moveName).join(' ') + '\n');
}
