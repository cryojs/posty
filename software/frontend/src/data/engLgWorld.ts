import type { Activity, Furniture, FurnitureKind, SeatingArea, SimWorld, Walker } from '../robot/world';

/**
 * The ENG lower ground floor on hackathon day, for the demo robot: the furniture and
 * people the architect's drawing leaves out. Meters in the map frame (+x south along
 * the building, +y east), like engLg.ts. The room fixtures (tables, shelves, whiteboards…)
 * are drawn on the floor plan; chairs, bins, signs and people are not, and only the
 * lidar finds them. The robot's camera shows everything.
 *
 * engLgWorld.test.ts checks that every piece stands on open floor, every walk is clear
 * and every room can still be reached.
 */

const N = Math.PI / 2; // facing +y
const S = -Math.PI / 2; // facing -y
const E = 0; // facing +x
const W = Math.PI; // facing -x

const SHIRTS = ['#d64534', '#2f5aa8', '#3f7d4e', '#e8913a', '#7a4fa0', '#1f2a44', '#c89f6d', '#e6c84a', '#4fa3a5', '#f2a7c3', '#8a93a6', '#ffffff'];
const HI_VIS = '#e6ef3a';

const furniture: Furniture[] = [];
const people: Walker[] = [];
let shirt = 0;
const nextShirt = () => SHIRTS[shirt++ % SHIRTS.length];

function put(kind: FurnitureKind, x: number, y: number, w: number, h: number, extra: Partial<Furniture> = {}) {
  furniture.push({ kind, floor: 0, center: { x, y }, w, h, ...extra });
}

/** Something on a wall: a whiteboard, a screen, a noticeboard. `facing` is the way it faces into the room. */
function onWall(kind: 'whiteboard' | 'screen' | 'noticeboard', x: number, y: number, length: number, facing: number, name: string = kind) {
  const across = Math.abs(Math.sin(facing)) > 0.5;
  put(kind, x, y, across ? length : 0.08, across ? 0.08 : length, { facing, mounted: true, name });
}

function sit(x: number, y: number, facing: number, activity: Activity = 'type', who = nextShirt()) {
  people.push({ floor: 0, route: [{ x, y }], sitting: true, facing, activity, shirt: who });
}

function stand(x: number, y: number, facing: number, activity: Activity = 'talk', who = nextShirt()) {
  people.push({ floor: 0, route: [{ x, y }], facing, activity, shirt: who });
}

function walk(route: [number, number][], speed: number, activity?: Activity) {
  people.push({ floor: 0, route: route.map(([x, y]) => ({ x, y })), speed, activity, shirt: nextShirt() });
}

function chair(x: number, y: number, facing: number, taken: boolean | Activity = false) {
  put('chair', x, y, 0.45, 0.45, { facing, name: 'chair' });
  if (taken) sit(x, y, facing, taken === true ? 'type' : taken);
}

/** People standing in a little circle, chatting. */
function group(x: number, y: number, n: number, radius = 0.55) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.4;
    stand(x + Math.cos(a) * radius, y + Math.sin(a) * radius, a + Math.PI, i === 2 ? 'phone' : 'talk');
  }
}

/** A round café table with a chair on each side; `who` says which seats are taken (E, N, W, S). */
function cafe(x: number, y: number, who: boolean[]) {
  put('round-table', x, y, 0.8, 0.8, { name: 'table' });
  const seats: [number, number, number][] = [
    [x + 0.65, y, W],
    [x, y + 0.65, S],
    [x - 0.65, y, E],
    [x, y - 0.65, N],
  ];
  seats.forEach(([cx, cy, face], i) => chair(cx, cy, face, who[i] && 'talk'));
}

/** A long table (two tables end to end along x) with three chairs a side; `who` marks the busy seats, north side first. */
function hackTable(x: number, y: number, who: boolean[]) {
  put('table', x - 0.9, y, 1.8, 0.75, { name: 'table' });
  put('table', x + 0.9, y, 1.8, 0.75, { name: 'table' });
  [-1.2, 0, 1.2].forEach((dx, i) => {
    chair(x + dx, y + 0.62, S, who[i]);
    chair(x + dx, y - 0.62, N, who[i + 3]);
  });
}

