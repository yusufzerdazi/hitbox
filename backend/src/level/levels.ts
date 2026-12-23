
import Square from './square';
import Slope from './slope';
import Shape from './shape';
import Constants from '../constants';
import Level from './level';
import { ArraySchema } from '@colyseus/schema';
import Tree from './tree';
import House from './house';

// Build a rolling hill from a cosine profile: gentle at the foot, steep at the
// flank, gentle at the peak. Each segment becomes a Slope; a Square is added
// underneath any non-bottom segment so the hill reads as a solid mass rather
// than floating triangles.
function makeHill(
    startX: number,
    width: number,
    peakHeight: number,
    floorTop: number,
    segments: number = 8
): Shape[] {
    // Fills are emitted before slopes so they render *behind* the slope's
    // green strip — otherwise the fill would cover the strip's natural
    // overhang past the slope's bbox.
    const fills: Shape[] = [];
    const slopes: Shape[] = [];
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const x = startX + t * width;
        const y = floorTop - peakHeight * (1 - Math.cos(2 * Math.PI * t)) / 2;
        points.push({ x, y });
    }
    for (let i = 0; i < segments; i++) {
        const a = points[i];
        const b = points[i + 1];
        const w = b.x - a.x;
        if (Math.abs(a.y - b.y) < 0.5) continue;
        if (a.y > b.y) {
            // Going up-right: y decreases with x.
            slopes.push(new Slope(a.x, b.y, w, a.y - b.y, "up-right"));
            if (a.y < floorTop) {
                fills.push(new Square(a.x, a.y, w, floorTop - a.y, "hillfill"));
            }
        } else {
            // Going down-right: y increases with x.
            slopes.push(new Slope(a.x, a.y, w, b.y - a.y, "up-left"));
            if (b.y < floorTop) {
                fills.push(new Square(a.x, b.y, w, floorTop - b.y, "hillfill"));
            }
        }
    }
    return [...fills, ...slopes];
}

// A stretch of ground described by the points its surface passes through, left
// to right. A third entry bends the way there from the point before: it maps 0..1
// along to 0..1 of the climb.
type Curve = (t: number) => number;
type Knot = [number, number, Curve?];

const ease: Curve = t => (1 - Math.cos(Math.PI * t)) / 2;
const flattenOut: Curve = t => 1 - (1 - t) * (1 - t);

// Adds the same ground again, reflected about the middle of the map.
function mirrored(left: Knot[]): Knot[] {
    const right = left.map(([x, y], i): Knot => {
        const curve = left[i + 1]?.[2];
        return [Constants.WIDTH - x, y, curve && (t => 1 - curve(1 - t))];
    });
    return [...left, ...right.reverse()];
}

// Solid ground under the given surface, down to `base`.
function makeTerrain(knots: Knot[], base: number = Constants.HEIGHT): Shape[] {
    const points = [{ x: knots[0][0], y: knots[0][1] }];
    knots.slice(1).forEach(([x, y, curve]) => {
        const from = points[points.length - 1];
        const steps = curve ? Math.max(4, Math.round(Math.abs(x - from.x) / 80)) : 1;
        for (let i = 1; i <= steps; i++) {
            points.push({
                x: from.x + (x - from.x) * i / steps,
                y: from.y + (y - from.y) * (curve ? curve(i / steps) : 1)
            });
        }
    });
    const left = points[0].x, right = points[points.length - 1].x;
    const lowest = Math.max(...points.map(p => p.y));
    // Fills go first so they're drawn behind the slopes.
    const fills: Shape[] = [], tops: Shape[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i], b = points[i + 1], width = b.x - a.x;
        // Too slight to be worth a slope: carry the height on instead.
        if (Math.abs(a.y - b.y) < 0.5) b.y = a.y;
        const foot = Math.max(a.y, b.y);
        if (a.y === b.y) {
            if (foot < lowest) tops.push(new Square(a.x, foot, width, lowest - foot));
            continue;
        }
        if (foot < lowest) fills.push(new Square(a.x, foot, width, lowest - foot, "hillfill"));
        tops.push(new Slope(a.x, Math.min(a.y, b.y), width, Math.abs(a.y - b.y), a.y > b.y ? "up-right" : "up-left"));
    }
    // Fills can be walked through, so a cliff under a slope at either end needs a
    // wall just inside it.
    const cliffs = fills.filter(f => f.x === left || f.x + f.width === right)
        .map(f => new Square(f.x === left ? left : right - 20, f.y + 30, 20, Math.max(1, f.height - 30)));
    return [new Square(left, lowest, right - left, base - lowest), ...fills, ...cliffs, ...tops];
}

// A bowl with a raised rim, set into ground at height `floor`.
function crater(centre: number, radius: number, floor: number, rim: number, bowl: number): Knot[] {
    return [
        [centre - 1.3 * radius, floor],
        [centre - radius, rim, ease],
        [centre - 0.45 * radius, bowl, ease],
        [centre + 0.45 * radius, bowl],
        [centre + radius, rim, ease],
        [centre + 1.3 * radius, floor, ease],
    ];
}

