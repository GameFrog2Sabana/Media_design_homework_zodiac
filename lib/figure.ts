import { normalizeEdgePairs } from "./edges";
import { hashString, mulberry32 } from "./geometry";
import type { ShapeAnalysis } from "./shape";
import type { FigureEdge, FigureKind, FigurePose, Point } from "./types";

const EPSILON = 1e-9;
const MAX_FIGURE_MARKS = 260;

export const FIGURE_KINDS: {
  id: FigureKind;
  label: string;
  group: "person" | "animal";
}[] = [
  { id: "human", label: "人", group: "person" },
  { id: "deer", label: "鹿", group: "animal" },
  { id: "fox", label: "狐", group: "animal" },
  { id: "wolf", label: "狼", group: "animal" },
  { id: "cat", label: "猫", group: "animal" },
  { id: "bear", label: "熊", group: "animal" },
  { id: "rabbit", label: "兎", group: "animal" },
  { id: "horse", label: "馬", group: "animal" },
  { id: "owl", label: "梟", group: "animal" },
  { id: "bird", label: "鳥", group: "animal" },
  { id: "whale", label: "鯨", group: "animal" },
  { id: "fish", label: "魚", group: "animal" },
  { id: "dragon", label: "龍", group: "animal" },
  { id: "serpent", label: "蛇", group: "animal" },
];

export const FIGURE_POSES: { id: FigurePose; label: string }[] = [
  { id: "standing", label: "立ち" },
  { id: "walking", label: "歩み" },
  { id: "running", label: "疾走" },
  { id: "leaping", label: "跳躍" },
  { id: "flying", label: "飛翔" },
  { id: "swimming", label: "遊泳" },
  { id: "perched", label: "止まり" },
  { id: "curled", label: "丸まり" },
  { id: "reaching", label: "手を伸ばす" },
];

const FIGURE_KIND_IDS = new Set<string>(FIGURE_KINDS.map((kind) => kind.id));
const FIGURE_POSE_IDS = new Set<string>(FIGURE_POSES.map((pose) => pose.id));

/**
 * Words that make a name read as a person or animal rather than a line shape.
 * The fallback name generator and the name validator share this list.
 */
export const CHARACTER_WORDS = [
  "灯守り",
  "星読み",
  "羊飼い",
  "旅人",
  "漁師",
  "狩人",
  "笛吹き",
  "機織り",
  "薬師",
  "渡し守",
  "舞い手",
  "祈り手",
  "人",
  "鹿",
  "狐",
  "狼",
  "猫",
  "熊",
  "兎",
  "馬",
  "梟",
  "鳥",
  "鯨",
  "魚",
  "龍",
  "竜",
  "蛇",
] as const;

const CHARACTER_WORD_SET = new Set<string>(CHARACTER_WORDS);

export function hasCharacterWord(value: string): boolean {
  const body = value.replace(/\s+/g, "").replace(/座$/, "");
  for (const word of CHARACTER_WORD_SET) {
    if (body.includes(word)) return true;
  }
  return false;
}

const KIND_LABELS = new Map<string, string>(
  FIGURE_KINDS.map((kind) => [kind.id, kind.label] as const),
);
const POSE_LABELS = new Map<string, string>(
  FIGURE_POSES.map((pose) => [pose.id, pose.label] as const),
);

export function isFigureKind(value: unknown): value is FigureKind {
  return typeof value === "string" && FIGURE_KIND_IDS.has(value);
}

export function isFigurePose(value: unknown): value is FigurePose {
  return typeof value === "string" && FIGURE_POSE_IDS.has(value);
}

export function figureKindLabel(kind: string | undefined): string {
  if (!kind) return "星の生き物";
  return KIND_LABELS.get(kind) ?? "星の生き物";
}

export function figurePoseLabel(pose: string | undefined): string {
  if (!pose) return "";
  return POSE_LABELS.get(pose) ?? "";
}

export type FigureRole = "glow" | "fill" | "outline" | "detail" | "eye";

/** One path in the human/animal figure layer, in art coordinates. */
export interface FigureMark {
  d: string;
  role: FigureRole;
  opacity: number;
  width?: number;
  dash?: string;
}

export interface FigureAnchors {
  head: Point;
  chest: Point;
  hip: Point;
  tail: Point;
}

export interface FigureLayer {
  kind: FigureKind;
  pose: FigurePose;
  marks: FigureMark[];
  anchors: FigureAnchors;
}

interface Vec {
  x: number;
  y: number;
}

function vec(x: number, y: number): Vec {
  return { x, y };
}

function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y };
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y };
}

function mul(a: Vec, scale: number): Vec {
  return { x: a.x * scale, y: a.y * scale };
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y;
}

function length(a: Vec): number {
  return Math.hypot(a.x, a.y);
}

function unit(a: Vec): Vec {
  const len = length(a);
  if (len < EPSILON) return vec(1, 0);
  return { x: a.x / len, y: a.y / len };
}

function perp(a: Vec): Vec {
  return { x: -a.y, y: a.x };
}

function neg(a: Vec): Vec {
  return { x: -a.x, y: -a.y };
}