/** A row of computer desks along x, screens facing `facing`; chairs on that side, `who` marks who's in. */
function deskRow(x0: number, count: number, y: number, facing: number, who: boolean[]) {
  const side = Math.sin(facing) > 0 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const x = x0 + i * 2 + 1;
    put('computer-desk', x, y, 2, 0.75, { facing, name: 'desk' });
    chair(x - 0.5, y + side * 0.62, facing + Math.PI, who[i * 2] ?? false);
    chair(x + 0.5, y + side * 0.62, facing + Math.PI, who[i * 2 + 1] ?? false);
  }
}

// ======================================================================= west end

// ---- north lobby: info desk and the welcome sign ----
put('counter', 2.15, 15.75, 0.7, 1.6, { facing: E, name: 'info desk' });
stand(1.45, 15.75, E, 'talk', HI_VIS);
put('easel', 4.3, 17.6, 0.6, 0.5, { facing: S, name: 'welcome sign' });
put('planter', 3.35, 14.9, 0.6, 0.6, { name: 'plant' });

// ---- the corridor past rooms A, B, G, H ----
put('bin', 7.2, 18.05, 0.45, 0.45, { name: 'bin' });
put('recycling', 7.75, 18.05, 0.45, 0.45, { name: 'recycling bin' });
put('bench', 10.4, 15.15, 1.8, 0.45, { facing: N, name: 'bench' });
sit(10.0, 15.15, N, 'phone');
put('locker', 16.8, 15.05, 4.2, 0.45, { facing: N, name: 'lockers' });
put('fountain', 27.5, 18.12, 0.5, 0.35, { name: 'water fountain' });
put('easel', 30.5, 16.6, 0.6, 0.5, { facing: S, name: 'poster stand' });
put('wet-floor', 33.6, 16.3, 0.3, 0.3, { name: 'wet floor sign' });
onWall('noticeboard', 19.0, 18.42, 1.4, S);
onWall('noticeboard', 23.3, 14.82, 1.2, N);
stand(19.0, 17.8, N, 'read');

// ---- room A: a lecture on ----
onWall('whiteboard', 8.6, 20.35, 3.2, N);
stand(10.6, 21.6, N, 'present');
put('podium', 7.0, 21.2, 0.6, 0.6, { facing: N, name: 'podium' });

// ---- room B: the delivery room, people gathering at the front ----
onWall('screen', 19.4, 20.35, 3.0, N);
put('podium', 21.2, 22.2, 0.6, 0.6, { facing: N, name: 'podium' });
group(18.0, 22.4, 3, 0.5);
put('backpack', 23.0, 21.0, 0.35, 0.3, { name: 'backpack' });

// ---- rooms G and H: classes facing north ----
onWall('whiteboard', 16.8, 13.85, 3.0, S);
stand(14.8, 11.4, S, 'present');
onWall('whiteboard', 29.2, 13.85, 3.0, S);
stand(31.0, 11.6, S, 'write');
put('cart', 26.8, 12.6, 0.8, 0.45, { name: 'cart' });

// ---- the café in the south-west corner ----
put('counter', 2.4, 4.6, 0.8, 3.2, { facing: E, name: 'café counter' });
put('counter', 2.4, 2.4, 0.8, 1.0, { facing: E, name: 'cake case' });
stand(1.5, 4.0, E, 'talk', '#3a4563');
stand(1.5, 5.4, E, 'build', '#3a4563');
onWall('noticeboard', 0.95, 4.6, 2.4, E, 'menu board');
stand(3.4, 4.6, W, 'talk');
stand(4.0, 4.9, W, 'phone');
stand(4.6, 5.3, W, 'talk');
cafe(6.6, 2.8, [true, false, true, false]);
cafe(9.0, 2.8, [false, true, false, true]);
cafe(6.6, 5.6, [true, true, false, false]);
cafe(9.0, 5.6, [false, false, false, false]);
cafe(8.0, 9.0, [true, false, true, true]);
put('planter', 9.95, 4.2, 0.6, 0.6, { name: 'plant' });
put('bin', 10.0, 7.6, 0.45, 0.45, { name: 'bin' });

// ======================================================================= the atrium