// The left-hand run of Rollercoaster, ending in a kicker over the first gap.
const COASTER: Knot[] = [
    [-4000, -700], [-3600, -700], [-2350, 330, ease], [-2100, 330], [-1650, -60, ease], [-1200, 330, ease], [-1000, 330], [-650, 120]
];

// A goal at both ends, for ground at the given height. `x` is where the left one starts.
// They're all as tall as each other: low enough to save a shot, or to miss over the top.
function goals(x: number, ground: number): Square[] {
    const at = (left: number, team: string) => new Square(left, ground - 810, 500, 2 * Constants.HEIGHT, "goal", team);
    return [at(x, Constants.TEAM1), at(Constants.WIDTH - x - 500, Constants.TEAM2)];
}

// Ledges: where each starts, how high it is and how long.
function steps(ledges: [number, number, number][]): Shape[] {
    return ledges.map(([x, y, width]) => new Square(x, y, width, 110));
}

// Rows of bricks, one colour each, from the top down.
const BRICK = { width: 156.25, height: 60 };
function bricks(left: number, top: number, width: number, colours: string[]): Square[] {
    const across = Math.round(width / BRICK.width);
    return colours.reduce((all, colour, row) => [
        ...all,
        ...Array.from({ length: across }, (_, i) =>
            new Square(left + i * BRICK.width, top + row * BRICK.height, BRICK.width, BRICK.height, "brick", colour))
    ], [] as Square[]);
}

// Something for a race to go through, standing on level ground.
function gate(x: number, ground: number, height: number = 900): Square {
    return new Square(x - 60, ground - height, 120, height, "gate");
}

