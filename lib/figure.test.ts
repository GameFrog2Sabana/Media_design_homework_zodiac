import { describe, expect, it } from "vitest";
import {
  buildFigureLayer,
  FIGURE_KINDS,
  FIGURE_POSES,
  figureKindLabel,
  figurePoseLabel,
  hasCharacterWord,
  isFigureKind,
  isFigurePose,
  suggestFigureKind,
  suggestFigurePose,
} from "@/lib/figure";
import { analyzeShape } from "@/lib/shape";
import type { FigureEdge, FigureKind, Point } from "@/lib/types";

const chain: Point[] = [
  { x: 80, y: 160 },
  { x: 130, y: 130 },
  { x: 180, y: 150 },
  { x: 230, y: 110 },
  { x: 280, y: 140 },
];

const chainEdges: FigureEdge[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
];

const cycle: Point[] = [
  { x: 120, y: 100 },
  { x: 240, y: 100 },
  { x: 260, y: 220 },
  { x: 120, y: 240 },
];

const cycleEdges: FigureEdge[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
];

const branch: Point[] = [
  { x: 90, y: 180 },
  { x: 150, y: 160 },
  { x: 210, y: 120 },
  { x: 210, y: 220 },
  { x: 260, y: 90 },
];

const branchEdges: FigureEdge[] = [
  [0, 1],
  [1, 2],
  [1, 3],
  [2, 4],
];

function makeFigure(
  points: Point[],
  edges: FigureEdge[],
  kind: FigureKind,
  pose: "standing" | "walking" | "flying" | "swimming" | "curled" = "walking",
) {
  return buildFigureLayer({
    points,
    edges,
    kind,
    pose,
    seed: "figure-test",
    bounds: { x: 20, y: 20, size: 320 },
  });
}

describe("figure vocabulary", () => {
  it("accepts only known figure kinds and poses", () => {
    expect(isFigureKind("fox")).toBe(true);
    expect(isFigureKind("unicorn")).toBe(false);
    expect(isFigurePose("swimming")).toBe(true);
    expect(isFigurePose("dancing")).toBe(false);
  });

  it("labels every kind and pose", () => {
    for (const kind of FIGURE_KINDS) {
      expect(figureKindLabel(kind.id)).toBe(kind.label);
    }
    for (const pose of FIGURE_POSES) {
      expect(figurePoseLabel(pose.id)).toBe(pose.label);
    }
  });

  it("recognizes character words in names", () => {
    expect(hasCharacterWord("灯守りの狐座")).toBe(true);
    expect(hasCharacterWord("枝先の鹿")).toBe(true);
    expect(hasCharacterWord("三又の枝座")).toBe(false);
    expect(hasCharacterWord("灯台座")).toBe(false);
  });
});

describe("suggestFigureKind and suggestFigurePose", () => {
  it("suggests a character for every drawing gesture", () => {
    const branchAnalysis = analyzeShape(branch, branchEdges, 1);
    const kind = suggestFigureKind(branchAnalysis, () => 0.2);
    expect(["deer", "dragon", "owl", "fox", "wolf", "human"]).toContain(kind);

    const cycleAnalysis = analyzeShape(cycle, cycleEdges, 1);
    const cycleKind = suggestFigureKind(cycleAnalysis, () => 0.2);
    expect(["owl", "human", "fish", "serpent"]).toContain(cycleKind);
  });

  it("keeps the pose compatible with the chosen kind", () => {
    const analysis = analyzeShape(chain, chainEdges, 1);
    const birdPose = suggestFigurePose(analysis, "owl", () => 0.4);
    expect(["perched", "flying", "curled"]).toContain(birdPose);
    const whalePose = suggestFigurePose(analysis, "whale", () => 0.4);
    expect(["swimming", "leaping", "curled"]).toContain(whalePose);
    const humanPose = suggestFigurePose(analysis, "human", () => 0.4);
    expect(["standing", "walking", "running", "leaping", "reaching", "curled"]).toContain(
      humanPose,
    );
  });
});

describe("buildFigureLayer", () => {
  it("draws marks for a person and every animal family", () => {
    const cases: FigureKind[] = [
      "human",
      "deer",
      "fox",
      "owl",
      "bird",
      "whale",
      "fish",
      "dragon",
      "serpent",
    ];
    for (const kind of cases) {
      const layer = makeFigure(branch, branchEdges, kind);
      expect(layer.kind).toBe(kind);
      expect(layer.marks.length).toBeGreaterThan(8);
      expect(layer.marks.some((mark) => mark.role === "outline")).toBe(true);
      expect(layer.marks.some((mark) => mark.role === "eye")).toBe(true);
      expect(layer.marks.every((mark) => mark.d.length > 0)).toBe(true);
    }
  });

  it("is deterministic for the same graph, kind, pose and seed", () => {
    const a = makeFigure(chain, chainEdges, "fox");
    const b = makeFigure(chain, chainEdges, "fox");
    expect(a.marks).toEqual(b.marks);
    expect(a.anchors).toEqual(b.anchors);
  });

  it("changes the engraving when the seed changes", () => {
    const a = makeFigure(cycle, cycleEdges, "owl", "curled");
    const b = buildFigureLayer({
      points: cycle,
      edges: cycleEdges,
      kind: "owl",
      pose: "curled",
      seed: "another-seed",
      bounds: { x: 20, y: 20, size: 320 },
    });
    expect(a.marks).not.toEqual(b.marks);
  });

  it("follows the drawn chain from head to tail", () => {
    const layer = makeFigure(chain, chainEdges, "fox");
    expect(layer.anchors.head.x).toBeCloseTo(chain[0].x, 5);
    expect(layer.anchors.head.y).toBeCloseTo(chain[0].y, 5);
    expect(layer.anchors.tail.x).toBeCloseTo(chain[4].x, 5);
    expect(layer.anchors.tail.y).toBeCloseTo(chain[4].y, 5);
  });

  it("keeps the user's edge list exactly as drawn", () => {
    const edges: FigureEdge[] = [
      [0, 1],
      [1, 2],
      [1, 3],
      [2, 4],
    ];
    const copy = edges.map(([a, b]) => [a, b] as FigureEdge);
    buildFigureLayer({
      points: branch,
      edges,
      kind: "deer",
      pose: "standing",
      seed: "exact",
    });
    expect(edges).toEqual(copy);
  });

  it("turns a pure cycle into a ring-backed figure", () => {
    const layer = makeFigure(cycle, cycleEdges, "owl", "curled");
    expect(layer.marks.length).toBeGreaterThan(10);
    expect(layer.marks.some((mark) => mark.d.endsWith("Z"))).toBe(true);
    expect(layer.anchors.head.y).toBeLessThan(layer.anchors.tail.y);
  });

  it("draws a figure even when the user has not drawn a line", () => {
    const layer = makeFigure(chain, [], "human", "standing");
    expect(layer.marks.length).toBeGreaterThan(8);
    expect(layer.anchors.head).toBeDefined();
    expect(layer.anchors.tail).toBeDefined();
  });
});