put('table', 44, 16.6, 1.8, 0.7, { name: 'sign-in table' });
chair(43.4, 17.2, S, 'talk');
chair(44.6, 17.2, S, 'type');
stand(44.0, 15.75, N, 'talk');
stand(44.1, 15.1, N, 'phone');
stand(43.9, 14.45, N, 'talk');
cafe(39.5, 12.0, [true, false, false, true]);
cafe(42.8, 12.2, [false, true, true, false]);
put('vending', 36.85, 13.75, 0.8, 0.8, { facing: E, name: 'vending machine' });
put('vending', 37.75, 13.75, 0.8, 0.8, { facing: E, name: 'vending machine' });
put('table', 55, 16.2, 1.8, 0.7, { name: 'sponsor booth' });
stand(54.5, 16.85, S, 'talk', '#2f5aa8');
stand(55.5, 16.85, S, 'present', '#2f5aa8');
stand(55.0, 15.35, N, 'talk');
put('sofa', 62.5, 13.5, 0.8, 2.0, { facing: W, name: 'sofa' });
put('table', 61.4, 13.5, 0.6, 1.0, { name: 'coffee table' });
sit(62.5, 13.0, W, 'read');
sit(62.5, 14.0, W, 'phone');
put('planter', 39.2, 17.9, 0.6, 0.6, { name: 'plant' });
put('planter', 60.3, 17.9, 0.6, 0.6, { name: 'plant' });
stand(66, 16.3, Math.PI * 0.2);
stand(66.7, 16.7, Math.PI * 1.2);

// ---- lecture halls C and D: a talk in each ----
onWall('screen', 43.0, 20.0, 5.0, N);
stand(39.8, 21.4, N, 'present');
onWall('screen', 61.5, 20.0, 5.0, N);
stand(58.4, 21.6, N, 'present');

// ======================================================================= south of the atrium

// ---- computer lab: three rows of desks, a class facing north ----
deskRow(37.6, 4, 3.3, S, [true, true, false, true, true, false, true, true]);
deskRow(37.6, 4, 5.2, S, [false, true, true, true, false, false, true, true]);
deskRow(37.6, 4, 7.1, S, [true, false, true, true, true, true, false, true]);
onWall('whiteboard', 41.5, 8.75, 3.2, S);
stand(43.6, 8.0, S, 'present');
walk([[37.0, 4.0], [46.0, 4.0]], 0.4, 'talk');

// ---- the library: shelves, study tables ----
put('shelf', 50.4, 2.4, 2.4, 0.4, { facing: N, name: 'bookshelf' });
put('shelf', 53.2, 2.4, 2.4, 0.4, { facing: N, name: 'bookshelf' });
put('shelf', 56.0, 2.4, 2.4, 0.4, { facing: N, name: 'bookshelf' });
put('shelf', 58.7, 4.6, 0.4, 2.4, { facing: W, name: 'bookshelf' });
put('shelf', 58.7, 7.2, 0.4, 2.4, { facing: W, name: 'bookshelf' });
for (const [x, y, who] of [
  [50.6, 5.0, [true, false, true, false]],
  [54.4, 5.0, [false, true, true, true]],
  [52.5, 7.4, [true, true, false, false]],
] as [number, number, boolean[]][]) {
  put('table', x, y, 1.8, 0.9, { name: 'study table' });
  chair(x - 0.45, y + 0.7, S, who[0] && 'read');
  chair(x + 0.45, y + 0.7, S, who[1] && 'read');
  chair(x - 0.45, y - 0.7, N, who[2] && 'type');
  chair(x + 0.45, y - 0.7, N, who[3] && 'read');
}
put('armchair', 48.4, 6.0, 0.8, 0.8, { facing: E, name: 'armchair' });
sit(48.4, 6.0, E, 'read');
put('planter', 48.3, 8.15, 0.6, 0.6, { name: 'plant' });
stand(57.6, 3.0, S, 'read');

// ---- the robotics lab: workbenches, a test mat with a robot on it ----
put('lab-bench', 63.4, 1.75, 2.4, 0.75, { facing: N, name: 'workbench' });
put('lab-bench', 66.2, 1.75, 2.4, 0.75, { facing: N, name: 'robot arm bench' });
put('lab-bench', 68.9, 1.75, 2.4, 0.75, { facing: N, name: 'workbench' });
chair(63.0, 2.45, S, 'build');
stand(66.0, 2.55, S, 'build');
put('mat', 66.5, 5.6, 3.6, 3.0, { flat: true, name: 'test mat' });
put('prototype', 66.0, 5.8, 0.45, 0.4, { facing: N, name: 'test robot' });
for (const [x, y] of [
  [64.9, 4.3],
  [68.1, 4.3],
  [64.9, 6.9],
  [68.1, 6.9],
])
  put('cone', x, y, 0.3, 0.3, { name: 'cone' });
