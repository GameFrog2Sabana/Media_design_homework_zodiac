import {
  analyzeSketch,
  normalizeEdgePairs,
  type SketchTopology,
} from "./edges";
import { suggestFigurePose } from "./figure";
import { hashString, mulberry32 } from "./geometry";
import {
  analyzeShape,
  suggestLineStyle,
  type ShapeAnalysis,
} from "./shape";
import { PALETTE_IDS } from "./palettes";
import type {
  ConstellationResult,
  FigureEdge,
  FigureKind,
  LineStyle,
  Point,
} from "./types";

export interface FallbackInput {
  stars: Point[];
  sketchEdges?: FigureEdge[];
  aspect?: number;
  theme?: string;
  attempt?: number;
}

const PREFIXES = [
  { text: "眠り", kana: "ねむり" },
  { text: "灯守り", kana: "ひもり" },
  { text: "遠雷", kana: "えんらい" },
  { text: "潮騒", kana: "しおさい" },
  { text: "星巡り", kana: "ほしめぐり" },
  { text: "黄昏", kana: "たそがれ" },
  { text: "白夜", kana: "びゃくや" },
  { text: "静寂", kana: "せいじゃく" },
  { text: "硝子", kana: "がらす" },
  { text: "夢渡り", kana: "ゆめわたり" },
  { text: "春待ち", kana: "はるまち" },
  { text: "月影", kana: "つきかげ" },
];

const SUFFIXES = [
  { text: "帰り", kana: "がえり" },
  { text: "記憶", kana: "きおく" },
  { text: "ゆりかご", kana: "ゆりかご" },
  { text: "航路", kana: "こうろ" },
  { text: "ひかり", kana: "ひかり" },
  { text: "しずく", kana: "しずく" },
  { text: "季節", kana: "きせつ" },
  { text: "まどろみ", kana: "まどろみ" },
  { text: "祈り", kana: "いのり" },
  { text: "抜け道", kana: "ぬけみち" },
];

const ADJECTIVES = [
  { text: "星待つ", kana: "ほしまつ" },
  { text: "灯る", kana: "ともる" },
  { text: "眠れない", kana: "ねむれない" },
  { text: "遠い", kana: "とおい" },
  { text: "白い", kana: "しろい" },
  { text: "小さな", kana: "ちいさな" },
  { text: "夜明けの", kana: "よあけの" },
];

const SEASONS = [
  { jp: "雪解けの朝", label: "雪解け" },
  { jp: "潮の引く夕べ", label: "潮騒" },
  { jp: "月のない夜", label: "無月" },
  { jp: "遠雷のあと", label: "遠雷" },
  { jp: "春の宵", label: "春宵" },
  { jp: "星が降る前", label: "星待ち" },
  { jp: "霧の晴れ間", label: "霧晴れ" },
  { jp: "秋の終わり", label: "晩秋" },
];

const MYTH_OPENINGS = [
  "古い神話では、",
  "星がまだ名を持たなかった頃、",
  "海と空の境がまだあいまいだった頃、",
  "遠い国の語り部が伝えるには、",
  "誰も知らない神の庭で、",
  "月がまだ空に上がったばかりの頃、",
];

const ACTIONS = [
  "灯りをともしていた",
  "遠い海を渡る舟を見送っていた",
  "誰かの帰りを待っていた",
  "名前のない歌を覚えていた",
  "星の順番を数えていた",
  "夢の在りかを測っていた",
  "夜の底で小さく息をしていた",
  "忘れられた道しるべを直していた",
];

const AFTERMATHS = [
  "その胸には小さな星座がひとつ、消えずに残った",
  "足あとは波にさらわれ、光だけが岸に残った",
  "遠くの窓がひとつだけ、同じリズムで瞬いた",
  "風が通るたび、星の順番が少しだけ入れ替わった",
  "誰も知らない名前が、そっと空に置かれた",
  "長い旅の途中で、いくつもの夜を数え直した",
];

