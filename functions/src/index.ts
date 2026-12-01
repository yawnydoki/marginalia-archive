import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { setGlobalOptions } from "firebase-functions/v2";
import { onDocumentCreated, onDocumentDeleted } from "firebase-functions/v2/firestore";

initializeApp();
setGlobalOptions({ maxInstances: 10, region: "asia-southeast1" });

const db = getFirestore();

export const countPieceReach = onDocumentCreated("responses/{responseId}", async (event) => {
  const response = event.data;
  if (!response) return;
  const pieceId = response.get("pieceId");
  if (typeof pieceId !== "string" || !pieceId) return;

  const pieceRef = db.doc(`pieces/${pieceId}`);
  await db.runTransaction(async (transaction) => {
    const currentResponse = await transaction.get(response.ref);
    if (!currentResponse.exists || currentResponse.get("countedAt")) return;
    const piece = await transaction.get(pieceRef);
    if (!piece.exists || piece.get("published") !== true) return;
    transaction.update(pieceRef, { reachCount: FieldValue.increment(1) });
    transaction.update(response.ref, { countedAt: FieldValue.serverTimestamp() });
  });
});

export const removePieceReach = onDocumentDeleted("responses/{responseId}", async (event) => {
  const response = event.data;
  if (!response || !response.get("countedAt")) return;
  const pieceId = response.get("pieceId");
  if (typeof pieceId !== "string" || !pieceId) return;

  const pieceRef = db.doc(`pieces/${pieceId}`);
  await db.runTransaction(async (transaction) => {
    const piece = await transaction.get(pieceRef);
    if (!piece.exists) return;
    const currentCount = piece.get("reachCount");
    transaction.update(pieceRef, {
      reachCount: Math.max(0, typeof currentCount === "number" ? currentCount - 1 : 0),
    });
  });
});