stand(63.7, 6.0, E, 'type');
stand(69.4, 5.2, W, 'talk');
put('shelf', 62.0, 5.6, 0.4, 2.4, { facing: E, name: 'parts shelf' });
put('shelf', 72.1, 6.4, 0.4, 2.0, { facing: W, name: 'tool cabinet' });

// ---- storage next door ----
put('crate', 78.7, 5.2, 1.1, 1.0, { name: 'crates' });
put('crate', 78.45, 6.5, 1.1, 1.0, { name: 'crates' });
put('crate', 75.0, 4.6, 1.0, 1.0, { name: 'crate' });
put('cart', 74.2, 12.0, 0.8, 0.45, { name: 'cart' });
walk([[74.5, 8.0], [78.0, 12.5]], 0.6, 'build');

// ======================================================================= east corridor and rooms

put('bin', 79, 16.05, 0.45, 0.45, { name: 'bin' });
put('bench', 92, 16.05, 1.6, 0.45, { facing: N, name: 'bench' });
sit(91.6, 16.05, N, 'phone');
put('cart', 88.5, 18.05, 0.8, 0.45, { name: 'cart' });
put('locker', 84.4, 18.15, 3.0, 0.45, { facing: S, name: 'lockers' });
onWall('noticeboard', 95.5, 18.42, 1.4, S);

// ---- room E: a team mid-sprint ----
put('table', 85.0, 24.0, 3.6, 1.2, { name: 'meeting table' });
chair(83.8, 24.85, S, 'type');
chair(85.0, 24.85, S, 'talk');
chair(86.2, 24.85, S, 'type');
chair(83.8, 23.15, N, 'type');
chair(85.0, 23.15, N, false);
chair(86.2, 23.15, N, 'talk');
chair(82.6, 24.0, E, 'read');
chair(87.4, 24.0, W, false);
onWall('whiteboard', 84.5, 26.0, 2.8, S);
stand(83.4, 25.55, N, 'write');
put('shelf', 80.2, 22.6, 0.4, 2.4, { facing: E, name: 'bookshelf' });
put('tv', 89.7, 22.6, 0.45, 1.4, { facing: W, name: 'TV' });
put('planter', 89.6, 20.2, 0.6, 0.6, { name: 'plant' });
put('backpack', 82.7, 22.8, 0.35, 0.3, { name: 'backpack' });
put('backpack', 87.6, 25.2, 0.35, 0.3, { name: 'backpack' });
walk([[82.0, 20.4], [88.0, 20.4]], 0.5, 'phone');

// ---- room F: the makerspace ----
put('lab-bench', 93.2, 25.6, 2.4, 0.75, { facing: S, name: 'workbench' });
put('lab-bench', 96.4, 25.65, 2.4, 0.75, { facing: S, name: 'soldering bench' });
put('lab-bench', 100.55, 23.4, 0.75, 2.4, { facing: W, name: 'workbench' });
stand(93.0, 24.95, N, 'build');
stand(96.8, 24.95, N, 'build');
stand(99.8, 23.0, E, 'build');
put('printer3d', 91.55, 25.1, 0.6, 0.6, { name: '3D printer' });
put('table', 93.6, 22.4, 1.6, 0.8, { name: 'build table' });
put('prototype', 93.6, 22.4, 0.45, 0.4, { facing: S, mounted: true, name: 'cardboard Posty' });
stand(93.6, 21.6, N, 'build');
stand(92.4, 22.4, E, 'talk');
put('shelf', 91.05, 21.4, 0.4, 1.8, { facing: E, name: 'parts shelf' });
put('crate', 99.2, 20.3, 0.8, 0.7, { name: 'crate' });