const ENDINGS = [
  "同じ場所でまた瞬く",
  "静かにこちらの空を見ている",
  "小さな灯りをともしている",
  "名前を呼ばれるのを待っている",
  "見上げる人にだけ姿を変える",
  "遠い潮の音を運んでくる",
];

const EPITHETS = [
  "静かな航路を照らす星座",
  "遠い帰り道を覚えている星座",
  "小さな願いを預かる星座",
  "夜ごと名前を変える星座",
  "灯を絶やさない者の星座",
  "海と空のあわいに浮かぶ星座",
];

const QUALITIES = ["静謐", "遠景", "灯火", "潮", "余白", "気配", "夜想", "航路"];

interface SubjectNoun {
  /** Short character noun used in the generated name. */
  text: string;
  kana: string;
  /** A concrete, free-form subject handed to the figure renderer. */
  subject: string;
  paletteId: string;
  /** Theme words that make this noun a natural fit. */
  words: string[];
  /** The person or animal the artwork should depict. */
  figureKind: FigureKind;
}

const SUBJECT_NOUNS: SubjectNoun[] = [
  {
    text: "灯守り",
    kana: "ひもり",
    subject: "灯台を守る若い灯守り",
    paletteId: "ember",
    words: ["灯台", "灯", "火", "港", "窓", "夜", "守る"],
    figureKind: "human",
  },
  {
    text: "星読み",
    kana: "ほしよみ",
    subject: "星の巡りを読む老いた星読み",
    paletteId: "violet",
    words: ["星", "月", "夜", "読み", "占い", "空"],
    figureKind: "human",
  },
  {
    text: "羊飼い",
    kana: "ひつじかい",
    subject: "夜の草原を歩く羊飼い",
    paletteId: "jade",
    words: ["羊", "草原", "牧場", "丘", "夜", "旅"],
    figureKind: "human",
  },
  {
    text: "旅人",
    kana: "たびびと",
    subject: "海沿いの道をゆく旅人",
    paletteId: "tide",
    words: ["旅", "道", "出発", "航海", "橋", "帰り"],
    figureKind: "human",
  },
  {
    text: "漁師",
    kana: "りょうし",
    subject: "夜の海に舟を出す漁師",
    paletteId: "tide",
    words: ["漁", "海", "舟", "潮", "網", "港"],
    figureKind: "human",
  },
  {
    text: "狩人",
    kana: "かりゅうど",
    subject: "森の奥へ分け入る狩人",
    paletteId: "ember",
    words: ["狩", "森", "弓", "矢", "獣", "山"],
    figureKind: "human",
  },
  {
    text: "笛吹き",
    kana: "ふえふき",
    subject: "月に笛を吹く笛吹き",
    paletteId: "rose",
    words: ["笛", "音", "歌", "春", "祭り", "月"],
    figureKind: "human",
  },
  {
    text: "機織り",
    kana: "はたおり",
    subject: "星の糸を織る機織り",
    paletteId: "violet",
    words: ["糸", "織", "布", "星", "手", "夜"],
    figureKind: "human",
  },
  {
    text: "薬師",
    kana: "くすし",
    subject: "森の草を摘む薬師",
    paletteId: "jade",
    words: ["薬", "森", "草", "癒し", "壺", "山"],
    figureKind: "human",
  },
  {
    text: "渡し守",
    kana: "わたしもり",
    subject: "川のほとりの渡し守",
    paletteId: "tide",
    words: ["川", "渡る", "舟", "岸", "橋", "水"],
    figureKind: "human",
  },
  {
    text: "舞い手",
    kana: "まいて",
    subject: "夜の祭りに舞う舞い手",
    paletteId: "rose",
    words: ["舞", "祭り", "夜", "衣", "輪", "歌"],
    figureKind: "human",
  },
  {
    text: "祈り手",
    kana: "いのりて",
    subject: "星に願いを捧げる祈り手",
    paletteId: "astral",
    words: ["祈り", "星", "月", "神殿", "願い", "夜"],
    figureKind: "human",
  },
  {
    text: "鯨",
    kana: "くじら",
    subject: "海を渡る若い鯨",
    paletteId: "tide",
    words: ["鯨", "海", "潮", "波", "遠洋", "舟"],
    figureKind: "whale",
  },
  {
    text: "狐",
    kana: "きつね",
    subject: "秋の森を抜ける狐",
    paletteId: "ember",
    words: ["狐", "きつね", "森", "秋", "実り", "山"],
    figureKind: "fox",
  },
  {
    text: "鹿",
    kana: "しか",
    subject: "静かな森の鹿",
    paletteId: "jade",
    words: ["鹿", "森", "山", "静けさ", "角", "草"],
    figureKind: "deer",
  },
  {
    text: "梟",
    kana: "ふくろう",
    subject: "枝先で夜を見張る梟",
    paletteId: "violet",
    words: ["梟", "森", "夜", "見張る", "月", "枝"],
    figureKind: "owl",
  },
  {
    text: "龍",
    kana: "りゅう",
    subject: "雨を呼ぶ細い龍",
    paletteId: "violet",
    words: ["龍", "竜", "雨", "雷", "天", "雲"],
    figureKind: "dragon",
  },
  {
    text: "鳥",
    kana: "とり",
    subject: "夜を渡る鳥",
    paletteId: "astral",
    words: ["鳥", "空", "風", "翼", "渡り", "羽"],
    figureKind: "bird",
  },
  {
    text: "猫",
    kana: "ねこ",
    subject: "窓辺で眠る猫",
    paletteId: "astral",
    words: ["猫", "家", "窓辺", "眠り", "月", "夜"],
    figureKind: "cat",
  },
  {
    text: "魚",
    kana: "さかな",
    subject: "水底を光る魚",
    paletteId: "tide",
    words: ["魚", "水", "川", "海", "潮", "鱗"],
    figureKind: "fish",
  },
  {
    text: "狼",
    kana: "おおかみ",
    subject: "月に遠吠えする狼",
    paletteId: "astral",
    words: ["狼", "森", "月", "遠吠え", "雪", "山"],
    figureKind: "wolf",
  },
  {
    text: "馬",
    kana: "うま",
    subject: "草原を駆ける馬",
    paletteId: "ember",
    words: ["馬", "草原", "駆ける", "旅", "風", "丘"],
    figureKind: "horse",
  },
  {
    text: "兎",
    kana: "うさぎ",
    subject: "月を見上げる兎",
    paletteId: "rose",
    words: ["兎", "月", "森", "耳", "春", "草"],
    figureKind: "rabbit",
  },
  {
    text: "熊",
    kana: "くま",
    subject: "冬を待つ熊",
    paletteId: "jade",
    words: ["熊", "森", "山", "冬眠", "洞", "木"],
    figureKind: "bear",
  },
  {
    text: "蛇",
    kana: "へび",
    subject: "草むらを抜ける蛇",
    paletteId: "jade",
    words: ["蛇", "森", "草", "脱皮", "水", "夜"],
    figureKind: "serpent",
  },
];

