export type PieceKind = "poem" | "letter" | "fragment" | "memory";
export type PieceTone = "random" | "paper" | "ink" | "rose" | "blue" | "sage" | "clay";
export type ResolvedPieceTone = Exclude<PieceTone, "random">;
export type PieceSize = "random" | "small" | "medium" | "large";
export type PieceSurface = "random" | "paper" | "notes" | "plain";
export type ResolvedPieceSurface = Exclude<PieceSurface, "random">;
export type PieceLettering = "random" | "editorial" | "typewriter" | "handwritten";
export type ResolvedPieceLettering = Exclude<PieceLettering, "random">;
export type PieceInteraction = "random" | "none" | "hold" | "uncover" | "turn";

export type Piece = {
  id: string;
  title: string;
  kind: PieceKind;
  date: string;
  time: string;
  collection: string;
  excerpt: string;
  body: string;
  number: number | null;
  order: number | null;
  reachCount: number;
  tone: PieceTone;
  size: PieceSize;
  surface: PieceSurface;
  lettering: PieceLettering;
  interaction: PieceInteraction;
  published: boolean;
  updatedAt?: { toMillis?: () => number } | null;
};

export type PieceDraft = Omit<Piece, "id" | "updatedAt" | "reachCount" | "order">;

export type ArchiveCollection = {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  updatedAt?: { toMillis?: () => number } | null;
};

export type CollectionDraft = Omit<ArchiveCollection, "id" | "updatedAt">;

export const emptyCollection: CollectionDraft = {
  title: "",
  subtitle: "",
  color: "#5d634c",
};

export const emptyPiece: PieceDraft = {
  title: "",
  kind: "poem",
  date: "Undated",
  time: "",
  collection: "",
  excerpt: "",
  body: "",
  number: null,
  tone: "random",
  size: "random",
  surface: "random",
  lettering: "random",
  interaction: "random",
  published: false,
};

export function pieceFromDocument(id: string, data: Record<string, unknown>): Piece {
  const isKind = (value: unknown): value is PieceKind =>
    value === "poem" || value === "letter" || value === "fragment" || value === "memory";
  const isTone = (value: unknown): value is PieceTone =>
    value === "random" || value === "paper" || value === "ink" || value === "rose" || value === "blue" || value === "sage" || value === "clay";
  const isSize = (value: unknown): value is PieceSize =>
    value === "random" || value === "small" || value === "medium" || value === "large";
  const isSurface = (value: unknown): value is PieceSurface =>
    value === "random" || value === "paper" || value === "notes" || value === "plain";
  const isLettering = (value: unknown): value is PieceLettering =>
    value === "random" || value === "editorial" || value === "typewriter" || value === "handwritten";
  const isInteraction = (value: unknown): value is PieceInteraction =>
    value === "random" || value === "none" || value === "hold" || value === "uncover" || value === "turn";
  const storedSize = data.size === "randomized" ? "random" : data.size;

  return {
    id,
    title: typeof data.title === "string" ? data.title : "Untitled",
    kind: isKind(data.kind) ? data.kind : "poem",
    date: typeof data.date === "string" ? data.date : "Undated",
    time: typeof data.time === "string" ? data.time : "",
    collection: typeof data.collection === "string" ? data.collection : "",
    excerpt: typeof data.excerpt === "string" ? data.excerpt : "",
    body: typeof data.body === "string" ? data.body : "",
    number: typeof data.number === "number" && Number.isFinite(data.number) && data.number > 0
      ? Math.floor(data.number)
      : null,
    order: typeof data.order === "number" && Number.isFinite(data.order)
      ? data.order
      : null,
    reachCount: typeof data.reachCount === "number" && Number.isFinite(data.reachCount) && data.reachCount > 0
      ? Math.floor(data.reachCount)
      : 0,
    tone: isTone(data.tone) ? data.tone : "random",
    size: isSize(storedSize) ? storedSize : "random",
    surface: isSurface(data.surface) ? data.surface : "random",
    lettering: isLettering(data.lettering) ? data.lettering : "random",
    interaction: isInteraction(data.interaction) ? data.interaction : "random",
    published: data.published === true,
    updatedAt: typeof data.updatedAt === "object" ? (data.updatedAt as Piece["updatedAt"]) : null,
  };
}

export function formatPieceNumber(piece: Pick<Piece, "id" | "number">) {
  if (piece.number) return `M–${String(piece.number).padStart(3, "0")}`;
  return `M–${piece.id.slice(0, 4).toUpperCase()}`;
}

const resolvedPieceTones: ResolvedPieceTone[] = [
  "paper", "paper", "paper", "paper", "paper", "paper",
  "ink", "rose", "blue", "sage", "clay",
];

export function resolvePieceTone(tone: PieceTone, id: string): ResolvedPieceTone {
  if (tone !== "random") return tone;
  const seed = Array.from(id).reduce((total, character) => total + character.charCodeAt(0), 0);
  return resolvedPieceTones[seed % resolvedPieceTones.length];
}

const resolvedPieceSurfaces: ResolvedPieceSurface[] = [
  "paper", "paper", "paper", "paper", "paper", "paper", "paper",
  "paper", "paper", "paper", "paper", "paper", "paper",
  "notes", "notes", "notes", "notes",
  "plain", "plain", "plain",
];

export function resolvePieceSurface(surface: PieceSurface, id: string): ResolvedPieceSurface {
  if (surface !== "random") return surface;
  const seed = Array.from(id).reduce((total, character) => total + character.charCodeAt(0), 0);
  return resolvedPieceSurfaces[Math.floor(seed / 5) % resolvedPieceSurfaces.length];
}

const resolvedPieceLettering: ResolvedPieceLettering[] = [
  "editorial", "editorial", "editorial", "editorial", "editorial", "editorial", "editorial",
  "editorial", "editorial", "editorial", "editorial", "editorial", "editorial", "editorial",
  "typewriter", "typewriter", "typewriter",
  "handwritten", "handwritten", "handwritten",
];

export function resolvePieceLettering(lettering: PieceLettering, id: string): ResolvedPieceLettering {
  if (lettering !== "random") return lettering;
  const seed = Array.from(id).reduce((total, character) => total + character.charCodeAt(0), 0);
  return resolvedPieceLettering[Math.floor(seed / 11) % resolvedPieceLettering.length];
}

export function collectionFromDocument(id: string, data: Record<string, unknown>): ArchiveCollection {
  return {
    id,
    title: typeof data.title === "string" ? data.title : "Untitled collection",
    subtitle: typeof data.subtitle === "string" ? data.subtitle : "",
    color: typeof data.color === "string" ? data.color : "#5d634c",
    updatedAt: typeof data.updatedAt === "object" ? (data.updatedAt as ArchiveCollection["updatedAt"]) : null,
  };
}

export function sortPieces(pieces: Piece[]) {
  const allOrdered = pieces.every((piece) => piece.order !== null);

  return [...pieces].sort((left, right) => {
    if (allOrdered && left.order !== right.order) {
      return (left.order ?? 0) - (right.order ?? 0);
    }
    const rightTime = right.updatedAt?.toMillis?.() ?? 0;
    const leftTime = left.updatedAt?.toMillis?.() ?? 0;
    return rightTime - leftTime || left.title.localeCompare(right.title);
  });
}

export function sortCollections(collections: ArchiveCollection[]) {
  return [...collections].sort((left, right) => left.title.localeCompare(right.title));
}