// ---- the lounge above E and F: ping-pong, sofas, snacks ----
put('pingpong', 85.0, 30.5, 2.74, 1.52, { name: 'ping-pong table' });
stand(83.0, 30.5, E, 'play');
stand(87.0, 30.5, W, 'play');
stand(85.0, 32.4, S, 'talk');
stand(85.6, 28.5, N, 'talk');
put('sofa', 90.5, 32.75, 2.0, 0.8, { facing: S, name: 'sofa' });
put('sofa', 93.0, 32.75, 2.0, 0.8, { facing: S, name: 'sofa' });
put('table', 91.8, 31.6, 1.2, 0.6, { name: 'coffee table' });
sit(90.0, 32.75, S, 'talk');
sit(91.0, 32.75, S, 'phone');
sit(93.4, 32.75, S, 'read');
put('armchair', 89.6, 30.4, 0.8, 0.8, { facing: E, name: 'armchair' });
sit(89.6, 30.4, E, 'talk');
put('beanbag', 92.4, 29.2, 0.8, 0.8, { facing: N, name: 'beanbag' });
put('beanbag', 93.6, 28.6, 0.8, 0.8, { facing: N, name: 'beanbag' });
sit(92.4, 29.2, N, 'phone');
put('vending', 81.0, 32.85, 0.9, 0.7, { facing: S, name: 'vending machine' });
put('vending', 82.1, 32.85, 0.9, 0.7, { facing: S, name: 'vending machine' });
group(88.0, 28.4, 3, 0.5);
onWall('screen', 101.0, 30.5, 2.0, W, 'TV');

// ======================================================================= south of the east corridor

/** A team's table with two chairs a side; `who` marks the busy seats, north side first. */
function pod(x: number, y: number, who: boolean[]) {
  put('table', x, y, 1.8, 1.2, { name: 'team table' });
  chair(x - 0.45, y + 0.82, S, who[0]);
  chair(x + 0.45, y + 0.82, S, who[1] && 'talk');
  chair(x - 0.45, y - 0.82, N, who[2]);
  chair(x + 0.45, y - 0.82, N, who[3] && 'read');
}

/** A one-person office: a desk against a wall, a chair, someone at it. */
function office(x: number, y: number, facing: number, activity: Activity) {
  put('computer-desk', x, y, 1.6, 0.7, { facing, name: 'desk' });
  const back = facing + Math.PI;
  chair(x + Math.cos(facing) * 0.6, y + Math.sin(facing) * 0.6, back, activity);
}

// ---- the capstone project lab: team pods, a rolling whiteboard ----
pod(82.5, 12.6, [true, true, false, true]);
pod(86.5, 12.6, [true, false, true, true]);
pod(82.5, 8.6, [false, true, true, false]);
pod(85.9, 9.4, [true, true, true, false]);
put('whiteboard', 90.9, 10.6, 0.6, 1.8, { facing: W, name: 'whiteboard' });
stand(90.1, 10.6, E, 'write');
stand(89.6, 11.6, E, 'talk');
put('sofa', 91.7, 13.8, 0.8, 2.0, { facing: W, name: 'sofa' });
sit(91.7, 14.3, W, 'phone');
put('shelf', 80.15, 6.6, 0.4, 2.4, { facing: E, name: 'shelf' });
walk([[84.4, 6.2], [84.4, 14.6]], 0.6, 'phone');

// ---- the grad office: rows of desks ----
deskRow(96.8, 4, 14.0, S, [true, false, true, true, false, true, false, false]);
deskRow(96.8, 4, 10.6, S, [false, true, true, false, true, true, true, false]);
deskRow(98.8, 3, 8.2, S, [true, true, false, true, false, true]); // the first desk's spot is a pillar
office(94.5, 12.45, S, 'type');

// ---- the small offices and the storeroom along the south wall ----
put('shelf', 82.0, 1.65, 2.4, 0.4, { facing: N, name: 'shelf' });
put('shelf', 84.45, 1.65, 2.4, 0.4, { facing: N, name: 'shelf' });
put('crate', 87.1, 2.6, 0.9, 0.9, { name: 'crate' });
office(90.4, 4.45, S, 'type');
put('shelf', 91.95, 2.5, 0.4, 1.6, { facing: W, name: 'shelf' });
office(94.6, 5.35, S, 'phone');
stand(93.6, 3.0, E, 'talk');
office(98.7, 2.0, N, 'type');
office(104.6, 2.0, N, 'read');
put('planter', 103.4, 5.3, 0.6, 0.6, { name: 'plant' });