type ShapeNounKey =
  | "cycle"
  | "branch"
  | "manyParts"
  | "isolated"
  | "arc"
  | "horizontal"
  | "vertical"
  | "diagonal"
  | "compact"
  | "default";

const NOUN_BY_TEXT = new Map(
  SUBJECT_NOUNS.map((noun) => [noun.text, noun] as const),
);

function nounPool(...texts: string[]): SubjectNoun[] {
  return texts
    .map((text) => NOUN_BY_TEXT.get(text))
    .filter((noun): noun is SubjectNoun => Boolean(noun));
}

/**
 * Characters each drawing gesture can resemble. Every pool is made of people
 * or animals, so a branch never becomes "枝座" and a separate group never
 * becomes "群れ座".
 */
const SHAPE_NOUN_POOLS: Record<ShapeNounKey, SubjectNoun[]> = {
  cycle: nounPool(
    "梟",
    "蛇",
    "龍",
    "猫",
    "機織り",
    "舞い手",
    "祈り手",
    "星読み",
  ),
  branch: nounPool("鹿", "龍", "梟", "狐", "狼", "狩人", "薬師", "灯守り"),
  manyParts: nounPool(
    "鳥",
    "魚",
    "狐",
    "兎",
    "旅人",
    "羊飼い",
    "漁師",
    "舞い手",
    "鯨",
  ),
  isolated: nounPool("灯守り", "星読み", "祈り手", "猫", "梟", "兎"),
  arc: nounPool("鯨", "魚", "龍", "蛇", "鳥", "渡し守", "漁師"),
  horizontal: nounPool("鯨", "魚", "馬", "旅人", "狐", "狼", "羊飼い"),
  vertical: nounPool("灯守り", "星読み", "鹿", "龍", "梟", "祈り手", "薬師"),
  diagonal: nounPool("鳥", "龍", "蛇", "狩人", "舞い手", "旅人"),
  compact: nounPool("猫", "兎", "梟", "狐", "機織り", "薬師"),
  default: nounPool(
    "灯守り",
    "星読み",
    "鹿",
    "狐",
    "梟",
    "鯨",
    "鳥",
    "猫",
    "旅人",
    "羊飼い",
    "龍",
    "魚",
  ),
};

