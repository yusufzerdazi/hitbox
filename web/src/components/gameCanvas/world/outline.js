import * as THREE from 'three';

// Level shapes overlap and butt up against each other (hills are dozens of
// slivers), so drawing them one by one gives seams and z-fighting. This merges
// touching shapes into one silhouette: exact walkable tops, no inner faces.
//
// A shape is { x0, x1, top0, top1, bottom } with y up; tops may slope.

const TOUCH = 1;
const SNAP = 0.4;

export function groupTouching(shapes){
    const groups = [];
    shapes.forEach(shape => {
        const top = Math.max(shape.top0, shape.top1);
        const touching = groups.filter(group => group.some(other =>
            shape.x0 <= other.x1 + TOUCH && shape.x1 >= other.x0 - TOUCH &&
            shape.bottom <= Math.max(other.top0, other.top1) + TOUCH && top >= other.bottom - TOUCH));
        const merged = touching.reduce((all, group) => all.concat(group), []).concat(shape);
        touching.forEach(group => groups.splice(groups.indexOf(group), 1));
        groups.push(merged);
    });
    return groups;
}

function snapper(){
    const known = [];
    return value => {
        const match = known.find(k => Math.abs(k - value) < SNAP);
        if(match !== undefined) return match;
        known.push(value);
        return value;
    };
}

// Cut the group at every shape edge; each column then holds a few solid runs.
export function toColumns(shapes){
    const snapX = snapper(), snapY = snapper();
    const cuts = Array.from(new Set(shapes.reduce((xs, s) => xs.concat(snapX(s.x0), snapX(s.x1)), []))).sort((a, b) => a - b);
    const columns = [];
    for(let i = 0; i + 1 < cuts.length; i++){
        const x0 = cuts[i], x1 = cuts[i + 1], middle = (x0 + x1) / 2;
        const runs = [];
        shapes.filter(s => s.x0 < middle && s.x1 > middle).map(s => {
            const at = x => s.top0 + (s.top1 - s.top0) * THREE.MathUtils.clamp((x - s.x0) / (s.x1 - s.x0), 0, 1);
            return { bottom: snapY(s.bottom), top0: snapY(at(x0)), top1: snapY(at(x1)) };
        }).sort((a, b) => a.bottom - b.bottom).forEach(run => {
            const last = runs[runs.length - 1];
            if(last && run.bottom <= Math.min(last.top0, last.top1) + TOUCH){
                last.top0 = Math.max(last.top0, run.top0);
                last.top1 = Math.max(last.top1, run.top1);
            } else {
                runs.push(run);
            }
        });
        columns.push({ x0, x1, runs });
    }
    return columns;
}

const covers = (runs, side, y) => runs.some(run => y > run.bottom && y < run[side]);

// Walkable surfaces, left to right, each a polyline of { x, y }. An end is
// `open` when it is an outside corner rather than the foot of a cliff.
export function toSurfaces(columns, isBlocked = () => false){
    const surfaces = [];
    let live = [];
    const open = (runs, side, x, y, direction) => !covers(runs, side, y + 2) && !isBlocked(x + direction * 4, y + 2);
    columns.forEach((column, i) => {
        const before = i > 0 ? columns[i - 1].runs : [];
        const after = i + 1 < columns.length ? columns[i + 1].runs : [];
        live = column.runs.map(run => {
            let surface = live.find(s => s.points[s.points.length - 1].y === run.top0);
            if(!surface){
                surface = { points: [{ x: column.x0, y: run.top0 }], openLeft: open(before, "top1", column.x0, run.top0, -1) };
                surfaces.push(surface);
            }
            surface.points.push({ x: column.x1, y: run.top1 });
            surface.openRight = open(after, "top0", column.x1, run.top1, 1);
            return surface;
        });
    });
    return surfaces;
}

// Boundary loops with the solid on the left: outer loops run anticlockwise.
export function toLoops(columns){
    const edges = new Map();
    const key = (x, y) => x + "," + y;
    const edge = (x0, y0, x1, y1) => {
        const from = key(x0, y0);
        if(!edges.has(from)) edges.set(from, []);
        edges.get(from).push({ x: x1, y: y1, fromX: x0, fromY: y0 });
    };
    const cliff = (x, left, right) => {
        const ys = Array.from(new Set(
            left.reduce((all, r) => all.concat(r.bottom, r.top1), []).concat(right.reduce((all, r) => all.concat(r.bottom, r.top0), []))
        )).sort((a, b) => a - b);
        for(let i = 0; i + 1 < ys.length; i++){
            const middle = (ys[i] + ys[i + 1]) / 2;
            const inLeft = covers(left, "top1", middle), inRight = covers(right, "top0", middle);
            if(inLeft && !inRight) edge(x, ys[i], x, ys[i + 1]);
            if(inRight && !inLeft) edge(x, ys[i + 1], x, ys[i]);
        }
    };
    columns.forEach((column, i) => {
        cliff(column.x0, i > 0 ? columns[i - 1].runs : [], column.runs);
        column.runs.forEach(run => {
            edge(column.x0, run.bottom, column.x1, run.bottom);
            edge(column.x1, run.top1, column.x0, run.top0);
        });
    });
    cliff(columns[columns.length - 1].x1, columns[columns.length - 1].runs, []);

    const loops = [];
    while(edges.size > 0){
        const start = edges.values().next().value[0];
        const loop = [];
        let from = key(start.fromX, start.fromY);
        while(edges.has(from)){
            const next = edges.get(from).pop();
            if(edges.get(from).length === 0) edges.delete(from);
            loop.push({ x: next.fromX, y: next.fromY });
            from = key(next.x, next.y);
        }
        if(loop.length > 2) loops.push(straighten(loop));
    }
    return loops;
}

function straighten(loop){
    return loop.filter((p, i) => {
        const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
        const cross = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
        return Math.abs(cross) > 0.01 * Math.hypot(b.x - a.x, b.y - a.y);
    });
}

const area = loop => loop.reduce((sum, p, i) => {
    const q = loop[(i + 1) % loop.length];
    return sum + p.x * q.y - q.x * p.y;
}, 0) / 2;

// Shapes ready to extrude; radiusFor(point) rounds each outside corner.
export function toShapes(loops, radiusFor){
    const trace = (path, loop) => {
        loop.forEach((p, i) => {
            const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
            const inLength = Math.hypot(p.x - a.x, p.y - a.y), outLength = Math.hypot(b.x - p.x, b.y - p.y);
            const turn = ((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) / (inLength * outLength);
            const radius = turn > 0.7 ? Math.min(radiusFor(p), inLength / 2, outLength / 2) : 0;
            const sx = p.x - (p.x - a.x) / inLength * radius, sy = p.y - (p.y - a.y) / inLength * radius;
            if(i === 0) path.moveTo(sx, sy); else path.lineTo(sx, sy);
            if(radius) path.quadraticCurveTo(p.x, p.y, p.x + (b.x - p.x) / outLength * radius, p.y + (b.y - p.y) / outLength * radius);
        });
        return path;
    };
    const outer = loops.filter(loop => area(loop) > 0).map(loop => trace(new THREE.Shape(), loop));
    loops.filter(loop => area(loop) < 0).forEach(loop => outer[0] && outer[0].holes.push(trace(new THREE.Path(), loop)));
    return outer;
}