// ---- rooms off the south corridor: a meeting, a quiet room, the mentors ----
put('table', 110.8, 15.0, 3.0, 1.2, { name: 'meeting table' });
for (const [dx, who] of [
  [-1, true],
  [0, false],
  [1, true],
] as [number, boolean][]) {
  chair(110.8 + dx, 15.82, S, who && 'talk');
  chair(110.8 + dx, 14.18, N, who || dx === 0);
}
onWall('screen', 107.35, 15.0, 2.0, E);
put('beanbag', 118.6, 14.3, 0.8, 0.8, { facing: N, name: 'beanbag' });
put('beanbag', 120.0, 14.1, 0.8, 0.8, { facing: N, name: 'beanbag' });
sit(118.6, 14.3, N, 'read');
put('sofa', 120.7, 16.1, 2.0, 0.7, { facing: S, name: 'sofa' });
sit(120.3, 16.1, S, 'phone');
cafe(129.6, 15.0, [true, true, false, false]);
cafe(132.0, 15.2, [false, true, true, false]);
onWall('whiteboard', 130.8, 13.45, 2.4, N);

// ======================================================================= the south end

// ---- the strong-floor lab: test rigs bolted down, people in hi-vis ----
put('rig', 118.0, 8.6, 3.0, 2.0, { fixed: true, name: 'test rig' });
put('rig', 122.5, 6.2, 2.4, 1.6, { fixed: true, name: 'test rig' });
stand(115.9, 8.6, E, 'talk', HI_VIS);
stand(120.0, 10.1, S, 'build', HI_VIS);
stand(121.0, 4.6, N, 'phone', HI_VIS);

// ---- the open area: the hacking floor ----
hackTable(111, 27, [true, true, false, false, true, true]);
hackTable(119, 27, [false, true, true, true, false, false]);
hackTable(127, 27, [true, false, true, false, true, false]);
hackTable(111, 30.2, [false, true, true, true, true, false]);
hackTable(119, 30.2, [true, true, false, false, false, true]);
hackTable(127, 30.2, [false, false, true, true, true, true]);
put('table', 120, 32.6, 2.4, 0.7, { name: 'snack table' });
stand(118.3, 32.6, E, 'talk');
stand(121.7, 32.6, W, 'phone');
onWall('screen', 133.65, 28.6, 3.6, W);
stand(132.7, 27.3, W, 'present');
put('whiteboard', 107.6, 29.4, 0.6, 1.8, { facing: E, name: 'whiteboard' });
put('beanbag', 132.8, 32.7, 0.8, 0.8, { facing: S, name: 'beanbag' });
sit(132.8, 32.7, S, 'type');
put('backpack', 113.5, 28.02, 0.35, 0.3, { name: 'backpack' });
put('backpack', 124.4, 26.3, 0.35, 0.3, { name: 'backpack' });

// ======================================================================= people on the move

walk([[9, 17.4], [36, 17.4]], 1.2);
walk([[34, 15.8], [5, 15.8]], 1.0);
walk([[39.5, 15.0], [57, 15.0], [58.5, 13.6], [50, 13.6]], 0.9);
walk([[47, 16.0], [60.5, 14.8]], 1.1, 'phone');
walk([[76, 17.2], [106, 17.2]], 1.3);
walk([[105, 16.6], [77, 16.6]], 1.0);
walk([[108, 17.7], [123, 17.7]], 1.1);
walk([[108.6, 25.6], [131.5, 25.6], [131.5, 31.9], [108.6, 31.9]], 0.8);
walk([[108.6, 28.6], [130, 28.6]], 1.0, 'talk');
walk([[5.3, 8.0], [5.3, 3.6]], 0.7);

/** Rooms of fixed seats in the drawing: on camera these are rows of desks with students, not walls. */
const seating: SeatingArea[] = [
  { floor: 0, kind: 'classroom', min: { x: 4.2, y: 22.6 }, max: { x: 12.6, y: 32.4 }, facing: S }, // room A
  { floor: 0, kind: 'classroom', min: { x: 15.2, y: 22.6 }, max: { x: 23.6, y: 32.4 }, facing: S }, // room B
  { floor: 0, kind: 'classroom', min: { x: 11.8, y: 2.2 }, max: { x: 21.8, y: 10.6 }, facing: N }, // room G
  { floor: 0, kind: 'classroom', min: { x: 24.2, y: 2.2 }, max: { x: 34.0, y: 10.6 }, facing: N }, // room H
  { floor: 0, kind: 'lecture', min: { x: 35.4, y: 22.9 }, max: { x: 50.9, y: 32.2 }, facing: S }, // lecture hall C
  { floor: 0, kind: 'lecture', min: { x: 53.6, y: 22.9 }, max: { x: 69.2, y: 32.2 }, facing: S }, // lecture hall D
];

export const engLgWorld: SimWorld = { furniture, people, seating };