export default {
    Basic: () => new Level("Basic", new ArraySchema<Square>(
        new Square(-1500, -Constants.HEIGHT / 2 - 1000, 500, 3 * Constants.HEIGHT / 2 + 1000, "border"), // Left wall
        new Square(Constants.WIDTH + 1000, -Constants.HEIGHT / 2 - 1000, 500, 3 * Constants.HEIGHT / 2 + 1000, "border"), // Right wall
        new Square(-450, Constants.HEIGHT / 2, Constants.WIDTH + 900, Constants.HEIGHT / 2), // Standing platform
        new Square(-1500, -Constants.HEIGHT / 2 - 1000, 3000 + Constants.WIDTH, 500, "border") // Roof
    ), new Square(-1000, -Constants.HEIGHT / 2 - 500, 2000 + Constants.WIDTH, 500 + Constants.HEIGHT), null),
    Box: () => new Level("Box", new ArraySchema<Square>(
        new Square(-1500, -Constants.HEIGHT / 2 - 1000, 500, 3 * Constants.HEIGHT / 2 + 1000, "border"), // Left wall
        new Square(Constants.WIDTH + 1000, -Constants.HEIGHT / 2 - 1000, 500, 3 * Constants.HEIGHT / 2 + 1000, "border"), // Right wall
        new Square(-1000, Constants.HEIGHT / 2, Constants.WIDTH + 2000, Constants.HEIGHT / 2), // Standing platform
        new Square(-1500, -Constants.HEIGHT / 2 - 1000, 3000 + Constants.WIDTH, 500, "border") // Roof
    ), new Square(-1000, -Constants.HEIGHT / 2 - 500, 2000 + Constants.WIDTH, 500 + Constants.HEIGHT), null),
    Complex: () => new  Level("Complex", new ArraySchema<Square>(
        new Square(-1000, -Constants.HEIGHT / 2, 500, 500), // Left square
        new Square(Constants.WIDTH + 500, -Constants.HEIGHT / 2, 500, 500), // Right square
        new Square(-200, Constants.HEIGHT / 2, Constants.WIDTH + 400, Constants.HEIGHT / 2), // Main platform
        new Square(-150, -600, 700, 100), // Left floater
        new Square(400, -175, 700, 100), // Right floater
        new Square(-2000, -1000, 500, 1500 + Constants.HEIGHT, "border"), // Left wall
        new Square(1500 + Constants.WIDTH, -1000, 500, 1500 + Constants.HEIGHT, "border"), // Right wall
        new Square(-2000, -1500, 4000 + Constants.WIDTH, 500, "border"), // Roof
    ), new Square(-1500, -1000, 3000 + Constants.WIDTH, 1000 + Constants.HEIGHT), null),
    DeathWall: () => new Level("Infinity", new ArraySchema<Square>(
        new Square(-200, Constants.HEIGHT / 2, Constants.WIDTH + 400, Constants.HEIGHT / 2)
    ), new Square(-200, -3000, Constants.WIDTH + 400, 3000 + Constants.HEIGHT / 2), 0.2),
    Towers: () => new Level("Towers", new ArraySchema<Square>(
        new Square(-2000, - Constants.HEIGHT, Constants.WIDTH, Constants.HEIGHT * 2),
        new Square(Constants.WIDTH / 2, - Constants.HEIGHT, Constants.WIDTH, Constants.HEIGHT * 2),
        new Square(2000 + Constants.WIDTH, - Constants.HEIGHT, Constants.WIDTH, Constants.HEIGHT * 2),
        new Tree(Constants.WIDTH, - Constants.HEIGHT, 400, 600)
    ), new Square(-2000, - 3 * Constants.HEIGHT, 4000 + 2 * Constants.WIDTH, 2 * Constants.HEIGHT), null),
    Maze: () => new Level("Maze", new ArraySchema<Square>(
        new Square(-1000, Constants.HEIGHT / 2, Constants.WIDTH + 2000, Constants.HEIGHT / 2), // Ground
        new Square(-1000, -Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200), // Layer 1
        new Square(Constants.WIDTH / 2 + 200, -Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200),
        new Square(Constants.WIDTH / 4 - 400, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200), // Layer 2
        new Square(-1000, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(-1000, - 5 * Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200), // Layer 3
        new Square(Constants.WIDTH / 2 + 200, -5 *Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200),
        new Square(Constants.WIDTH / 4 - 400, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 2 + 800, 200), // Layer 4
        new Square(-1000, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(-2000, -9 * Constants.HEIGHT / 2, 500, 11 * Constants.HEIGHT / 2 + 500, "border"),
        new Square(Constants.WIDTH + 1500, -9 * Constants.HEIGHT / 2, 500, 11 * Constants.HEIGHT / 2 + 500, "border"),
        new Square(-2000, -9 * Constants.HEIGHT / 2 - 500, Constants.WIDTH + 4000, 500, "border"),
    ), new Square(-1000, -9 * Constants.HEIGHT / 2, Constants.WIDTH + 2000, 5 * Constants.HEIGHT), null),
    Spleef: () => new Level("Spleef", new ArraySchema<Square>(
        new Square(-1000, -Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200), // Layer 1
        new Square(Constants.WIDTH / 4 - 400, -Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 2 + 200, -Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 4 - 400, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200), // Layer 2
        new Square(-1000, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -3 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 2 + 200, -3 *Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(-1000, - 5 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200), // Layer 3
        new Square(Constants.WIDTH / 4 - 400, -5 *Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 2 + 200, -5 *Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -5 *Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 4 - 400, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200), // Layer 4
        new Square(-1000, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(Constants.WIDTH / 2 + 200, -7 *Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200),
        new Square(3 * Constants.WIDTH / 4 + 800, -7 * Constants.HEIGHT / 2, Constants.WIDTH / 4 + 200, 200)
    ), new Square(-1000, -9 * Constants.HEIGHT / 2, Constants.WIDTH + 2000, 5 * Constants.HEIGHT), null),
    Island: () => new Level("Island", new ArraySchema<Square>(
        new Square(-1000, Constants.HEIGHT / 2, Constants.WIDTH + 2000, Constants.HEIGHT / 2), // Ground
        new Tree(3 * Constants.WIDTH / 2, Constants.HEIGHT / 2, 400, 500),
        new House(-200, Constants.HEIGHT / 2, 800, 500)
    ), new Square(-1000, -3 * Constants.HEIGHT / 2, Constants.WIDTH + 2000, 2 * Constants.HEIGHT), 0.5),
    Space: () => new Level("Space", new ArraySchema<Shape>(
        ...makeTerrain([
            [-1500, 250],
            ...crater(-700, 550, 250, 170, 385),
            ...crater(450, 280, 250, 205, 320),
            ...crater(1650, 500, 250, 180, 370),
            [Constants.WIDTH + 1500, 250],
        ]),
        // Boulders in low orbit
        new Square(-950, -330, 500, 110),
        new Square(1400, -420, 500, 110),
        new Square(250, -750, 460, 110),
        new Square(-2000, -9 * Constants.HEIGHT / 2, 500, 11 * Constants.HEIGHT / 2 + 500, "border"),
        new Square(Constants.WIDTH + 1500, -9 * Constants.HEIGHT / 2, 500, 11 * Constants.HEIGHT / 2 + 500, "border"),
        new Square(-2000, -9 * Constants.HEIGHT / 2 - 500, Constants.WIDTH + 4000, 500, "border"),
    ), new Square(-1500, -3 * Constants.HEIGHT / 2, Constants.WIDTH + 3000, 2 * Constants.HEIGHT), null, 0.6),
    LongIsland: () => new Level("Long Island", new ArraySchema<Square>(
        new Square(-3000, - Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM1),
        new Square(Constants.WIDTH + 2500, - Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM2),
        new Square(-3000, Constants.HEIGHT / 2, Constants.WIDTH + 6000, Constants.HEIGHT / 2)
    ), new Square(-2500, -3 * Constants.HEIGHT / 2, Constants.WIDTH + 5000, 2 * Constants.HEIGHT), null),
    Mountain: () => new Level("Mountain", new ArraySchema<Square>(
        new Square(-4000, - Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM1),
        new Square(Constants.WIDTH + 3500, - Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM2),
        new Square(-4000, Constants.HEIGHT / 2, Constants.WIDTH + 8000, Constants.HEIGHT / 2),
        new Square(-3000, - Constants.HEIGHT / 2, Constants.WIDTH + 6000, 3 * Constants.HEIGHT / 2),
        new Square(-2000, - 3 * Constants.HEIGHT / 2, Constants.WIDTH + 4000, 2 * Constants.HEIGHT),
        new Square(-1000, - 5 * Constants.HEIGHT / 2, Constants.WIDTH + 2000, 2 * Constants.HEIGHT),
        new Square(0, - 7 * Constants.HEIGHT / 2, Constants.WIDTH, 2 * Constants.HEIGHT),
        new Tree(500, - 7 * Constants.HEIGHT / 2, 400, 500),
    ), new Square(-3500, -7 * Constants.HEIGHT / 2, Constants.WIDTH + 7000, 4 * Constants.HEIGHT), null),
    Hills: () => new Level("Hills", new ArraySchema<Shape>(
        // Open ground floor — no border walls or roof, players fall off the sides.
        new Square(-500, Constants.HEIGHT / 2, 5500, Constants.HEIGHT / 2),
        // Five rolling hills with smooth cosine profiles and varied gradients.
        ...makeHill(50, 400, 70, Constants.HEIGHT / 2, 6),       // small mound
        ...makeHill(550, 850, 200, Constants.HEIGHT / 2, 8),     // big rolling hill
        ...makeHill(1500, 400, 90, Constants.HEIGHT / 2, 6),     // small hill
        ...makeHill(2050, 1200, 300, Constants.HEIGHT / 2, 10),  // tallest peak
        ...makeHill(3400, 700, 150, Constants.HEIGHT / 2, 8),    // medium hill
    ), new Square(-500, -1000, 5500, 1000 + Constants.HEIGHT), null),
    Halfpipe: () => new Level("Halfpipe", new ArraySchema<Shape>(
        // Borders enclose the bowl
        new Square(-2500, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 2000, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(-2500, -1500, 4500 + Constants.WIDTH, 500, "border"),
        // Flat floor in the middle
        new Square(-200, Constants.HEIGHT / 2, Constants.WIDTH + 400, Constants.HEIGHT / 2),
        // Visual fills below each ramp's bbox so the bowl reads as a solid
        // mass instead of a slope floating over sky. Listed before the slopes
        // so they render behind the green strip.
        new Square(-2000, Constants.HEIGHT / 2, 1800, Constants.HEIGHT / 2, "hillfill"),
        new Square(Constants.WIDTH + 200, Constants.HEIGHT / 2, 1800, Constants.HEIGHT / 2, "hillfill"),
        // Left ramp curving up to the wall
        new Slope(-2000, -Constants.HEIGHT / 2, 1800, Constants.HEIGHT, "up-left"),
        // Right ramp curving up to the wall
        new Slope(Constants.WIDTH + 200, -Constants.HEIGHT / 2, 1800, Constants.HEIGHT, "up-right"),
    ), new Square(-2000, -1000, 4000 + Constants.WIDTH, 1000 + Constants.HEIGHT), null),
    Pyramid: () => new Level("Pyramid", new ArraySchema<Shape>(
        new Square(-1500, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 1000, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(-1500, -1500, 3000 + Constants.WIDTH, 500, "border"),
        // Ground
        new Square(-1000, Constants.HEIGHT / 2, 2000 + Constants.WIDTH, Constants.HEIGHT / 2),
        // Visual fill for the hollow interior between the two ramps so the
        // pyramid reads as a solid mass. Drawn before the slopes/top platform.
        new Square(Constants.WIDTH / 2 - 100, -200, 200, 470, "hillfill"),
        // Left ramp of pyramid
        new Slope(Constants.WIDTH / 2 - 600, -200, 500, 470, "up-right"),
        // Flat top platform (high ground)
        new Square(Constants.WIDTH / 2 - 100, -200, 200, 30),
        // Right ramp of pyramid
        new Slope(Constants.WIDTH / 2 + 100, -200, 500, 470, "up-left"),
    ), new Square(-1000, -1000, 2000 + Constants.WIDTH, 1000 + Constants.HEIGHT), null),
    // Rocks drifting over the moondust. Very low gravity, nothing to catch you.
    Asteroids: () => new Level("Asteroids", new ArraySchema<Shape>(
        ...makeTerrain(mirrored([[-150, 250], [50, 250], [200, 180, ease], [380, 330, ease]]), 470),
        ...makeTerrain([[-1900, 120], [-1700, 120], [-1500, 30, ease], [-1300, 120, ease], [-1100, 120]], 290),
        ...makeTerrain([[2060, 120], [2260, 120], [2460, 30, ease], [2660, 120, ease], [2860, 120]], 290),
        new Square(-800, -150, 450, 140),
        new Square(1310, -150, 450, 140),
        new Square(-1500, -480, 380, 130),
        new Square(290, -430, 380, 130),
        new Square(2080, -480, 380, 130),
        new Square(-450, -800, 340, 120),
        new Square(1070, -800, 340, 120),
    ), new Square(-1900, -1200, 4760, 1650), null, 0.5),
    // High cliffs either side of a valley, joined by a bridge.
    Canyon: () => new Level("Canyon", new ArraySchema<Shape>(
        ...makeTerrain(mirrored([[-2200, -150], [-1300, -150], [-900, 60, ease], [-600, 60], [-150, 380, ease]])),
        new Square(130, -150, 700, 70),
        new Square(-700, -480, 350, 90),
        new Square(1310, -480, 350, 90),
    ), new Square(-2200, -900, 5360, 1250), null),
    // Three islands with a ramp at every gap: hit one at speed and you clear it.
    Ramps: () => new Level("Ramps", new ArraySchema<Shape>(
        ...makeTerrain([[-2700, 270], [-1500, 270], [-1150, 110]]),
        ...makeTerrain(mirrored([[-100, 110], [250, 270]])),
        ...makeTerrain([[2110, 110], [2460, 270], [3660, 270]]),
        new Square(-900, -420, 550, 90),
        new Square(1310, -420, 550, 90),
    ), new Square(-2700, -900, 6360, 1150), null),
    // One big mountain with a bowl at the top to fight over.
    Summit: () => new Level("Summit", new ArraySchema<Shape>(
        ...makeTerrain(mirrored([[-1700, 270], [-1100, 270], [-100, -450, ease], [60, -450], [280, -330, ease]])),
        new Square(-1500, -120, 420, 90),
        new Square(2040, -120, 420, 90),
        new Square(-900, -560, 360, 90),
        new Square(1500, -560, 360, 90),
    ), new Square(-1700, -1100, 4360, 1350), null),
    // Quarter pipes against both walls, bumps and a box in between, rails above.
    SkatePark: () => new Level("Skate Park", new ArraySchema<Shape>(
        new Square(-2200, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 1700, -1500, 500, 1500 + Constants.HEIGHT, "border"),
        new Square(-2200, -1500, 4400 + Constants.WIDTH, 500, "border"),
        ...makeTerrain(mirrored([
            [-1700, -110], [-1000, 270, flattenOut],
            [-650, 270], [-475, 190, ease], [-300, 270, ease],
            [30, 270], [280, 100]
        ])),
        new Square(-800, -250, 550, 60),
        new Square(1210, -250, 550, 60),
        new Square(280, -420, 400, 60),
    ), new Square(-1700, -1000, 3400 + Constants.WIDTH, 1250), null),
    // Floating gardens with nothing but sea underneath.
    SkyIslands: () => new Level("Sky Islands", new ArraySchema<Square>(
        new Square(130, 270, 700, 220),
        new Square(-620, 90, 500, 150),
        new Square(1080, 90, 500, 150),
        new Square(-1500, -120, 600, 170),
        new Square(1860, -120, 600, 170),
        new Square(-500, -330, 420, 130),
        new Square(1040, -330, 420, 130),
        new Square(230, -560, 500, 140),
        new Tree(-1250, -120, 400, 500),
        new Tree(2210, -120, 400, 500),
    ), new Square(-1500, -1100, 3960, 1350), null),
    // Capture the flag, or football, over rolling country.
    Valley: () => new Level("Valley", new ArraySchema<Shape>(
        new Square(-3500, -Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM1),
        new Square(Constants.WIDTH + 3000, -Constants.HEIGHT, 500, 2 * Constants.HEIGHT, "goal", Constants.TEAM2),
        ...makeTerrain(mirrored([
            [-3500, 270], [-2700, 270], [-2000, 0, ease], [-1700, 0], [-900, 380, ease], [-500, 380], [300, -20, ease]
        ])),
        new Square(-1000, -150, 500, 90),
        new Square(1460, -150, 500, 90),
        new Square(230, -430, 500, 90),
    ), new Square(-3000, -1000, Constants.WIDTH + 6000, 1300), null),
    // Football, indoors: everything rebounds, and there's a wall above each goal.
    Stadium: () => new Level("Stadium", new ArraySchema<Square>(
        ...goals(-2500, 270),
        new Square(-3000, -1100, 500, 1100 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 2500, -1100, 500, 1100 + Constants.HEIGHT, "border"),
        new Square(-3000, -1500, Constants.WIDTH + 6000, 400, "border"),
        new Square(-2500, -1100, 500, 560, "border"),
        new Square(Constants.WIDTH + 2000, -1100, 500, 560, "border"),
        new Square(-2500, 270, Constants.WIDTH + 5000, 270),
    ), new Square(-2000, -900, Constants.WIDTH + 4000, 1150), null),
    // Goals up on the rim. Whatever doesn't make it comes rolling back.
    Bowl: () => new Level("The Bowl", new ArraySchema<Shape>(
        ...goals(-2900, -200),
        ...makeTerrain(mirrored([[-2900, -200], [-2200, -200], [-900, 270, ease]])),
    ), new Square(-2900, -1000, Constants.WIDTH + 5800, 1250), null),
    // Kick off in the dip: once it's over the top it runs all the way down.
    TwinPeaks: () => new Level("Twin Peaks", new ArraySchema<Shape>(
        ...goals(-3000, 270),
        ...makeTerrain(mirrored([[-3000, 270], [-1900, 270], [-700, -180, ease], [280, 200, ease]])),
    ), new Square(-3000, -900, Constants.WIDTH + 6000, 1150), null),
    // Slippery, with a snowbank to get past in front of each goal.
    FrozenLake: () => new Level("Frozen Lake", new ArraySchema<Shape>(
        ...goals(-2700, 270),
        ...makeTerrain(mirrored([[-2700, 270], [-2000, 270], [-1700, 140, ease], [-1400, 270, ease]])),
        new Square(230, -170, 500, 80),
    ), new Square(-2700, -900, Constants.WIDTH + 5400, 1150), null, 1, { theme: "snow", grip: 0.4 }),
    // Either side of the middle there's a gap to clear.
    Caldera: () => new Level("Caldera", new ArraySchema<Shape>(
        ...goals(-2900, 270),
        ...makeTerrain([[-2900, 270], [-1300, 270], [-450, 110]]),
        ...makeTerrain(mirrored([[-120, 110], [280, 250, ease]])),
        ...makeTerrain([[Constants.WIDTH + 450, 110], [Constants.WIDTH + 1300, 270], [Constants.WIDTH + 2900, 270]]),
    ), new Square(-2900, -900, Constants.WIDTH + 5800, 1150), null, 1, { theme: "volcano" }),
    // Long, high balls over the craters. What goes over the goal comes back off the boulder
    // hanging there, or off its roof.
    Moonball: () => new Level("Moonball", new ArraySchema<Shape>(
        ...goals(-2900, 270),
        ...makeTerrain(mirrored([
            [-2900, 270], ...crater(-1450, 420, 270, 180, 340), [-400, 270], [-100, 190, ease], [280, 310, ease]
        ])),
        ...makeTerrain([[-2900, -1500], [-2650, -1650], [-2400, -1500]], -560),
        ...makeTerrain([[Constants.WIDTH + 2400, -1500], [Constants.WIDTH + 2650, -1650], [Constants.WIDTH + 2900, -1500]], -560),
    ), new Square(-2900, -900, Constants.WIDTH + 5800, 1150), null, 0.65),
    // Two halves of a volcano with an open crater between them.
    Volcano: () => new Level("Volcano", new ArraySchema<Shape>(
        ...makeTerrain([[-1900, 250], [-1300, 250], [-1000, 150, ease], [-750, 150], [-50, -330, ease], [170, -330]]),
        ...makeTerrain([[790, -330], [1010, -330], [1710, 150, ease], [1960, 150], [2260, 250, ease], [2860, 250]]),
        // Rock still hanging over the crater, and a ledge inside it.
        new Square(330, -560, 300, 90),
        new Square(380, 60, 200, 80),
        new Square(-1250, -230, 380, 90),
        new Square(1830, -230, 380, 90),
    ), new Square(-1900, -1000, 4760, 1250), null, 1, { theme: "volcano" }),
    // One long piste with moguls and a jump. The lift is for getting back up.
    SkiSlope: () => new Level("Ski Slope", new ArraySchema<Shape>(
        ...makeTerrain([
            [-3000, -1150], [-2500, -1150], [-1500, -650, ease], [-1300, -700, ease], [-1050, -560, ease], [-850, -610, ease],
            [-100, -180, ease], [250, -180], [500, -270]
        ]),
        ...makeTerrain([[900, -120], [1900, 250, ease], [2150, 180, ease], [2400, 270, ease], [3300, 270], [3700, 90, ease], [3900, 90]]),
        new Square(2500, -120, 320, 70),
        new Square(1900, -420, 320, 70),
        new Square(1150, -680, 320, 70),
        new Square(350, -900, 320, 70),
        new Square(-500, -1120, 320, 70),
        new Square(-1300, -1330, 320, 70),
    ), new Square(-3000, -1900, 6900, 2150), null, 1, { theme: "snow", grip: 0.4 }),
    // Slippery floes of every size, nothing but cold water between.
    Icebergs: () => new Level("Icebergs", new ArraySchema<Shape>(
        ...makeTerrain([[-2300, 380], [-1950, 60, ease], [-1800, 60], [-1300, 380, ease]], 640),
        new Square(-1000, 300, 500, 340),
        ...makeTerrain(mirrored([[-150, 340], [100, 130, ease], [330, 200, ease]]), 640),
        new Square(1460, 300, 500, 340),
        ...makeTerrain([[2260, 380], [2760, 60, ease], [2910, 60], [3260, 380, ease]], 640),
        new Square(-750, -110, 420, 100),
        new Square(1290, -110, 420, 100),
        new Square(270, -330, 420, 100),
        new Square(-1450, -330, 380, 100),
        new Square(2030, -330, 380, 100),
    ), new Square(-2300, -900, 5560, 1200), null, 1, { theme: "snow", grip: 0.4 }),
    // Big drops into dips and kickers: made for sliding.
    Rollercoaster: () => new Level("Rollercoaster", new ArraySchema<Shape>(
        ...makeTerrain(mirrored(COASTER).slice(0, COASTER.length)),
        ...makeTerrain(mirrored([[-150, 270], [80, 270], [480, 60, ease]])),
        ...makeTerrain(mirrored(COASTER).slice(COASTER.length)),
        new Square(-1850, -480, 400, 80),
        new Square(2410, -480, 400, 80),
        new Square(-500, -330, 380, 80),
        new Square(1080, -330, 380, 80),
        new Square(290, -620, 380, 80),
    ), new Square(-4000, -1300, 8960, 1600), null),
    // Steps up both sides of a walled pit, with a stage in the middle.
    Colosseum: () => new Level("Colosseum", new ArraySchema<Square>(
        new Square(-2200, -1700, 500, 1700 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 1700, -1700, 500, 1700 + Constants.HEIGHT, "border"),
        new Square(-2200, -1700, 4400 + Constants.WIDTH, 500, "border"),
        new Square(-1700, 270, 3400 + Constants.WIDTH, 270),
        ...[0, 1, 2, 3].map(step => new Square(-1700, 150 - 120 * step, 1180 - 270 * step, 120)),
        ...[0, 1, 2, 3].map(step => new Square(Constants.WIDTH + 520 + 270 * step, 150 - 120 * step, 1180 - 270 * step, 120)),
        new Square(180, 150, 600, 120),
        new Square(330, 60, 300, 90),
        new Square(-350, -230, 340, 70),
        new Square(970, -230, 340, 70),
        new Square(230, -520, 500, 80),
    ), new Square(-1700, -1100, 3400 + Constants.WIDTH, 1350), null),
    // A shaft full of ledges, going up a very long way.
    Spire: () => new Level("Spire", new ArraySchema<Square>(
        new Square(-1300, -4300, 500, 4300 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 800, -4300, 500, 4300 + Constants.HEIGHT, "border"),
        new Square(-800, 270, 1600 + Constants.WIDTH, 270),
        ...Array.from({ length: 6 }, (_, i) => {
            const y = -620 * i;
            return [
                new Square(-800, y - 20, 520, 80), new Square(Constants.WIDTH + 280, y - 20, 520, 80),
                new Square(230, y - 320, 500, 80)
            ];
        }).reduce((all, floor) => [...all, ...floor], []),
        new Square(-500, -3740, 420, 80),
        new Square(Constants.WIDTH + 80, -3740, 420, 80),
    ), new Square(-800, -900, 1600 + Constants.WIDTH, 1150), null),
    // Two banks of bricks over the water, with a ball after them.
    Breakout: () => new Level("Breakout", new ArraySchema<Square>(
        new Square(-1270, -2400, 500, 2400 + Constants.HEIGHT, "border"),
        new Square(Constants.WIDTH + 770, -2400, 500, 2400 + Constants.HEIGHT, "border"),
        new Square(-1270, -2800, 2540 + Constants.WIDTH, 400, "border"),
        ...bricks(-770, -1130, 2500, ["#e8453c", "#ef7d2d", "#f6c431", "#59c24a"]),
        ...bricks(-770, -330, 2500, ["#2fb5c9", "#3f7be8", "#7a57e0", "#d24fa8"]),
    ), new Square(-650, -1900, 2260, 700), null),
    // Races. Three laps: along the ground, up the steps and back over the bridges.
    Speedway: () => new Level("Speedway", new ArraySchema<Shape>(
        ...makeTerrain([
            [-5200, -560], [-4900, -560], [-3500, 270, ease], [-1300, 270], [-900, 110, ease], [-500, 270, ease], [900, 270],
            [1300, 110, ease], [1700, 270, ease], [5400, 270]
        ]),
        new Square(5400, -1500, 400, 1500 + Constants.HEIGHT),
        new Square(4850, 20, 550, 80),
        new Square(4150, -230, 480, 80),
        new Square(2700, -480, 1200, 90),
        new Square(1000, -480, 1300, 90),
        new Square(-600, -600, 1200, 90),
        new Square(-2800, -480, 1800, 90),
        new Square(2100, 150, 90, 120),
        new Square(2900, 150, 90, 120),
        new Square(-2300, 150, 90, 120),
    ), new Square(-200, -300, 800, 520), null, 1, { gates: [gate(4000, 270, 480), gate(-2600, -480), gate(200, 270, 720)], laps: 3 }),
    // All the way down a mountain, over whatever has melted.
    Downhill: () => new Level("Downhill", new ArraySchema<Shape>(
        ...makeTerrain([
            [-1000, -6000], [0, -6000], [1500, -5300], [2300, -5250], [3500, -4900], [4100, -4960], [5600, -4500], [6200, -4480], [6700, -4620]
        ]),
        ...makeTerrain([
            [7500, -4400], [8600, -4400], [10400, -3700], [10800, -3780, ease], [11200, -3650, ease], [11600, -3730, ease], [12000, -3600, ease],
            [13800, -3000], [14500, -3000], [15000, -3150]
        ]),
        new Square(15600, -3080, 500, 100),
        new Square(16500, -2900, 500, 100),
        ...makeTerrain([
            [17400, -2700], [18600, -2700], [20600, -1900], [21200, -1900], [21800, -2040], [22600, -1700], [24200, -1100], [24900, -1080], [25400, -1240]
        ]),
        ...makeTerrain([
            [26300, -950], [27400, -950], [28800, -400], [29200, -480, ease], [29600, -330, ease], [31400, 270], [34000, 270]
        ]),
        new Square(4400, -5330, 500, 90),
        new Square(12700, -3850, 500, 90),
        new Square(22900, -2130, 500, 90),
    ), new Square(-900, -6600, 800, 550), null, 1, {
        theme: "snow", grip: 0.4, gates: [gate(8100, -4400), gate(17900, -2700), gate(26900, -950), gate(33000, 270)]
    }),
    // Rock to rock across a lake of lava, some of it a long way up.
    LavaRun: () => new Level("Lava Run", new ArraySchema<Shape>(
        ...makeTerrain([[-900, 270], [700, 270], [1100, 130]]),
        ...steps([[1500, 100, 420], [2300, -60, 380], [3100, -260, 380], [3900, -480, 420], [4800, -300, 360]]),
        ...makeTerrain([[5600, 200], [6600, 200], [7300, -120], [7500, -120]]),
        ...steps([[8000, -60, 300], [8700, 120, 300], [9400, 220, 300], [10100, 40, 300], [10800, -180, 300], [11500, -400, 360]]),
        ...makeTerrain([[12300, -620], [13400, -620], [14600, 60], [15000, 100], [15500, -60]]),
        ...steps([[16200, -120, 260], [16800, 60, 260], [17400, -120, 260], [18000, 60, 260], [18700, 180, 500]]),
        ...makeTerrain([[19700, 200], [20600, 200], [21200, -160], [21900, 250], [22500, -110], [23200, 270], [25200, 270]]),
    ), new Square(-800, -250, 800, 480), null, 1, {
        theme: "volcano", gates: [gate(6100, 200), gate(12850, -620), gate(20150, 200), gate(24400, 270)]
    }),
    // One small step after another, over nothing at all.
    Moonshot: () => new Level("Moonshot", new ArraySchema<Shape>(
        ...makeTerrain([[-1000, 270], [600, 270], [1400, -40]]),
        ...makeTerrain([[2900, 100], [3300, -60, ease], [4000, 330, ease], [4500, 330], [5200, -60, ease], [5600, 100, ease]]),
        ...steps([[7000, -250, 600], [8800, -650, 600], [10700, -1050, 1300]]),
        ...steps([[13400, -700, 500], [15100, -300, 500]]),
        ...makeTerrain([[16700, 270], [18000, 270], [18700, 20, ease], [19300, 370, ease], [19900, 20, ease], [20300, 20]]),
        ...steps([[21900, -200, 500], [23500, 50, 500]]),
        ...makeTerrain([[25000, 200], [27600, 200]]),
    ), new Square(-900, -300, 800, 520), null, 0.5, {
        gates: [gate(4250, 330, 1500), gate(11350, -1050, 1500), gate(17350, 270, 1500), gate(26700, 200, 1500)]
    }),
    // Back and forth down a tower, each floor sloping the way it's run.
    Switchback: () => new Level("Switchback", new ArraySchema<Shape>(
        new Square(-3000, -4200, 500, 4200 + Constants.HEIGHT, "border"),
        new Square(4000, -4200, 500, 4200 + Constants.HEIGHT, "border"),
        new Square(-3000, -4600, 7500, 400, "border"),
        ...[0, 1, 2, 3].reduce((all, i) => {
            const y = -3300 + i * 850, right = i % 2 === 0;
            const floor: Knot[] = [[-2500, y], [-1300, y], [-300, y + 180], [900, y + 180], [1900, y + 360], [3200, y + 360]];
            const hurdles = [[-900, y - 20], [350, y + 60], [2500, y + 250]];
            return [
                ...all,
                ...makeTerrain(right ? floor : floor.map(([x, at]): Knot => [1500 - x, at]).reverse(), y + 440),
                ...hurdles.slice(1).map(([x, top]) => new Square(right ? x : 1500 - x - 80, top, 80, 120)),
            ];
        }, [] as Shape[]),
        new Square(-2500, 270, 6500, 270),
    ), new Square(-2400, -3900, 800, 550), null, 1, {
        gates: [
            gate(3000, -2940, 560), gate(-1500, -2090, 560), gate(3000, -1240, 560), gate(-1500, -390, 560), gate(3400, 270, 560)
        ]
    })
}