function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function lerp(a: Vec, b: Vec, t: number): Vec {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function number(value: number): string {
  return Number.isFinite(value)
    ? Number(value.toFixed(3)).toString()
    : "0";
}

function linePath(a: Vec, b: Vec): string {
  return `M ${number(a.x)} ${number(a.y)} L ${number(b.x)} ${number(b.y)}`;
}

function polylinePath(points: Vec[], close = false): string {
  if (points.length === 0) return "";
  const head = `M ${number(points[0].x)} ${number(points[0].y)}`;
  const tail = points
    .slice(1)
    .map((point) => `L ${number(point.x)} ${number(point.y)}`)
    .join(" ");
  return close ? `${head} ${tail} Z` : `${head} ${tail}`;
}

/** Catmull-Rom through the points, emitted as cubic Beziers. */
function smoothOpen(points: Vec[]): string {
  if (points.length < 2) return "";
  let d = `M ${number(points[0].x)} ${number(points[0].y)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[Math.min(points.length - 1, index + 2)];
    const c1 = {
      x: p1.x + (p2.x - p0.x) / 6,
      y: p1.y + (p2.y - p0.y) / 6,
    };
    const c2 = {
      x: p2.x - (p3.x - p1.x) / 6,
      y: p2.y - (p3.y - p1.y) / 6,
    };
    d += ` C ${number(c1.x)} ${number(c1.y)} ${number(c2.x)} ${number(
      c2.y,
    )} ${number(p2.x)} ${number(p2.y)}`;
  }
  return d;
}

function smoothClosed(points: Vec[]): string {
  if (points.length < 3) return polylinePath(points, true);
  let d = `M ${number(points[0].x)} ${number(points[0].y)}`;
  for (let index = 0; index < points.length; index += 1) {
    const p0 = points[(index - 1 + points.length) % points.length];
    const p1 = points[index];
    const p2 = points[(index + 1) % points.length];
    const p3 = points[(index + 2) % points.length];
    const c1 = {
      x: p1.x + (p2.x - p0.x) / 6,
      y: p1.y + (p2.y - p0.y) / 6,
    };
    const c2 = {
      x: p2.x - (p3.x - p1.x) / 6,
      y: p2.y - (p3.y - p1.y) / 6,
    };
    d += ` C ${number(c1.x)} ${number(c1.y)} ${number(c2.x)} ${number(
      c2.y,
    )} ${number(p2.x)} ${number(p2.y)}`;
  }
  return `${d} Z`;
}

function ellipsePath(
  center: Vec,
  rx: number,
  ry: number,
  rotation = 0,
): string {
  const k = 0.5522847498307936;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const map = (x: number, y: number): Vec => ({
    x: center.x + x * cos - y * sin,
    y: center.y + x * sin + y * cos,
  });
  const p0 = map(rx, 0);
  const p1 = map(rx, ry * k);
  const p2 = map(rx * k, ry);
  const p3 = map(0, ry);
  const p4 = map(-rx * k, ry);
  const p5 = map(-rx, ry * k);
  const p6 = map(-rx, 0);
  const p7 = map(-rx, -ry * k);
  const p8 = map(-rx * k, -ry);
  const p9 = map(0, -ry);
  const p10 = map(rx * k, -ry);
  const p11 = map(rx, -ry * k);
  return [
    `M ${number(p0.x)} ${number(p0.y)}`,
    `C ${number(p1.x)} ${number(p1.y)} ${number(p2.x)} ${number(p2.y)} ${number(
      p3.x,
    )} ${number(p3.y)}`,
    `C ${number(p4.x)} ${number(p4.y)} ${number(p5.x)} ${number(p5.y)} ${number(
      p6.x,
    )} ${number(p6.y)}`,
    `C ${number(p7.x)} ${number(p7.y)} ${number(p8.x)} ${number(p8.y)} ${number(
      p9.x,
    )} ${number(p9.y)}`,
    `C ${number(p10.x)} ${number(p10.y)} ${number(p11.x)} ${number(
      p11.y,
    )} ${number(p0.x)} ${number(p0.y)}`,
    "Z",
  ].join(" ");
}

function circlePath(center: Vec, radius: number): string {
  return ellipsePath(center, radius, radius, 0);
}

/** A tapered capsule between two points. */
function capsulePath(
  a: Vec,
  b: Vec,
  widthA: number,
  widthB: number,
): string {
  const direction = unit(sub(b, a));
  const normal = perp(direction);
  const a1 = add(a, mul(normal, widthA / 2));
  const a2 = add(a, mul(normal, -widthA / 2));
  const b1 = add(b, mul(normal, widthB / 2));
  const b2 = add(b, mul(normal, -widthB / 2));
  return smoothClosed([a1, b1, b2, a2]);
}

/** The six outline points of a bent, tapered limb. */
function limbPoints(
  a: Vec,
  b: Vec,
  c: Vec,
  widthA: number,
  widthB: number,
  widthC: number,
): Vec[] {
  const d1 = unit(sub(b, a));
  const d2 = unit(sub(c, b));
  const n1 = perp(d1);
  const n2 = perp(d2);
  const a1 = add(a, mul(n1, widthA / 2));
  const a2 = add(a, mul(n1, -widthA / 2));
  const b1 = add(b, mul(n1, widthB / 2));
  const b2 = add(b, mul(n1, -widthB / 2));
  const c1 = add(c, mul(n2, widthC / 2));
  const c2 = add(c, mul(n2, -widthC / 2));
  return [a1, b1, c1, c2, b2, a2];
}

/** A limb with a bend at the middle joint. */
function limbPath(
  a: Vec,
  b: Vec,
  c: Vec,
  widthA: number,
  widthB: number,
  widthC: number,
): string {
  // The joint is a single bend, not a duplicated pair of points. Duplicating
  // the knee made smoothClosed draw a small loop at every ankle.
  return smoothClosed(limbPoints(a, b, c, widthA, widthB, widthC));
}

/**
 * The open side-and-tip outline of a limb. The hip end is left unstroked so a
 * rounded cap cannot read as a ring floating on the torso.
 */
function limbOutlinePath(
  a: Vec,
  b: Vec,
  c: Vec,
  widthA: number,
  widthB: number,
  widthC: number,
): string {
  return smoothOpen(limbPoints(a, b, c, widthA, widthB, widthC));
}

/** A pointed leaf, horn, ear, or feather. */
function spikePath(base: Vec, tip: Vec, width: number): string {
  const direction = unit(sub(tip, base));
  const normal = perp(direction);
  const left = add(base, mul(normal, width / 2));
  const right = add(base, mul(normal, -width / 2));
  const shoulder = lerp(base, tip, 0.45);
  return [
    `M ${number(left.x)} ${number(left.y)}`,
    `Q ${number(shoulder.x + normal.x * width * 0.4)} ${number(
      shoulder.y + normal.y * width * 0.4,
    )} ${number(tip.x)} ${number(tip.y)}`,
    `Q ${number(shoulder.x - normal.x * width * 0.4)} ${number(
      shoulder.y - normal.y * width * 0.4,
    )} ${number(right.x)} ${number(right.y)}`,
    "Z",
  ].join(" ");
}

export function suggestFigureKind(
  analysis: ShapeAnalysis,
  random: () => number = () => 0.5,
): FigureKind {
  const hasKind = (kind: string) =>
    analysis.components.some((component) => component.kind === kind);
  const hasPath = (shape: string) =>
    analysis.components.some((component) => component.pathShape === shape);
  const pools: FigureKind[][] = [];

  if (hasKind("branch")) {
    pools.push(["deer", "dragon", "owl", "fox", "wolf", "human"]);
  }
  if (hasKind("cycle")) {
    pools.push(["owl", "human", "fish", "serpent"]);
  }
  if (hasKind("chain")) {
    if (hasPath("arc")) {
      pools.push(["whale", "fish", "bird", "serpent"]);
    } else {
      pools.push(["fox", "wolf", "human", "horse", "bird"]);
    }
  }
  if (hasKind("mesh")) {
    pools.push(["bear", "owl", "dragon", "human"]);
  }
  if (analysis.components.length >= 2) {
    pools.push(["bird", "fish", "rabbit", "fox", "human"]);
  }
  if (analysis.hasLines && analysis.isolated.length > 0) {
    pools.push(["human", "owl", "cat", "rabbit"]);
  }
  if (!analysis.hasLines) {
    if (analysis.orientation === "horizontal") {
      pools.push(["whale", "fish", "bird", "fox"]);
    } else if (analysis.orientation === "vertical") {
      pools.push(["human", "owl", "deer", "dragon"]);
    } else if (analysis.orientation === "diagonal") {
      pools.push(["bird", "dragon", "human"]);
    } else if (analysis.orientation === "compact") {
      pools.push(["cat", "rabbit", "owl", "fox"]);
    } else {
      pools.push(["human", "deer", "fox", "owl"]);
    }
  }

  const pool =
    pools[Math.floor(random() * pools.length)] ??
    (["fox", "deer", "owl", "human"] as FigureKind[]);
  return pool[Math.floor(random() * pool.length)] ?? "fox";
}

export function suggestFigurePose(
  analysis: ShapeAnalysis,
  kind: FigureKind,
  random: () => number = () => 0.5,
): FigurePose {
  const pick = (pool: FigurePose[]): FigurePose =>
    pool[Math.floor(random() * pool.length)] ?? pool[0] ?? "standing";
  const hasCycle = analysis.components.some(
    (component) => component.kind === "cycle",
  );
  const hasBranch = analysis.components.some(
    (component) => component.kind === "branch",
  );
  const horizontal = analysis.orientation === "horizontal";
  const vertical = analysis.orientation === "vertical";
  const diagonal = analysis.orientation === "diagonal";
  const compact = analysis.orientation === "compact";

  if (kind === "human") {
    if (hasCycle) return pick(["standing", "reaching", "curled"]);
    if (horizontal) return pick(["walking", "running", "leaping"]);
    if (diagonal) return pick(["leaping", "running", "reaching"]);
    if (compact) return pick(["standing", "curled"]);
    return pick(["standing", "walking", "reaching"]);
  }

  if (
    kind === "deer" ||
    kind === "fox" ||
    kind === "wolf" ||
    kind === "cat" ||
    kind === "bear" ||
    kind === "rabbit" ||
    kind === "horse"
  ) {
    if (hasBranch) return pick(["standing", "leaping", "running"]);
    if (horizontal) return pick(["walking", "running", "leaping"]);
    if (diagonal) return pick(["leaping", "running"]);
    if (compact) return pick(["curled", "standing"]);
    return pick(["standing", "walking"]);
  }

  if (kind === "owl" || kind === "bird") {
    if (hasCycle) return pick(["perched", "flying"]);
    if (horizontal) return pick(["flying", "perched"]);
    if (vertical) return pick(["perched", "flying"]);
    if (compact) return pick(["perched", "curled"]);
    return pick(["flying", "perched"]);
  }

  if (kind === "whale" || kind === "fish") {
    if (horizontal) return pick(["swimming", "leaping"]);
    if (diagonal) return pick(["leaping", "swimming"]);
    if (compact) return pick(["curled", "swimming"]);
    return pick(["swimming", "leaping"]);
  }

  if (hasCycle) return pick(["curled", "flying"]);
  if (hasBranch) return pick(["flying", "leaping"]);
  if (horizontal) return pick(["swimming", "flying"]);
  if (diagonal) return pick(["flying", "leaping"]);
  return pick(["curled", "swimming"]);
}

export interface FigureBounds {
  x: number;
  y: number;
  size: number;
}

interface GraphComponent {
  members: number[];
  edges: FigureEdge[];
  kind: "chain" | "cycle" | "branch" | "mesh";
}

function graphComponents(
  starCount: number,
  edges: FigureEdge[],
): GraphComponent[] {
  const adjacency = Array.from({ length: starCount }, () => new Set<number>());
  const degree = new Array<number>(starCount).fill(0);
  for (const [a, b] of edges) {
    adjacency[a]?.add(b);
    adjacency[b]?.add(a);
    degree[a] += 1;
    degree[b] += 1;
  }

  const seen = new Set<number>();
  const components: GraphComponent[] = [];
  for (let start = 0; start < starCount; start += 1) {
    if (seen.has(start) || adjacency[start].size === 0) continue;
    const stack = [start];
    const members: number[] = [];
    seen.add(start);
    while (stack.length > 0) {
      const current = stack.pop() as number;
      members.push(current);
      for (const next of adjacency[current]) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    members.sort((a, b) => a - b);
    const memberSet = new Set(members);
    const componentEdges = edges.filter(
      ([a, b]) => memberSet.has(a) && memberSet.has(b),
    );
    const maxDegree = Math.max(...members.map((member) => degree[member]));
    const isCycle =
      members.length >= 3 &&
      componentEdges.length === members.length &&
      members.every((member) => degree[member] === 2);
    const kind: GraphComponent["kind"] = isCycle
      ? "cycle"
      : componentEdges.length === members.length - 1 && maxDegree <= 2
        ? "chain"
        : maxDegree >= 3
          ? "branch"
          : "mesh";
    components.push({ members, edges: componentEdges, kind });
  }
  return components.sort(
    (a, b) =>
      b.members.length - a.members.length || a.members[0] - b.members[0],
  );
}

/**
 * Pick the end of the graph that should become the figure's head. A standing
 * person and a perched bird want the topmost star; a running animal wants the
 * leftmost star. Wide drawings read left-to-right, tall drawings bottom-to-top.
 */
function chooseHeadIndex(points: Vec[], members: number[]): number {
  if (members.length === 0) return 0;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const index of members) {
    const point = points[index];
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const wide = maxX - minX > (maxY - minY) * 1.15;
  let best = members[0];
  for (const index of members) {
    const point = points[index];
    const current = points[best];
    if (wide) {
      if (
        point.x < current.x - EPSILON ||
        (Math.abs(point.x - current.x) <= EPSILON && point.y < current.y)
      ) {
        best = index;
      }
    } else if (
      point.y < current.y - EPSILON ||
      (Math.abs(point.y - current.y) <= EPSILON && point.x < current.x)
    ) {
      best = index;
    }
  }
  return best;
}

/**
 * The farthest star reachable from the chosen head. The unique path to it
 * becomes the spine. Anchoring at the head keeps a human upright and stops a
 * short side branch from stealing the body from the main chain.
 */
function farthestPathFrom(
  component: GraphComponent,
  points: Vec[],
  start: number,
): number[] {
  const adjacency = new Map<number, Set<number>>();
  for (const member of component.members) adjacency.set(member, new Set());
  for (const [a, b] of component.edges) {
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
  }

  const distances = new Map<number, number>();
  const parents = new Map<number, number | null>();
  const unvisited = new Set<number>(component.members);
  for (const member of component.members) {
    distances.set(member, Number.POSITIVE_INFINITY);
    parents.set(member, null);
  }
  distances.set(start, 0);

  while (unvisited.size > 0) {
    let current: number | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const member of unvisited) {
      const candidate = distances.get(member) ?? Number.POSITIVE_INFINITY;
      if (candidate < best) {
        best = candidate;
        current = member;
      }
    }
    if (current === null || best === Number.POSITIVE_INFINITY) break;
    unvisited.delete(current);
    for (const next of adjacency.get(current) ?? []) {
      if (!unvisited.has(next)) continue;
      const candidate = best + distance(points[current], points[next]);
      if (candidate < (distances.get(next) ?? Number.POSITIVE_INFINITY)) {
        distances.set(next, candidate);
        parents.set(next, current);
      }
    }
  }

  let end = start;
  let farthest = -1;
  for (const member of component.members) {
    const candidate = distances.get(member) ?? -1;
    if (candidate > farthest) {
      farthest = candidate;
      end = member;
    }
  }

  const path: number[] = [];
  let cursor: number | null = end;
  while (cursor !== null) {
    path.push(cursor);
    cursor = parents.get(cursor) ?? null;
  }
  path.reverse();
  return path;
}

function principalAxis(points: Vec[]): {
  center: Vec;
  axis: Vec;
  normal: Vec;
} {
  if (points.length === 0) {
    return { center: vec(0, 0), axis: vec(1, 0), normal: vec(0, 1) };
  }
  const center = points.reduce(
    (sum, point) => add(sum, point),
    vec(0, 0),
  );
  const mean = mul(center, 1 / points.length);
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const point of points) {
    const dx = point.x - mean.x;
    const dy = point.y - mean.y;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const axis = unit(vec(Math.cos(angle), Math.sin(angle)));
  return { center: mean, axis, normal: perp(axis) };
}

interface Branch {
  index: number;
  point: Vec;
  t: number;
  offset: number;
}

interface Spine {
  indices: number[];
  points: Vec[];
  cumulative: number[];
  total: number;
  head: Vec;
  tail: Vec;
  center: Vec;
  u: Vec;
  v: Vec;
  branches: Branch[];
  ring: Vec[];
  ringCenter: Vec | null;
}

function makeSpine(points: Vec[], indices: number[], ring: Vec[] = []): Spine {
  const spinePoints = indices.map((index) => points[index]);
  const cumulative = [0];
  for (let index = 1; index < spinePoints.length; index += 1) {
    cumulative.push(
      cumulative[index - 1] + distance(spinePoints[index - 1], spinePoints[index]),
    );
  }
  const total = cumulative[cumulative.length - 1] ?? 0;
  const head = spinePoints[0] ?? vec(0, 0);
  const tail = spinePoints[spinePoints.length - 1] ?? head;
  const u = unit(sub(tail, head));
  const v = perp(u);
  const center =
    spinePoints.length > 0
      ? mul(
          spinePoints.reduce((sum, point) => add(sum, point), vec(0, 0)),
          1 / spinePoints.length,
        )
      : head;
  return {
    indices,
    points: spinePoints,
    cumulative,
    total,
    head,
    tail,
    center,
    u,
    v,
    branches: [],
    ring,
    ringCenter:
      ring.length > 0
        ? mul(ring.reduce((sum, point) => add(sum, point), vec(0, 0)), 1 / ring.length)
        : null,
  };
}

function locateOnSpine(
  spine: Spine,
  point: Vec,
): { t: number; offset: number } {
  if (spine.points.length < 2 || spine.total < EPSILON) {
    return { t: 0, offset: 0 };
  }
  let best = { t: 0, offset: 0, distance: Number.POSITIVE_INFINITY };
  for (let index = 0; index < spine.points.length - 1; index += 1) {
    const a = spine.points[index];
    const b = spine.points[index + 1];
    const ab = sub(b, a);
    const segmentLength = length(ab);
    if (segmentLength < EPSILON) continue;
    const direction = unit(ab);
    const along = clamp(dot(sub(point, a), direction), 0, segmentLength);
    const projected = add(a, mul(direction, along));
    const dist = distance(point, projected);
    if (dist < best.distance) {
      best = {
        t: (spine.cumulative[index] + along) / spine.total,
        offset: dot(sub(point, projected), perp(direction)),
        distance: dist,
      };
    }
  }
  return { t: best.t, offset: best.offset };
}

function buildSpine(points: Vec[], edges: FigureEdge[]): Spine {
  const components = graphComponents(points.length, edges);
  const main = components[0];

  if (!main) {
    const axis = principalAxis(points);
    const ordered = points
      .map((point, index) => ({ index, projection: dot(point, axis.axis) }))
      .sort((a, b) => a.projection - b.projection)
      .map((entry) => entry.index);
    return makeSpine(points, ordered);
  }

  if (main.kind === "cycle") {
    const center =
      main.members
        .map((index) => points[index])
        .reduce((sum, point) => add(sum, point), vec(0, 0));
    const centroid = mul(center, 1 / main.members.length);
    const sorted = [...main.members].sort((a, b) => {
      const angleA = Math.atan2(
        points[a].y - centroid.y,
        points[a].x - centroid.x,
      );
      const angleB = Math.atan2(
        points[b].y - centroid.y,
        points[b].x - centroid.x,
      );
      return angleA - angleB;
    });
    const ring = sorted.map((index) => points[index]);

    // A cycle has no natural head or tail. Draw a synthetic vertical spine
    // through the ring's centroid so the figure sits inside its own halo
    // instead of hanging off one edge of the drawn loop.
    let vertical = 0;
    let horizontal = 0;
    for (const point of ring) {
      vertical = Math.max(vertical, Math.abs(point.y - centroid.y));
      horizontal = Math.max(horizontal, Math.abs(point.x - centroid.x));
    }
    const radius = Math.max(vertical * 1.1, horizontal * 0.72, 30);
    const top = vec(centroid.x, centroid.y - radius);
    const bottom = vec(centroid.x, centroid.y + radius);
    const spine = makeSpine(
      [...points, top, bottom],
      [points.length, points.length + 1],
      ring,
    );
    spine.center = centroid;
    return spine;
  }

  const head = chooseHeadIndex(points, main.members);
  const path = farthestPathFrom(main, points, head);
  const spine = makeSpine(points, path);
  const onPath = new Set(path);
  spine.branches = main.members
    .filter((index) => !onPath.has(index))
    .map((index) => {
      const location = locateOnSpine(spine, points[index]);
      return {
        index,
        point: points[index],
        t: location.t,
        offset: location.offset,
      };
    });
  return spine;
}

function spinePointAt(spine: Spine, t: number): Vec {
  if (spine.points.length === 0) return vec(0, 0);
  if (spine.points.length === 1 || spine.total < EPSILON) {
    return spine.points[0];
  }
  const target = clamp(t, 0, 1) * spine.total;
  for (let index = 1; index < spine.points.length; index += 1) {
    if (target <= spine.cumulative[index]) {
      const segmentLength =
        spine.cumulative[index] - spine.cumulative[index - 1];
      const local =
        segmentLength < EPSILON
          ? 0
          : (target - spine.cumulative[index - 1]) / segmentLength;
      return lerp(spine.points[index - 1], spine.points[index], local);
    }
  }
  return spine.points[spine.points.length - 1];
}

function spineTangentAt(spine: Spine, t: number): Vec {
  const epsilon = 0.01;
  const a = spinePointAt(spine, t - epsilon);
  const b = spinePointAt(spine, t + epsilon);
  return unit(sub(b, a));
}

function spineNormalAt(spine: Spine, t: number): Vec {
  return perp(spineTangentAt(spine, t));
}

interface FigureFrame {
  spine: Spine;
  length: number;
  head: Vec;
  tail: Vec;
  u: Vec;
  v: Vec;
  curve: (t: number) => number;
}

function buildFrame(spine: Spine, bounds?: FigureBounds): FigureFrame {
  const span = Math.max(spine.total, 1);
  const edgeDistance = bounds
    ? Math.min(
        Math.abs(spine.center.x - bounds.x),
        Math.abs(bounds.x + bounds.size - spine.center.x),
        Math.abs(spine.center.y - bounds.y),
        Math.abs(bounds.y + bounds.size - spine.center.y),
      )
    : 210;
  const length = clamp(
    span,
    76,
    Math.min(196, Math.max(76, edgeDistance * 1.35)),
  );
  const u = unit(sub(spine.tail, spine.head));
  const v = perp(u);
  const curve = (t: number): number => {
    const tt = clamp(t, 0, 1);
    const spinePoint = spinePointAt(spine, tt);
    const straight = add(spine.head, mul(u, tt * spine.total));
    return dot(sub(spinePoint, straight), v);
  };
  return {
    spine,
    length,
    head: spine.head,
    tail: spine.tail,
    u,
    v,
    curve,
  };
}

/** Point at a fraction t along the visual body axis, offset by n * length. */
function pointAt(frame: FigureFrame, t: number, n: number): Vec {
  const tt = clamp(t, 0, 1);
  const base = add(frame.head, mul(frame.u, t * frame.length));
  return add(base, mul(frame.v, frame.curve(tt) + n * frame.length));
}

/** Point offset from the spine in a world direction (e.g. down, side). */
function worldAt(
  frame: FigureFrame,
  t: number,
  direction: Vec,
  amount: number,
): Vec {
  return add(pointAt(frame, t, 0), mul(direction, amount * frame.length));
}

function branchAt(
  branches: Branch[],
  side: 1 | -1,
  tMin: number,
  tMax: number,
): Branch | null {
  let best: Branch | null = null;
  for (const branch of branches) {
    if (branch.t < tMin || branch.t > tMax) continue;
    const signed = branch.offset * side;
    if (signed <= 0) continue;
    if (!best || Math.abs(branch.offset) > Math.abs(best.offset)) {
      best = branch;
    }
  }
  return best;
}

function branchPoint(branch: Branch | null): Vec | null {
  return branch ? branch.point : null;
}

/**
 * A branch star can be far from the body. Limbs may acknowledge its direction,
 * but they must stay within a believable arm's reach instead of stretching
 * across the whole drawing.
 */
function reachToward(origin: Vec, target: Vec, maxDistance: number): Vec {
  const delta = sub(target, origin);
  const span = length(delta);
  if (span <= maxDistance || span < EPSILON) return target;
  return add(origin, mul(unit(delta), maxDistance));
}

class Pen {
  marks: FigureMark[] = [];

  private push(mark: FigureMark): void {
    if (this.marks.length < MAX_FIGURE_MARKS) this.marks.push(mark);
  }

  glow(d: string, opacity = 0.06): void {
    this.push({ d, role: "glow", opacity });
  }

  fill(d: string, opacity = 0.13): void {
    this.push({ d, role: "fill", opacity });
  }

  outline(d: string, opacity = 0.62, width = 1.5): void {
    this.push({ d, role: "outline", opacity, width });
  }

  detail(d: string, opacity = 0.4, width = 0.9, dash?: string): void {
    this.push({ d, role: "detail", opacity, width, dash });
  }

  eye(d: string, opacity = 0.94): void {
    this.push({ d, role: "eye", opacity });
  }

  silhouette(d: string, fillOpacity = 0.13, outlineOpacity = 0.62): void {
    this.fill(d, fillOpacity);
    this.outline(d, outlineOpacity);
  }
}

/**
 * Fill a limb and stroke only its sides and tip. The hip edge stays open, so
 * the limb blends into the torso instead of showing a round cap.
 */
function limbSilhouette(
  pen: Pen,
  a: Vec,
  b: Vec,
  c: Vec,
  widthA: number,
  widthB: number,
  widthC: number,
  fillOpacity = 0.12,
  outlineOpacity = 0.55,
): void {
  pen.fill(limbPath(a, b, c, widthA, widthB, widthC), fillOpacity);
  pen.outline(
    limbOutlinePath(a, b, c, widthA, widthB, widthC),
    outlineOpacity,
    1.5,
  );
}

function drawHuman(
  pen: Pen,
  frame: FigureFrame,
  pose: FigurePose,
  branches: Branch[],
): void {
  const L = frame.length;
  const vertical = Math.abs(frame.u.y) > Math.abs(frame.u.x) * 0.8;
  const face = vertical ? frame.v : neg(frame.u);
  const back = neg(face);
  const side = perp(face);
  const up = vec(0, -1);
  const head = pointAt(frame, 0.03, 0);
  const headR = 0.088 * L;

  // A cloak and hood sit behind the body and make the silhouette read as a
  // person even when the drawn line is short.
  const cloak = smoothClosed([
    pointAt(frame, 0.13, -0.08),
    pointAt(frame, 0.18, -0.16),
    pointAt(frame, 0.32, -0.18),
    pointAt(frame, 0.48, -0.16),
    pointAt(frame, 0.62, -0.2),
    pointAt(frame, 0.68, -0.12),
    pointAt(frame, 0.66, 0.02),
    pointAt(frame, 0.62, 0.14),
    pointAt(frame, 0.48, 0.18),
    pointAt(frame, 0.32, 0.17),
    pointAt(frame, 0.18, 0.15),
    pointAt(frame, 0.13, 0.08),
  ]);
  pen.fill(cloak, 0.07);
  pen.outline(cloak, 0.3, 1.1);
  pen.fill(
    ellipsePath(
      add(head, add(mul(back, 0.035 * L), mul(up, 0.01 * L))),
      headR * 1.12,
      headR * 1.28,
    ),
    0.06,
  );

  // Neck.
  pen.silhouette(
    capsulePath(
      add(head, mul(up, 0.06 * L)),
      pointAt(frame, 0.15, 0),
      0.048 * L,
      0.062 * L,
    ),
    0.1,
    0.5,
  );

  // Torso.
  const torso = smoothClosed([
    pointAt(frame, 0.12, -0.05),
    pointAt(frame, 0.16, -0.13),
    pointAt(frame, 0.24, -0.14),
    pointAt(frame, 0.34, -0.105),
    pointAt(frame, 0.42, -0.085),
    pointAt(frame, 0.5, -0.105),
    pointAt(frame, 0.56, -0.08),
    pointAt(frame, 0.58, 0),
    pointAt(frame, 0.56, 0.08),
    pointAt(frame, 0.5, 0.105),
    pointAt(frame, 0.42, 0.085),
    pointAt(frame, 0.34, 0.105),
    pointAt(frame, 0.24, 0.14),
    pointAt(frame, 0.16, 0.13),
    pointAt(frame, 0.12, 0.05),
  ]);
  pen.silhouette(torso, 0.13, 0.62);

  // Arms. When the graph has a branch on the matching side, the hand reaches
  // toward that actual star instead of a decorative position.
  for (const sign of [-1, 1] as const) {
    const shoulder = pointAt(frame, 0.17, sign * 0.1);
    const branch =
      branches
        .filter((candidate) => candidate.t >= 0.05 && candidate.t <= 0.6)
        .map((candidate) => ({
          candidate,
          reach: distance(shoulder, candidate.point),
        }))
        .filter(({ reach }) => reach < 0.42 * L)
        .sort((a, b) => a.reach - b.reach)[0]?.candidate ?? null;
    let elbow = pointAt(frame, 0.3, sign * 0.18);
    let hand = pointAt(frame, 0.44, sign * 0.19);

    if (pose === "reaching") {
      elbow = pointAt(frame, 0.27, sign * 0.22);
      hand = branch
        ? reachToward(shoulder, branch.point, 0.3 * L)
        : pointAt(frame, 0.38, sign * 0.31);
    } else if (pose === "leaping") {
      elbow = pointAt(frame, 0.26, sign * 0.21);
      hand = branch
        ? reachToward(shoulder, branch.point, 0.28 * L)
        : pointAt(frame, 0.18, sign * 0.29);
    } else if (pose === "running") {
      elbow = pointAt(frame, 0.29, sign * 0.22);
      hand = pointAt(frame, 0.41, sign * 0.12);
    } else if (pose === "walking") {
      const swing = sign > 0 ? 0.035 : -0.035;
      elbow = pointAt(frame, 0.3, sign * 0.19);
      hand = pointAt(frame, 0.43 + swing, sign * 0.21);
    } else if (pose === "curled") {
      elbow = pointAt(frame, 0.4, sign * 0.17);
      hand = pointAt(frame, 0.52, sign * 0.09);
    }

    // A standing or walking figure gestures toward a real branch star when it
    // is within reach, so the drawn line becomes part of the pose.
    if (
      branch &&
      (pose === "standing" || pose === "walking") &&
      distance(shoulder, branch.point) < 0.44 * L
    ) {
      hand = reachToward(shoulder, branch.point, 0.38 * L);
    }

    limbSilhouette(
      pen,
      shoulder,
      elbow,
      hand,
      0.045 * L,
      0.048 * L,
      0.035 * L,
      0.12,
      0.55,
    );
    pen.silhouette(circlePath(hand, 0.025 * L), 0.3, 0.46);
  }

  // Legs.
  for (const sign of [-1, 1] as const) {
    const hip = pointAt(frame, 0.49, sign * 0.045);
    let knee = pointAt(frame, 0.75, sign * 0.09);
    let foot = pointAt(frame, 0.96, sign * 0.08);

    if (pose === "walking") {
      if (sign > 0) {
        knee = pointAt(frame, 0.74, 0.1);
        foot = pointAt(frame, 0.92, 0.07);
      } else {
        knee = pointAt(frame, 0.73, -0.13);
        foot = pointAt(frame, 0.99, -0.15);
      }
    } else if (pose === "running") {
      if (sign > 0) {
        knee = pointAt(frame, 0.78, 0.14);
        foot = pointAt(frame, 1.02, 0.18);
      } else {
        knee = pointAt(frame, 0.7, -0.16);
        foot = pointAt(frame, 0.86, -0.2);
      }
    } else if (pose === "leaping") {
      if (sign > 0) {
        knee = pointAt(frame, 0.76, 0.16);
        foot = pointAt(frame, 0.96, 0.22);
      } else {
        knee = pointAt(frame, 0.7, -0.18);
        foot = pointAt(frame, 0.6, -0.24);
      }
    } else if (pose === "curled") {
      knee = pointAt(frame, 0.66, sign * 0.17);
      foot = pointAt(frame, 0.58, sign * 0.12);
    }

    limbSilhouette(
      pen,
      hip,
      knee,
      foot,
      0.05 * L,
      0.06 * L,
      0.044 * L,
      0.12,
      0.55,
    );
    pen.silhouette(
      capsulePath(
        foot,
        add(foot, mul(face, 0.05 * L)),
        0.05 * L,
        0.03 * L,
      ),
      0.3,
      0.46,
    );
  }

  // Face, hair and clothing details.
  pen.detail(
    polylinePath([pointAt(frame, 0.16, -0.05), pointAt(frame, 0.22, 0), pointAt(frame, 0.16, 0.05)]),
    0.42,
    0.9,
  );
  pen.detail(
    linePath(pointAt(frame, 0.44, -0.09), pointAt(frame, 0.44, 0.09)),
    0.38,
    0.9,
  );
  pen.outline(circlePath(pointAt(frame, 0.44, 0), 0.018 * L), 0.4, 0.8);

  const eyeCenter = add(
    head,
    add(mul(face, 0.045 * L), mul(up, 0.005 * L)),
  );
  for (const eyeSign of [-1, 1] as const) {
    pen.eye(
      ellipsePath(
        add(eyeCenter, mul(side, eyeSign * 0.021 * L)),
        0.012 * L,
        0.014 * L,
      ),
      0.94,
    );
  }
  pen.detail(
    smoothOpen([
      add(head, mul(face, 0.07 * L)),
      add(head, add(mul(face, 0.085 * L), mul(up, 0.006 * L))),
      add(head, add(mul(face, 0.07 * L), mul(up, 0.014 * L))),
    ]),
    0.45,
    0.85,
  );
  pen.detail(
    smoothOpen([
      add(head, add(mul(face, 0.058 * L), mul(up, 0.034 * L))),
      add(head, add(mul(face, 0.072 * L), mul(up, 0.04 * L))),
      add(head, add(mul(face, 0.058 * L), mul(up, 0.046 * L))),
    ]),
    0.38,
    0.8,
  );
  pen.outline(
    ellipsePath(
      add(head, add(mul(side, 0.072 * L), mul(up, 0.005 * L))),
      0.014 * L,
      0.025 * L,
    ),
    0.4,
    0.8,
  );
  for (const hairSign of [-1, 0, 1] as const) {
    pen.detail(
      smoothOpen([
        add(head, add(mul(up, 0.075 * L), mul(side, hairSign * 0.02 * L))),
        add(
          head,
          add(
            mul(up, 0.09 * L),
            add(mul(back, 0.02 * L), mul(side, hairSign * 0.045 * L)),
          ),
        ),
        add(
          head,
          add(
            mul(up, 0.055 * L),
            add(mul(back, 0.065 * L), mul(side, hairSign * 0.055 * L)),
          ),
        ),
      ]),
      0.3,
      0.75,
    );
  }
}

function downDirection(frame: FigureFrame): Vec {
  const candidate = frame.v;
  if (Math.abs(candidate.y) >= Math.abs(candidate.x)) {
    return candidate.y >= 0 ? candidate : neg(candidate);
  }
  return candidate.x >= 0 ? candidate : neg(candidate);
}

/** A tapered ribbon around a curved centerline. */
function ribbonPath(
  points: Vec[],
  widthStart: number,
  widthEnd: number,
): string {
  if (points.length < 2) return "";
  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const direction = unit(sub(next, previous));
    const normal = perp(direction);
    const t = points.length === 1 ? 0 : index / (points.length - 1);
    const width = widthStart + (widthEnd - widthStart) * t;
    left.push(add(points[index], mul(normal, width / 2)));
    right.push(add(points[index], mul(normal, -width / 2)));
  }
  return smoothClosed([...left, ...right.reverse()]);
}

interface QuadrupedProfile {
  muzzle: number;
  headHeight: number;
  earLength: number;
  earWidth: number;
  bodyHeight: number;
  tail: "bushy" | "long" | "short" | "flowing" | "puff";
}

const QUADRUPED_PROFILES: Record<
  Extract<
    FigureKind,
    "deer" | "fox" | "wolf" | "cat" | "bear" | "rabbit" | "horse"
  >,
  QuadrupedProfile
> = {
  deer: {
    muzzle: 0.12,
    headHeight: 0.062,
    earLength: 0.085,
    earWidth: 0.038,
    bodyHeight: 0.105,
    tail: "short",
  },
  fox: {
    muzzle: 0.105,
    headHeight: 0.066,
    earLength: 0.1,
    earWidth: 0.045,
    bodyHeight: 0.1,
    tail: "bushy",
  },
  wolf: {
    muzzle: 0.11,
    headHeight: 0.07,
    earLength: 0.075,
    earWidth: 0.04,
    bodyHeight: 0.11,
    tail: "bushy",
  },
  cat: {
    muzzle: 0.07,
    headHeight: 0.062,
    earLength: 0.055,
    earWidth: 0.04,
    bodyHeight: 0.095,
    tail: "long",
  },
  bear: {
    muzzle: 0.075,
    headHeight: 0.085,
    earLength: 0.045,
    earWidth: 0.045,
    bodyHeight: 0.145,
    tail: "puff",
  },
  rabbit: {
    muzzle: 0.055,
    headHeight: 0.06,
    earLength: 0.16,
    earWidth: 0.032,
    bodyHeight: 0.095,
    tail: "puff",
  },
  horse: {
    muzzle: 0.15,
    headHeight: 0.065,
    earLength: 0.07,
    earWidth: 0.03,
    bodyHeight: 0.11,
    tail: "flowing",
  },
};

function drawQuadruped(
  pen: Pen,
  frame: FigureFrame,
  kind: Extract<
    FigureKind,
    "deer" | "fox" | "wolf" | "cat" | "bear" | "rabbit" | "horse"
  >,
  pose: FigurePose,
  branches: Branch[],
): void {
  const L = frame.length;
  const profile = QUADRUPED_PROFILES[kind];
  const down = downDirection(frame);
  const up = neg(down);
  const forward = neg(frame.u);
  const head = pointAt(frame, 0.02, 0);

  // Barrel of the body. Kept for after the legs so their hip caps disappear
  // under the torso.

  // Neck and head.
  const chest = worldAt(frame, 0.2, up, profile.bodyHeight * 0.25);
  pen.silhouette(
    ribbonPath(
      [head, add(head, mul(forward, 0.06 * L)), chest],
      profile.headHeight * 0.85 * L,
      profile.bodyHeight * 0.72 * L,
    ),
    0.14,
    0.6,
  );

  const headTop = add(head, mul(up, profile.headHeight * 0.55 * L));
  const headBack = add(head, mul(forward, -0.04 * L));
  const nose = add(head, mul(forward, profile.muzzle * L));
  const headBottom = add(head, mul(down, profile.headHeight * 0.42 * L));
  const jaw = add(head, add(mul(forward, -0.02 * L), mul(down, profile.headHeight * 0.5 * L)));
  const headShape = smoothClosed([
    headBack,
    headTop,
    add(
      head,
      add(mul(forward, profile.muzzle * 0.55 * L), mul(up, profile.headHeight * 0.38 * L)),
    ),
    nose,
    add(
      head,
      add(mul(forward, profile.muzzle * 0.55 * L), mul(down, profile.headHeight * 0.32 * L)),
    ),
    headBottom,
    jaw,
  ]);
  pen.silhouette(headShape, 0.16, 0.66);

  // Ears.
  for (const earSign of [-1, 1] as const) {
    const base = add(
      add(head, mul(up, profile.headHeight * 0.48 * L)),
      mul(forward, earSign * 0.025 * L),
    );
    const tip = add(
      add(base, mul(up, profile.earLength * L)),
      mul(forward, earSign * 0.012 * L),
    );
    pen.silhouette(
      spikePath(base, tip, profile.earWidth * L),
      0.14,
      0.55,
    );
  }

  // Antlers follow real branch stars when the drawing has them.
  if (kind === "deer") {
    const upSign: 1 | -1 = dot(up, frame.v) >= 0 ? 1 : -1;
    const antlerBranch = branchAt(branches, upSign, 0, 0.3);
    for (const antlerSign of [-1, 1] as const) {
      const base = add(
        add(head, mul(up, profile.headHeight * 0.5 * L)),
        mul(forward, antlerSign * 0.018 * L),
      );
      const mid = add(
        add(base, mul(up, 0.1 * L)),
        mul(forward, antlerSign * 0.035 * L),
      );
      const tip =
        antlerBranch && antlerSign > 0
          ? antlerBranch.point
          : add(
              add(mid, mul(up, 0.12 * L)),
              mul(forward, antlerSign * 0.04 * L),
            );
      pen.silhouette(capsulePath(base, mid, 0.022 * L, 0.014 * L), 0.16, 0.58);
      pen.silhouette(capsulePath(mid, tip, 0.014 * L, 0.006 * L), 0.16, 0.58);
      for (const tine of [0.3, 0.62] as const) {
        const joint = lerp(mid, tip, tine);
        const tineTip = add(
          add(joint, mul(up, 0.065 * L)),
          mul(forward, antlerSign * 0.055 * L),
        );
        pen.detail(capsulePath(joint, tineTip, 0.009 * L, 0.003 * L), 0.5, 0.7);
      }
    }
  }

  const legScale = kind === "deer" ? 0.82 : kind === "bear" ? 1.1 : 1;
  // Four legs, with the far pair drawn more faintly.
  const legPairs = [
    { t: 0.22, phase: -1, far: true },
    { t: 0.28, phase: 0, far: false },
    { t: 0.64, phase: -1, far: true },
    { t: 0.7, phase: 0, far: false },
  ];
  for (const leg of legPairs) {
    const hip = worldAt(frame, leg.t, down, profile.bodyHeight * 0.58);
    let kneeT = leg.t + 0.12;
    let footT = leg.t + 0.23;
    let kneeDepth = 0.13;
    let footDepth = 0.22;

    if (pose === "running") {
      kneeT = leg.t + (leg.phase < 0 ? 0.1 : 0.14);
      footT = leg.t + (leg.phase < 0 ? 0.16 : 0.28);
      kneeDepth = 0.15;
      footDepth = 0.25;
    } else if (pose === "walking") {
      kneeT = leg.t + (leg.phase < 0 ? 0.1 : 0.13);
      footT = leg.t + (leg.phase < 0 ? 0.2 : 0.25);
    } else if (pose === "leaping") {
      if (leg.t < 0.5) {
        kneeT = leg.t + 0.02;
        footT = leg.t - 0.08;
      } else {
        kneeT = leg.t + 0.17;
        footT = leg.t + 0.3;
      }
      kneeDepth = 0.12;
      footDepth = 0.2;
    } else if (pose === "curled" || pose === "swimming") {
      kneeT = leg.t + 0.05;
      footT = leg.t + 0.1;
      kneeDepth = 0.08;
      footDepth = 0.12;
    }

    const knee = worldAt(frame, kneeT, down, kneeDepth);
    const foot = worldAt(frame, footT, down, footDepth);
    if (leg.far) {
      pen.fill(
        limbPath(
          hip,
          knee,
          foot,
          0.045 * legScale * L,
          0.058 * legScale * L,
          0.042 * legScale * L,
        ),
        0.08,
      );
      pen.outline(
        limbOutlinePath(
          hip,
          knee,
          foot,
          0.045 * legScale * L,
          0.058 * legScale * L,
          0.042 * legScale * L,
        ),
        0.34,
        1.1,
      );
    } else {
      limbSilhouette(
        pen,
        hip,
        knee,
        foot,
        0.045 * legScale * L,
        0.058 * legScale * L,
        0.042 * legScale * L,
        0.16,
        0.58,
      );
    }
    pen.silhouette(
      capsulePath(
        foot,
        add(foot, mul(forward, 0.04 * L)),
        0.052 * legScale * L,
        0.032 * legScale * L,
      ),
      leg.far ? 0.08 : 0.16,
      leg.far ? 0.32 : 0.54,
    );
  }

  // Tail.
  const tailBase = worldAt(frame, 0.86, up, profile.bodyHeight * 0.16);
  if (profile.tail === "bushy") {
    const tailPoints = [
      tailBase,
      add(tailBase, add(mul(forward, -0.09 * L), mul(up, 0.07 * L))),
      add(tailBase, add(mul(forward, -0.2 * L), mul(up, 0.1 * L))),
      add(tailBase, add(mul(forward, -0.3 * L), mul(down, 0.02 * L))),
    ];
    const tail = ribbonPath(tailPoints, 0.13 * L, 0.035 * L);
    pen.silhouette(tail, 0.16, 0.58);
    pen.detail(
      smoothOpen(tailPoints.slice(1)),
      0.36,
      0.8,
    );
  } else if (profile.tail === "long") {
    const tailPoints = [
      tailBase,
      add(tailBase, add(mul(forward, -0.1 * L), mul(up, 0.09 * L))),
      add(tailBase, add(mul(forward, -0.18 * L), mul(up, 0.19 * L))),
      add(tailBase, add(mul(forward, -0.26 * L), mul(up, 0.21 * L))),
    ];
    pen.silhouette(ribbonPath(tailPoints, 0.038 * L, 0.012 * L), 0.14, 0.54);
  } else if (profile.tail === "short") {
    pen.silhouette(
      capsulePath(
        tailBase,
        add(tailBase, add(mul(forward, -0.1 * L), mul(up, 0.05 * L))),
        0.045 * L,
        0.018 * L,
      ),
      0.14,
      0.52,
    );
  } else if (profile.tail === "flowing") {
    for (const strand of [-1, 0, 1] as const) {
      const points = [
        tailBase,
        add(tailBase, add(mul(forward, -0.09 * L), mul(down, 0.04 * L + strand * 0.015 * L))),
        add(tailBase, add(mul(forward, -0.18 * L), mul(down, 0.12 * L + strand * 0.035 * L))),
        add(tailBase, add(mul(forward, -0.27 * L), mul(down, 0.2 * L + strand * 0.05 * L))),
      ];
      pen.detail(ribbonPath(points, 0.035 * L, 0.008 * L), 0.4, 0.7);
    }
  } else {
    pen.silhouette(circlePath(add(tailBase, mul(forward, -0.05 * L)), 0.045 * L), 0.16, 0.5);
  }

  // Barrel of the body, over the top of the legs.
  const topProfile = [0.14, 0.22, 0.4, 0.58, 0.74, 0.84];
  const topHeights = [
    profile.bodyHeight * 0.45,
    profile.bodyHeight * 0.92,
    profile.bodyHeight,
    profile.bodyHeight * 0.96,
    profile.bodyHeight * 0.72,
    profile.bodyHeight * 0.28,
  ];
  const bottomProfile = [0.84, 0.74, 0.58, 0.4, 0.22, 0.14];
  const bottomHeights = [
    profile.bodyHeight * 0.18,
    profile.bodyHeight * 0.58,
    profile.bodyHeight * 0.78,
    profile.bodyHeight * 0.82,
    profile.bodyHeight * 0.68,
    profile.bodyHeight * 0.3,
  ];
  const body = smoothClosed([
    ...topProfile.map((t, index) => worldAt(frame, t, up, topHeights[index])),
    ...bottomProfile.map((t, index) =>
      worldAt(frame, t, down, bottomHeights[index]),
    ),
  ]);
  pen.silhouette(body, 0.16, 0.64);

  // Face details.
  const eye = add(
    head,
    add(mul(forward, 0.028 * L), mul(up, profile.headHeight * 0.2 * L)),
  );
  pen.eye(ellipsePath(eye, 0.012 * L, 0.014 * L), 0.94);
  pen.fill(ellipsePath(nose, 0.018 * L, 0.013 * L), 0.32);
  pen.detail(
    smoothOpen([
      add(nose, mul(down, 0.018 * L)),
      add(nose, add(mul(down, 0.03 * L), mul(forward, -0.015 * L))),
    ]),
    0.38,
    0.8,
  );
  for (const whisker of [-1, 1] as const) {
    pen.detail(
      linePath(
        add(nose, mul(forward, -0.01 * L)),
        add(nose, add(mul(forward, -0.04 * L), mul(up, whisker * 0.035 * L))),
      ),
      0.28,
      0.65,
    );
  }

  // A few fur and anatomy lines keep the silhouette from reading as a blob.
  pen.detail(
    smoothOpen([
      worldAt(frame, 0.28, up, profile.bodyHeight * 0.72),
      worldAt(frame, 0.36, up, profile.bodyHeight * 0.9),
      worldAt(frame, 0.44, up, profile.bodyHeight * 0.94),
    ]),
    0.34,
    0.8,
  );
  pen.detail(
    smoothOpen([
      worldAt(frame, 0.58, down, profile.bodyHeight * 0.55),
      worldAt(frame, 0.64, down, profile.bodyHeight * 0.7),
      worldAt(frame, 0.7, down, profile.bodyHeight * 0.62),
    ]),
    0.3,
    0.75,
  );
  if (kind === "deer") {
    for (const spot of [0.32, 0.42, 0.52] as const) {
      pen.detail(
        circlePath(worldAt(frame, spot, up, profile.bodyHeight * 0.48), 0.008 * L),
        0.4,
        0.6,
      );
    }
  }
  if (kind === "horse") {
    pen.detail(
      ribbonPath(
        [
          add(head, mul(up, profile.headHeight * 0.6 * L)),
          worldAt(frame, 0.14, up, profile.bodyHeight * 0.5),
          worldAt(frame, 0.2, up, profile.bodyHeight * 0.6),
        ],
        0.03 * L,
        0.05 * L,
      ),
      0.34,
      0.8,
    );
  }
}

function drawBird(
  pen: Pen,
  frame: FigureFrame,
  kind: "owl" | "bird",
  pose: FigurePose,
  branches: Branch[],
): void {
  const L = frame.length;
  const owl = kind === "owl";
  const down = downDirection(frame);
  const up = neg(down);
  const forward = neg(frame.u);
  const side = perp(forward);
  const head = pointAt(frame, 0.03, 0);

  // Body: round for an owl, streamlined for a bird.
  const body = smoothClosed([
    pointAt(frame, 0.11, -0.05),
    pointAt(frame, 0.18, owl ? -0.21 : -0.13),
    pointAt(frame, 0.36, owl ? -0.24 : -0.15),
    pointAt(frame, 0.56, owl ? -0.22 : -0.12),
    pointAt(frame, 0.72, owl ? -0.13 : -0.06),
    pointAt(frame, 0.78, 0),
    pointAt(frame, 0.72, owl ? 0.13 : 0.06),
    pointAt(frame, 0.56, owl ? 0.22 : 0.12),
    pointAt(frame, 0.36, owl ? 0.24 : 0.15),
    pointAt(frame, 0.18, owl ? 0.21 : 0.13),
    pointAt(frame, 0.11, 0.05),
  ]);
  pen.silhouette(body, 0.16, 0.64);

  // Head and face.
  const headR = (owl ? 0.13 : 0.088) * L;
  pen.silhouette(
    ellipsePath(head, headR, headR * (owl ? 1.02 : 1.08), 0),
    0.15,
    0.66,
  );

  if (owl) {
    const disc = ellipsePath(
      add(head, mul(forward, 0.025 * L)),
      headR * 0.86,
      headR * 0.94,
      0,
    );
    pen.detail(disc, 0.4, 0.9);
    pen.detail(
      ellipsePath(
        add(head, mul(forward, 0.03 * L)),
        headR * 0.62,
        headR * 0.7,
        0,
      ),
      0.32,
      0.8,
    );
  }

  // Beak.
  const beakBase = add(head, mul(forward, headR * 0.7));
  const beakTip = add(head, mul(forward, headR * (owl ? 0.92 : 1.35)));
  pen.silhouette(
    spikePath(beakBase, beakTip, headR * (owl ? 0.32 : 0.4)),
    0.2,
    0.58,
  );
  if (owl) {
    pen.detail(
      smoothOpen([
        beakTip,
        add(beakTip, add(mul(down, headR * 0.16), mul(forward, -headR * 0.08))),
        add(beakTip, add(mul(down, headR * 0.2), mul(forward, -headR * 0.18))),
      ]),
      0.45,
      0.8,
    );
  }

  // Two frontal eyes, set side by side in screen space.
  const eyeSpread = vec(1, 0);
  const eyeCenter = add(head, add(mul(forward, headR * 0.34), mul(up, headR * 0.06)));
  for (const eyeSign of [-1, 1] as const) {
    const eye = add(eyeCenter, mul(eyeSpread, eyeSign * headR * (owl ? 0.4 : 0.32)));
    pen.outline(circlePath(eye, headR * (owl ? 0.26 : 0.17)), 0.55, 0.9);
    pen.eye(circlePath(eye, headR * (owl ? 0.14 : 0.09)), 0.96);
  }

  // Owl ear tufts.
  if (owl) {
    for (const tuftSign of [-1, 1] as const) {
      const base = add(head, add(mul(up, headR * 0.72), mul(eyeSpread, tuftSign * headR * 0.36)));
      const tip = add(base, add(mul(up, headR * 0.5), mul(eyeSpread, tuftSign * headR * 0.22)));
      pen.silhouette(spikePath(base, tip, headR * 0.24), 0.13, 0.52);
    }
  }

  // Wings. A branch star on either side becomes the wing tip.
  const folded = pose === "perched" || pose === "curled" || pose === "standing";
  for (const wingSign of [-1, 1] as const) {
    const branch = branchAt(branches, wingSign, 0.08, 0.7);
    const rootTop = pointAt(frame, 0.24, wingSign * 0.09);
    const rootBottom = pointAt(frame, 0.46, wingSign * 0.11);
    if (folded) {
      const wing = smoothClosed([
        rootTop,
        pointAt(frame, 0.42, wingSign * 0.15),
        pointAt(frame, 0.68, wingSign * 0.1),
        pointAt(frame, 0.76, wingSign * 0.02),
        pointAt(frame, 0.56, wingSign * 0.04),
        rootBottom,
      ]);
      pen.silhouette(wing, 0.1, 0.48);
      for (const feather of [0.35, 0.5, 0.65] as const) {
        pen.detail(
          smoothOpen([
            pointAt(frame, 0.26, wingSign * 0.1),
            pointAt(frame, feather, wingSign * 0.13),
            pointAt(frame, feather + 0.08, wingSign * 0.06),
          ]),
          0.32,
          0.75,
        );
      }
    } else {
      const tip = branch
        ? branch.point
        : add(
            pointAt(frame, 0.28, wingSign * 0.12),
            add(mul(frame.v, wingSign * 0.34 * L), mul(forward, -0.04 * L)),
          );
      const wing = smoothClosed([
        rootTop,
        add(lerp(rootTop, tip, 0.5), mul(forward, -0.03 * L)),
        tip,
        add(lerp(rootBottom, tip, 0.62), mul(forward, 0.04 * L)),
        rootBottom,
        pointAt(frame, 0.38, wingSign * 0.1),
      ]);
      pen.silhouette(wing, 0.12, 0.55);
      for (const feather of [0.3, 0.48, 0.66] as const) {
        pen.detail(
          smoothOpen([
            pointAt(frame, 0.27, wingSign * 0.1),
            lerp(rootTop, tip, feather),
            add(lerp(rootBottom, tip, feather + 0.08), mul(forward, 0.02 * L)),
          ]),
          0.34,
          0.75,
        );
      }
    }
  }

  // Tail feathers.
  const tailRoot = pointAt(frame, 0.78, 0);
  const tailEnd = owl ? 0.96 : 1.02;
  for (const tailSign of [-1, 0, 1] as const) {
    const tip = add(
      pointAt(frame, tailEnd, tailSign * (owl ? 0.06 : 0.075)),
      mul(forward, tailSign * 0.015 * L),
    );
    pen.silhouette(
      spikePath(tailRoot, tip, 0.035 * L),
      0.12,
      0.5,
    );
  }

  // Legs and perch.
  if (pose === "perched" || pose === "curled" || pose === "standing") {
    for (const legSign of [-1, 1] as const) {
      const hip = pointAt(frame, 0.58, legSign * 0.045);
      const foot = add(
        pointAt(frame, 0.76, legSign * 0.055),
        mul(down, 0.12 * L),
      );
      pen.detail(limbPath(hip, lerp(hip, foot, 0.55), foot, 0.02 * L, 0.016 * L, 0.012 * L), 0.5, 0.85);
      for (const talon of [-1, 0, 1] as const) {
        pen.detail(
          linePath(
            foot,
            add(foot, add(mul(side, talon * 0.035 * L), mul(down, 0.03 * L))),
          ),
          0.46,
          0.7,
        );
      }
    }
    if (frame.spine.ring.length === 0) {
      const perch = add(pointAt(frame, 0.82, 0), mul(down, 0.12 * L));
      pen.detail(
        smoothOpen([
          add(perch, mul(side, -0.16 * L)),
          add(perch, mul(side, 0.16 * L)),
        ]),
        0.38,
        1,
      );
    }
  } else {
    for (const legSign of [-1, 1] as const) {
      const hip = pointAt(frame, 0.58, legSign * 0.045);
      const foot = add(
        pointAt(frame, 0.68, legSign * 0.05),
        mul(forward, -0.03 * L),
      );
      pen.detail(limbPath(hip, lerp(hip, foot, 0.5), foot, 0.018 * L, 0.014 * L, 0.01 * L), 0.42, 0.75);
    }
  }

  // Chest and feather details.
  for (const row of [0.3, 0.42, 0.54] as const) {
    pen.detail(
      smoothOpen([
        pointAt(frame, row, -0.04),
        pointAt(frame, row + 0.05, 0),
        pointAt(frame, row, 0.04),
      ]),
      0.28,
      0.65,
    );
  }
  if (owl) {
    for (const spot of [0.32, 0.42, 0.52] as const) {
      pen.detail(circlePath(pointAt(frame, spot, 0.07), 0.008 * L), 0.4, 0.6);
    }
  }
}

function taperedRibbonPath(points: Vec[], widths: number[]): string {
  if (points.length < 2) return "";
  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const direction = unit(sub(next, previous));
    const normal = perp(direction);
    const width = widths[Math.min(index, widths.length - 1)] ?? 0;
    left.push(add(points[index], mul(normal, width / 2)));
    right.push(add(points[index], mul(normal, -width / 2)));
  }
  return smoothClosed([...left, ...right.reverse()]);
}

function drawMarine(
  pen: Pen,
  frame: FigureFrame,
  kind: "whale" | "fish",
  pose: FigurePose,
): void {
  const L = frame.length;
  const whale = kind === "whale";
  const down = downDirection(frame);
  const up = neg(down);
  const forward = neg(frame.u);
  const side = perp(forward);

  const profile = whale
    ? [0.02, 0.1, 0.24, 0.42, 0.6, 0.74, 0.84]
    : [0.04, 0.12, 0.26, 0.44, 0.6, 0.72, 0.82];
  const heights = whale
    ? [0.04, 0.1, 0.14, 0.145, 0.12, 0.075, 0.025]
    : [0.03, 0.08, 0.11, 0.105, 0.08, 0.05, 0.018];
  const top = profile.map((t, index) => worldAt(frame, t, up, heights[index]));
  const bottomProfile = [...profile].reverse();
  const bottomHeights = [...heights].reverse();
  const bottom = bottomProfile.map((t, index) =>
    worldAt(frame, t, down, bottomHeights[index] * 0.86),
  );
  const body = smoothClosed([...top, ...bottom]);
  pen.silhouette(body, 0.15, 0.66);

  // Head details.
  const head = pointAt(frame, 0.06, 0);
  const eye = add(
    worldAt(frame, 0.12, up, whale ? 0.055 : 0.04),
    mul(forward, 0.01 * L),
  );
  pen.outline(circlePath(eye, 0.017 * L), 0.5, 0.9);
  pen.eye(circlePath(eye, 0.008 * L), 0.96);
  pen.detail(
    smoothOpen([
      add(head, add(mul(forward, 0.01 * L), mul(down, 0.02 * L))),
      add(head, add(mul(forward, 0.06 * L), mul(down, 0.035 * L))),
      add(head, add(mul(forward, 0.1 * L), mul(down, 0.02 * L))),
    ]),
    0.42,
    0.9,
  );

  // Tail: a two-lobed fluke for a whale, a fan for a fish.
  const tailBase = pointAt(frame, 0.84, 0);
  if (whale) {
    const fluke = smoothClosed([
      tailBase,
      add(tailBase, add(mul(forward, -0.06 * L), mul(side, 0.12 * L))),
      add(tailBase, add(mul(forward, -0.14 * L), mul(side, 0.16 * L))),
      add(tailBase, add(mul(forward, -0.12 * L), mul(side, 0.04 * L))),
      add(tailBase, mul(forward, -0.16 * L)),
      add(tailBase, add(mul(forward, -0.12 * L), mul(side, -0.04 * L))),
      add(tailBase, add(mul(forward, -0.14 * L), mul(side, -0.16 * L))),
      add(tailBase, add(mul(forward, -0.06 * L), mul(side, -0.12 * L))),
    ]);
    pen.silhouette(fluke, 0.14, 0.55);
  } else {
    for (const lobe of [-1, 1] as const) {
      pen.silhouette(
        spikePath(
          tailBase,
          add(
            tailBase,
            add(mul(forward, -0.15 * L), mul(side, lobe * 0.12 * L)),
          ),
          0.06 * L,
        ),
        0.13,
        0.52,
      );
    }
  }

  // Pectoral fins.
  for (const finSign of [-1, 1] as const) {
    const root = worldAt(frame, whale ? 0.3 : 0.32, down, whale ? 0.1 : 0.075);
    const tip = add(
      root,
      add(
        mul(forward, -0.08 * L),
        mul(down, (whale ? 0.13 : 0.09) * L),
      ),
    );
    pen.silhouette(
      spikePath(root, tip, (whale ? 0.075 : 0.05) * L),
      0.12,
      0.5,
    );
  }

  // Dorsal fin.
  if (whale) {
    pen.silhouette(
      spikePath(
        worldAt(frame, 0.46, up, 0.12),
        add(worldAt(frame, 0.5, up, 0.2), mul(forward, 0.01 * L)),
        0.06 * L,
      ),
      0.12,
      0.5,
    );
  } else {
    pen.silhouette(
      spikePath(
        worldAt(frame, 0.42, up, 0.095),
        add(worldAt(frame, 0.47, up, 0.17), mul(forward, 0.02 * L)),
        0.05 * L,
      ),
      0.12,
      0.5,
    );
    for (const scaleRow of [0.3, 0.42, 0.54] as const) {
      for (const scaleSign of [-1, 0, 1] as const) {
        pen.detail(
          smoothOpen([
            worldAt(frame, scaleRow, down, 0.035 + Math.abs(scaleSign) * 0.02),
            worldAt(frame, scaleRow + 0.05, down, 0.04 + Math.abs(scaleSign) * 0.02),
          ]),
          0.28,
          0.6,
        );
      }
    }
  }

  // Whale spout and belly pleats.
  if (whale) {
    const blowhole = worldAt(frame, 0.1, up, 0.09);
    for (const spout of [-1, 0, 1] as const) {
      pen.detail(
        smoothOpen([
          blowhole,
          add(
            blowhole,
            add(mul(up, 0.06 * L), mul(frame.u, spout * 0.02 * L)),
          ),
          add(
            blowhole,
            add(mul(up, 0.12 * L), mul(frame.u, spout * 0.055 * L)),
          ),
          add(
            blowhole,
            add(mul(up, 0.16 * L), mul(frame.u, spout * 0.09 * L)),
          ),
        ]),
        0.34,
        0.8,
      );
    }
    for (const pleat of [0.02, 0.05, 0.08] as const) {
      pen.detail(
        smoothOpen([
          worldAt(frame, 0.12, down, pleat),
          worldAt(frame, 0.28, down, pleat + 0.01),
          worldAt(frame, 0.44, down, pleat + 0.005),
        ]),
        0.3,
        0.7,
      );
    }
  }

  // A leaping fish lifts its tail; a curled one tucks its fins.
  if (pose === "leaping") {
    pen.detail(
      smoothOpen([
        worldAt(frame, 0.6, up, 0.1),
        worldAt(frame, 0.72, up, 0.16),
        worldAt(frame, 0.84, up, 0.12),
      ]),
      0.3,
      0.75,
    );
  }
}

function drawDragon(
  pen: Pen,
  frame: FigureFrame,
  kind: "dragon" | "serpent",
  pose: FigurePose,
  branches: Branch[],
): void {
  const L = frame.length;
  const down = downDirection(frame);
  const up = neg(down);
  const forward = neg(frame.u);
  const side = perp(forward);
  const dragon = kind === "dragon";

  // A serpentine body that still follows the drawn spine.
  const bodyT = [0.04, 0.14, 0.28, 0.44, 0.6, 0.74, 0.86, 0.94];
  const bodyWidth = dragon
    ? [0.085, 0.12, 0.11, 0.095, 0.078, 0.052, 0.03, 0.008]
    : [0.06, 0.085, 0.08, 0.068, 0.055, 0.038, 0.02, 0.005];
  const centerline = bodyT.map((t) =>
    pointAt(frame, t, 0.022 * Math.sin(t * Math.PI * 2.6)),
  );
  const body = taperedRibbonPath(
    centerline,
    bodyWidth.map((width) => width * L),
  );
  pen.silhouette(body, 0.15, 0.62);
  const bodyWidthAt = (t: number): number => {
    for (let index = 1; index < bodyT.length; index += 1) {
      if (t <= bodyT[index]) {
        const local =
          (t - bodyT[index - 1]) / (bodyT[index] - bodyT[index - 1]);
        return (
          bodyWidth[index - 1] +
          (bodyWidth[index] - bodyWidth[index - 1]) * local
        );
      }
    }
    return bodyWidth[bodyWidth.length - 1];
  };

  // Head.
  const head = pointAt(frame, 0.02, 0);
  const headTop = add(head, mul(up, 0.07 * L));
  const snout = add(head, mul(forward, 0.16 * L));
  const headShape = smoothClosed([
    add(head, mul(forward, -0.06 * L)),
    headTop,
    add(head, add(mul(forward, 0.07 * L), mul(up, 0.044 * L))),
    snout,
    add(head, add(mul(forward, 0.075 * L), mul(down, 0.037 * L))),
    add(head, mul(down, 0.058 * L)),
    add(head, add(mul(forward, -0.05 * L), mul(down, 0.044 * L))),
  ]);
  pen.silhouette(headShape, 0.17, 0.66);

  // Horns and whiskers.
  for (const hornSign of [-1, 1] as const) {
    const base = add(
      add(head, mul(up, 0.052 * L)),
      mul(side, hornSign * 0.023 * L),
    );
    const tip = add(
      add(base, add(mul(forward, -0.09 * L), mul(up, 0.09 * L))),
      mul(side, hornSign * 0.05 * L),
    );
    pen.silhouette(capsulePath(base, tip, 0.018 * L, 0.004 * L), 0.16, 0.56);
  }
  for (const whiskerSign of [-1, 1] as const) {
    pen.detail(
      smoothOpen([
        add(snout, mul(side, whiskerSign * 0.006 * L)),
        add(
          snout,
          add(mul(forward, 0.025 * L), mul(side, whiskerSign * 0.04 * L)),
        ),
        add(
          snout,
          add(mul(forward, -0.035 * L), mul(side, whiskerSign * 0.065 * L)),
        ),
      ]),
      0.32,
      0.7,
    );
  }
  const eye = add(
    head,
    add(mul(forward, 0.058 * L), mul(up, 0.024 * L)),
  );
  pen.outline(circlePath(eye, 0.018 * L), 0.52, 0.9);
  pen.eye(circlePath(eye, 0.009 * L), 0.96);
  pen.detail(
    smoothOpen([
      add(snout, mul(forward, -0.015 * L)),
      add(snout, add(mul(forward, -0.045 * L), mul(down, 0.012 * L))),
      add(snout, add(mul(forward, -0.075 * L), mul(down, 0.006 * L))),
    ]),
    0.34,
    0.7,
  );
  pen.detail(
    circlePath(add(snout, add(mul(forward, -0.012 * L), mul(up, 0.012 * L))), 0.006 * L),
    0.4,
    0.6,
  );
  if (kind === "serpent") {
    pen.detail(
      smoothOpen([
        snout,
        add(snout, mul(forward, 0.05 * L)),
        add(snout, add(mul(forward, 0.09 * L), mul(side, 0.025 * L))),
      ]),
      0.45,
      0.8,
    );
    pen.detail(
      smoothOpen([
        snout,
        add(snout, mul(forward, 0.05 * L)),
        add(snout, add(mul(forward, 0.09 * L), mul(side, -0.025 * L))),
      ]),
      0.45,
      0.8,
    );
  }

  // Dragon wings.
  if (dragon) {
    const spread = pose === "flying" || pose === "leaping" || branches.length > 2;
    for (const wingSign of [-1, 1] as const) {
      const branch = branchAt(branches, wingSign, 0.08, 0.6);
      const root = pointAt(frame, 0.24, 0);
      if (spread) {
        const tip = branch
          ? branch.point
          : add(
              pointAt(frame, 0.2, wingSign * 0.1),
              add(mul(frame.v, wingSign * 0.32 * L), mul(forward, -0.03 * L)),
            );
        const wing = smoothClosed([
          root,
          add(lerp(root, tip, 0.42), mul(forward, -0.04 * L)),
          tip,
          add(lerp(root, tip, 0.68), mul(forward, 0.05 * L)),
          add(lerp(root, tip, 0.7), mul(down, 0.06 * L)),
          pointAt(frame, 0.42, wingSign * 0.05),
        ]);
        pen.silhouette(wing, 0.11, 0.52);
        pen.detail(linePath(root, tip), 0.38, 0.75);
        pen.detail(
          linePath(root, add(lerp(root, tip, 0.68), mul(forward, 0.05 * L))),
          0.32,
          0.7,
        );
      } else {
        const wing = smoothClosed([
          root,
          pointAt(frame, 0.34, wingSign * 0.1),
          pointAt(frame, 0.5, wingSign * 0.07),
          pointAt(frame, 0.56, wingSign * 0.01),
          pointAt(frame, 0.42, wingSign * 0.03),
          pointAt(frame, 0.28, wingSign * 0.04),
        ]);
        pen.silhouette(wing, 0.08, 0.42);
      }
    }
  }

  // Four small clawed legs.
  if (dragon) {
    for (const leg of [
      { t: 0.3, phase: -1 },
      { t: 0.32, phase: 1 },
      { t: 0.6, phase: -1 },
      { t: 0.62, phase: 1 },
    ]) {
      const hip = worldAt(frame, leg.t, down, 0.045);
      const knee = worldAt(frame, leg.t + 0.08, down, 0.13);
      const foot = worldAt(
        frame,
        leg.t + 0.13 + leg.phase * 0.02,
        down,
        0.2,
      );
      limbSilhouette(
        pen,
        hip,
        knee,
        foot,
        0.03 * L,
        0.033 * L,
        0.022 * L,
        0.12,
        0.5,
      );
      for (const claw of [-1, 0, 1] as const) {
        pen.detail(
          linePath(
            foot,
            add(foot, add(mul(forward, 0.035 * L), mul(side, claw * 0.028 * L))),
          ),
          0.44,
          0.7,
        );
      }
    }
  }

  // Tail fin and back spikes.
  const tail = pointAt(frame, 0.94, 0.022 * Math.sin(0.94 * Math.PI * 2.6));
  pen.silhouette(
    spikePath(
      tail,
      add(tail, add(mul(forward, -0.13 * L), mul(up, 0.07 * L))),
      0.06 * L,
    ),
    0.12,
    0.5,
  );
  for (const spikeT of [0.2, 0.32, 0.44, 0.56, 0.68] as const) {
    const base = worldAt(frame, spikeT, up, bodyWidthAt(spikeT) * 0.32);
    pen.detail(
      spikePath(
        base,
        add(base, add(mul(up, 0.045 * L), mul(forward, -0.02 * L))),
        0.024 * L,
      ),
      0.4,
      0.7,
    );
  }

  // Scales.
  for (const scaleT of [0.2, 0.34, 0.48, 0.62, 0.76] as const) {
    pen.detail(
      smoothOpen([
        worldAt(frame, scaleT, down, bodyWidthAt(scaleT) * 0.3),
        worldAt(frame, scaleT + 0.04, down, bodyWidthAt(scaleT + 0.04) * 0.36),
        worldAt(frame, scaleT + 0.08, down, bodyWidthAt(scaleT + 0.08) * 0.26),
      ]),
      0.26,
      0.6,
    );
  }
}

/**
 * A pure cycle in the drawing becomes a halo, ripple, or perch behind the
 * figure. The ring itself is never redrawn as a constellation line; it is a
 * quiet engraving that keeps the drawn cycle visible without competing with it.
 */
function drawRing(
  pen: Pen,
  frame: FigureFrame,
  kind: FigureKind,
  random: () => number,
): void {
  const ring = frame.spine.ring;
  const center = frame.spine.ringCenter;
  if (ring.length < 3 || !center) return;

  const radii = ring.map((point) => distance(center, point));
  const radius =
    radii.reduce((sum, value) => sum + value, 0) / radii.length;
  if (radius < EPSILON) return;

  const isBird = kind === "owl" || kind === "bird";
  const isMarine = kind === "whale" || kind === "fish";
  const isSerpent = kind === "dragon" || kind === "serpent";
  const ringOpacity = isBird ? 0.2 : isMarine ? 0.16 : 0.18;

  pen.glow(smoothClosed(ring), isBird ? 0.06 : 0.045);
  pen.detail(smoothClosed(ring), ringOpacity, 1.1, isBird ? "3 5" : "2 6");

  // An inner echo keeps the ring from reading as a stray loop.
  const inner = ring.map((point) =>
    lerp(center, point, isBird ? 0.82 : 0.88),
  );
  pen.detail(smoothClosed(inner), ringOpacity * 0.5, 0.8, "1 7");

  if (isSerpent) {
    // A coiled serpent's body uses the ring as its outer coil.
    pen.detail(
      smoothOpen(
        ring.map((point, index) =>
          lerp(point, ring[(index + 1) % ring.length], 0.5),
        ),
      ),
      ringOpacity * 0.8,
      1.2,
    );
    return;
  }

  // Radial ticks make the ring feel engraved rather than geometric.
  const tickCount = Math.min(24, Math.max(8, ring.length * 4));
  for (let index = 0; index < tickCount; index += 1) {
    const angle = (index / tickCount) * Math.PI * 2;
    const direction = vec(Math.cos(angle), Math.sin(angle));
    const start = add(center, mul(direction, radius * 0.72));
    const end = add(center, mul(direction, radius * (0.86 + random() * 0.06)));
    pen.detail(linePath(start, end), ringOpacity * 0.38, 0.7);
  }

  if (isMarine) {
    // Two small current lines suggest water moving around the figure.
    for (const side of [-1, 1] as const) {
      const base = add(center, mul(vec(1, 0), side * radius * 0.3));
      pen.detail(
        smoothOpen([
          add(base, mul(vec(0, 1), radius * 0.62)),
          add(base, mul(vec(0, 1), radius * 0.7)),
          add(base, mul(vec(0, 1), radius * 0.78)),
        ]),
        0.18,
        0.7,
      );
    }
  }
}

/**
 * Branch stars that sit far from the spine become tufts of fur, feathers, or
 * leaves. Each tuft grows outward from the branch star; it never joins two
 * stars and never replaces the user's own line.
 */
function drawBranchSpikes(
  pen: Pen,
  frame: FigureFrame,
  branches: Branch[],
  kind: FigureKind,
  random: () => number,
): void {
  const L = frame.length;
  const threshold = L * 0.17;
  const tuftKinds = new Set<FigureKind>([
    "fox",
    "wolf",
    "cat",
    "bear",
    "rabbit",
    "horse",
  ]);
  const tufted = tuftKinds.has(kind);

  for (const branch of branches) {
    if (Math.abs(branch.offset) < threshold) continue;
    const point = branchPoint(branch);
    if (!point) continue;
    const normal = spineNormalAt(frame.spine, branch.t);
    const outward = branch.offset >= 0 ? normal : neg(normal);
    const base = point;
    const count = tufted ? 3 : 2;

    for (let index = 0; index < count; index += 1) {
      const spread = (index - (count - 1) / 2) * 0.16;
      const direction = add(outward, mul(perp(outward), spread));
      const lengthScale = 0.09 + random() * 0.06;
      const tip = add(
        base,
        mul(unit(direction), lengthScale * L * (index === 1 ? 1.18 : 1)),
      );
      pen.detail(
        spikePath(base, tip, 0.028 * L),
        tufted ? 0.32 : 0.24,
        0.7,
      );
    }
  }
}

const ROLE_ORDER: Record<FigureRole, number> = {
  glow: 0,
  fill: 1,
  outline: 2,
  detail: 3,
  eye: 4,
};

export interface BuildFigureLayerInput {
  points: Point[];
  edges: FigureEdge[];
  kind: FigureKind;
  pose: FigurePose;
  seed?: string;
  bounds?: FigureBounds;
}

/**
 * Build the engraved person/animal layer for a star graph. The figure follows
 * the longest drawn path as its spine; branch stars become limbs and tufts.
 * No mark joins one star to another, so the user's line set stays exact.
 */
export function buildFigureLayer(input: BuildFigureLayerInput): FigureLayer {
  const { points, edges, kind, pose, seed = "", bounds } = input;
  const random = mulberry32(
    hashString(`${seed}|${kind}|${pose}|${points.length}|${edges.length}`),
  );
  const vectors = points.map((point) => vec(point.x, point.y));
  const normalized = normalizeEdgePairs(edges, points.length);
  const spine = buildSpine(vectors, normalized);
  const frame = buildFrame(spine, bounds);
  const pen = new Pen();

  drawRing(pen, frame, kind, random);

  switch (kind) {
    case "human":
      drawHuman(pen, frame, pose, spine.branches);
      break;
    case "deer":
    case "fox":
    case "wolf":
    case "cat":
    case "bear":
    case "rabbit":
    case "horse":
      drawQuadruped(pen, frame, kind, pose, spine.branches);
      break;
    case "owl":
    case "bird":
      drawBird(pen, frame, kind, pose, spine.branches);
      break;
    case "whale":
    case "fish":
      drawMarine(pen, frame, kind, pose);
      break;
    case "dragon":
    case "serpent":
      drawDragon(pen, frame, kind, pose, spine.branches);
      break;
  }

  drawBranchSpikes(pen, frame, spine.branches, kind, random);

  const marks = [...pen.marks].sort(
    (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role],
  );

  return {
    kind,
    pose,
    marks,
    anchors: {
      head: frame.head,
      chest: pointAt(frame, 0.28, 0),
      hip: pointAt(frame, 0.58, 0),
      tail: frame.tail,
    },
  };
}