function pickNoun(
  pool: SubjectNoun[],
  rng: () => number,
): SubjectNoun | null {
  if (pool.length === 0) return null;
  return pool[Math.floor(rng() * pool.length)] ?? null;
}

function chooseSubjectNoun(
  theme: string,
  topology: SketchTopology,
  analysis: ShapeAnalysis,
  rng: () => number,
): SubjectNoun {
  const themed = SUBJECT_NOUNS.find((noun) =>
    noun.words.some((word) => theme.includes(word)),
  );
  if (themed) return themed;

  const keys: ShapeNounKey[] = [];
  if (topology.hasLines) {
    if (topology.partCount >= 2) keys.push("manyParts");
    if (topology.hasCycle) keys.push("cycle");
    if (topology.hasBranch) keys.push("branch");
    if (analysis.components.some((component) => component.pathShape === "arc")) {
      keys.push("arc");
    }
    if (topology.isolated.length > 0) keys.push("isolated");
  } else if (analysis.clusters.length >= 2) {
    keys.push("manyParts");
  }

  if (keys.length === 0) {
    if (analysis.orientation === "horizontal") keys.push("horizontal");
    else if (analysis.orientation === "vertical") keys.push("vertical");
    else if (analysis.orientation === "diagonal") keys.push("diagonal");
    else if (analysis.orientation === "compact") keys.push("compact");
    else keys.push("default");
  }

  const candidates = [...new Set(keys.flatMap((key) => SHAPE_NOUN_POOLS[key]))];
  return (
    pickNoun(candidates, rng) ??
    pickNoun(SHAPE_NOUN_POOLS.default, rng) ??
    SUBJECT_NOUNS[0]
  );
}

function charLength(value: string): number {
  return Array.from(value).length;
}

function topologyClause(topology: SketchTopology): string {
  if (!topology.hasLines) return "";
  if (topology.partCount >= 2) {
    const base = `空には${topology.partCount}つの離れたまとまりとして残った`;
    if (topology.isolated.length > 0) {
      return `${base}。線につながらない${topology.isolated.length}つの星は、余白のようにそのそばで瞬いている。`;
    }
    return `${base}。`;
  }
  if (topology.isolated.length > 0) {
    return `線につながらない${topology.isolated.length}つの星は、余白のようにそのそばで瞬いている。`;
  }
  if (topology.hasCycle) {
    return "星は輪になって、夜ごと同じ場所を巡っている。";
  }
  if (topology.hasBranch) {
    return "枝分かれした線の先で、星がいくつも別の夜を指している。";
  }
  return "星は長い鎖になって、遠い港へと続いている。";
}

