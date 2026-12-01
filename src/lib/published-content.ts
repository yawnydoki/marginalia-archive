import { pieceFromDocument, type Piece } from "@/lib/content";

type FirestoreValue = {
  arrayValue?: { values?: FirestoreValue[] };
  booleanValue?: boolean;
  doubleValue?: number;
  integerValue?: string;
  mapValue?: { fields?: Record<string, FirestoreValue> };
  nullValue?: null;
  stringValue?: string;
  timestampValue?: string;
};

type FirestoreDocument = {
  fields?: Record<string, FirestoreValue>;
  name?: string;
};

let publishedPiecesPromise: Promise<Piece[]> | null = null;

function decodeValue(value: FirestoreValue): unknown {
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if (value.arrayValue) return (value.arrayValue.values ?? []).map(decodeValue);
  if (value.mapValue) return decodeFields(value.mapValue.fields ?? {});
  return undefined;
}

function decodeFields(fields: Record<string, FirestoreValue>) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function documentToPiece(document: FirestoreDocument) {
  const id = document.name?.split("/").pop();
  if (!id) return null;
  return pieceFromDocument(id, decodeFields(document.fields ?? {}));
}

function getFirestoreRestConfig() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!projectId || !apiKey) return null;
  return {
    apiKey,
    baseUrl: `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`,
  };
}

async function loadPublishedPieces() {
  const config = getFirestoreRestConfig();
  if (!config) {
    throw new Error("Published share routes require NEXT_PUBLIC_FIREBASE_PROJECT_ID and NEXT_PUBLIC_FIREBASE_API_KEY at build time.");
  }

  try {
    const response = await fetch(`${config.baseUrl}:runQuery?key=${config.apiKey}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "pieces" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "published" },
              op: "EQUAL",
              value: { booleanValue: true },
            },
          },
        },
      }),
      cache: "force-cache",
    });
    if (!response.ok) {
      throw new Error(`Firestore returned ${response.status} while generating published share routes.`);
    }
    const results = await response.json() as Array<{ document?: FirestoreDocument }>;
    return results
      .map((result) => result.document ? documentToPiece(result.document) : null)
      .filter((piece): piece is Piece => Boolean(piece?.published));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Firestore error";
    throw new Error(`Could not load published pieces for static share routes: ${message}`);
  }
}

export function getPublishedPiecesForBuild() {
  publishedPiecesPromise ??= loadPublishedPieces();
  return publishedPiecesPromise;
}

export async function getPublishedPieceForBuild(id: string) {
  const pieces = await getPublishedPiecesForBuild();
  return pieces.find((piece) => piece.id === id) ?? null;
}