function topologyEpithet(topology: SketchTopology): string | null {
  if (!topology.hasLines) return null;
  if (topology.partCount >= 2 && topology.isolated.length > 0) {
    return "離れた星々を抱く星座";
  }
  if (topology.partCount >= 2) {
    return `${topology.partCount}つのまとまりを結ぶ星座`;
  }
  if (topology.isolated.length > 0) return "余白の星を連れた星座";
  if (topology.hasCycle) return "輪を描いて巡る星座";
  if (topology.hasBranch) return "枝分かれの先を照らす星座";
  return "鎖のように連なる星座";
}

function structureKeyword(topology: SketchTopology): string | null {
  if (!topology.hasLines) return null;
  if (topology.partCount >= 2) return "分かれ星";
  if (topology.isolated.length > 0) return "余白";
  if (topology.hasCycle) return "巡り";
  if (topology.hasBranch) return "枝分かれ";
  return "連なり";
}

function shapeKeyword(analysis: ShapeAnalysis): string | null {
  if (analysis.components.some((component) => component.pathShape === "arc")) {
    return "弧";
  }
  if (analysis.components.some((component) => component.kind === "cycle")) {
    return "環";
  }
  if (analysis.components.length >= 2) return "群れ";
  if (analysis.isolated.length > 0) return "孤星";
  if (analysis.orientation === "horizontal") return "横長";
  if (analysis.orientation === "vertical") return "縦長";
  if (analysis.orientation === "diagonal") return "斜行";
  if (analysis.orientation === "compact") return "小さな巣";
  return null;
}

function shapeEpithet(analysis: ShapeAnalysis): string | null {
  if (analysis.components.some((component) => component.pathShape === "arc")) {
    return "弧を描いて夜を渡る星座";
  }
  if (analysis.orientation === "horizontal") return "遠い岸へ横たわる星座";
  if (analysis.orientation === "vertical") return "空に立ちのぼる星座";
  if (analysis.orientation === "diagonal") return "斜めに夜を渡る星座";
  if (analysis.orientation === "compact") return "小さな巣に宿る星座";
  return null;
}

function pickPrefix(noun: SubjectNoun, rng: () => number) {
  const pool = PREFIXES.filter((prefix) => prefix.text !== noun.text);
  return pool[Math.floor(rng() * pool.length)] ?? PREFIXES[0];
}

function pickSuffix(noun: SubjectNoun, rng: () => number) {
  const pool = SUFFIXES.filter((suffix) => suffix.text !== noun.text);
  return pool[Math.floor(rng() * pool.length)] ?? SUFFIXES[0];
}

function buildName(
  noun: SubjectNoun,
  rng: () => number,
): {
  name: string;
  reading: string;
} {
  const pattern = Math.floor(rng() * 3);
  let candidate = { name: "", reading: "" };

  if (pattern === 0) {
    const prefix = pickPrefix(noun, rng);
    candidate = {
      name: `${prefix.text}の${noun.text}`,
      reading: `${prefix.kana}の${noun.kana}`,
    };
  } else if (pattern === 1) {
    const suffix = pickSuffix(noun, rng);
    candidate = {
      name: `${noun.text}の${suffix.text}`,
      reading: `${noun.kana}の${suffix.kana}`,
    };
  } else {
    const adjective = ADJECTIVES[Math.floor(rng() * ADJECTIVES.length)];
    candidate = {
      name: `${adjective.text}${noun.text}`,
      reading: `${adjective.kana}${noun.kana}`,
    };
  }

  if (charLength(candidate.name) < 2 || charLength(candidate.name) > 11) {
    const prefix = pickPrefix(noun, rng);
    candidate = {
      name: `${prefix.text}の${noun.text}`,
      reading: `${prefix.kana}の${noun.kana}`,
    };
  }

  return {
    name: `${candidate.name}座`,
    reading: `${candidate.reading}ざ`,
  };
}

function buildSubject(
  noun: SubjectNoun,
  topology: SketchTopology,
): string {
  if (topology.hasLines && topology.partCount >= 2) {
    return `${noun.subject}が、離れた${topology.partCount}つのまとまりに分かれて瞬く夜`;
  }
  if (topology.hasLines && topology.isolated.length > 0) {
    return `${noun.subject}と、線の届かない星々`;
  }
  return noun.subject;
}

/**
 * Deterministic, offline constellation generator. It is intentionally good
 * enough to stand on its own when no API key is configured, and it serves as
 * the safe repair path for malformed LLM output. It never selects a fixed
 * picture: it chooses a free-form subject and a line character, while the
 * artwork itself is engraved from the user's graph.
 */
export function buildFallback(input: FallbackInput): ConstellationResult {
  const stars = input.stars.length > 0 ? input.stars : [
    { x: 0.2, y: 0.4 },
    { x: 0.5, y: 0.2 },
    { x: 0.8, y: 0.45 },
    { x: 0.65, y: 0.75 },
    { x: 0.35, y: 0.72 },
    { x: 0.5, y: 0.5 },
  ];
  const theme = (input.theme ?? "").trim().slice(0, 60);
  const aspect = Number.isFinite(input.aspect) ? Number(input.aspect) : 1;
  const attempt = input.attempt ?? 1;
  const seed = hashString(
    `${stars
      .map((star) => `${star.x.toFixed(3)},${star.y.toFixed(3)}`)
      .join(";")}|${aspect.toFixed(2)}|${theme}|${attempt}`,
  );
  const rng = mulberry32(seed);

  const sketch = normalizeEdgePairs(input.sketchEdges ?? [], stars.length);
  const topology = analyzeSketch(sketch, stars.length);
  // The user's lines are the whole figure. When nothing was drawn, the figure
  // stays empty: unconnected stars must never be auto-joined into a shape the
  // user did not draw.
  const figureEdges = sketch;
  const analysis = analyzeShape(stars, figureEdges, aspect);

  const noun = chooseSubjectNoun(theme, topology, analysis, rng);
  const figureKind = noun.figureKind;
  const figurePose = suggestFigurePose(analysis, figureKind, rng);
  const lineStyle: LineStyle = suggestLineStyle(analysis);
  const paletteId = PALETTE_IDS.includes(noun.paletteId)
    ? noun.paletteId
    : PALETTE_IDS[0];

  const { name, reading } = buildName(noun, rng);
  const season = SEASONS[Math.floor(rng() * SEASONS.length)];
  const opening = MYTH_OPENINGS[Math.floor(rng() * MYTH_OPENINGS.length)];
  const action = ACTIONS[Math.floor(rng() * ACTIONS.length)];
  const aftermath = AFTERMATHS[Math.floor(rng() * AFTERMATHS.length)];
  const ending = ENDINGS[Math.floor(rng() * ENDINGS.length)];
  const quality = QUALITIES[Math.floor(rng() * QUALITIES.length)];

  const lead = theme
    ? `「${theme}」の気配が満ちる${season.jp}`
    : season.jp;
  const subject = buildSubject(noun, topology);
  // The display subject may be a full clause. The myth needs a plain noun
  // phrase before "は", otherwise it reads "...分かれて瞬くは数えていた".
  const story = `${opening}${lead}、${noun.subject}は${action}。${topologyClause(topology)}${aftermath}。${stars.length}つの星をたどると、今夜も${ending}という。`;

  const epithet =
    topologyEpithet(topology) ??
    shapeEpithet(analysis) ??
    (theme ? `${theme}を待つ星座` : EPITHETS[Math.floor(rng() * EPITHETS.length)]);

  const keywords = Array.from(
    new Set([
      noun.text,
      shapeKeyword(analysis) ?? season.label,
      structureKeyword(topology) ?? quality,
    ]),
  ).slice(0, 3);

  return {
    name,
    reading,
    subject,
    figureKind,
    figurePose,
    lineStyle,
    paletteId,
    epithet,
    story,
    figureEdges,
    keywords,
    formReading: analysis.summary,
  };
}
