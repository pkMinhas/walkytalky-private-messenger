import { initializeApp } from "firebase-admin/app";
import { DocumentReference, getFirestore, QueryDocumentSnapshot, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import * as logger from "firebase-functions/logger";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { mediaStoragePath, purgeCutoff } from "./policy";

initializeApp();
const db = getFirestore();

const DELETE_BATCH_SIZE = 200;
const TIMEOUT_SECONDS = 540;

/**
 * Server-side purge: every 3 hours, deletes every message older than 7 days
 * (by its existing `createdAt`) and its media blob, in every conversation.
 * Users have no control over it, and messages need no extra fields, so
 * messages sent before this existed are covered the same way. Uses the
 * Admin SDK, so firestore.rules and storage.rules (which never let clients
 * delete messages) are untouched.
 *
 * Queries each conversation's messages separately (a single-field range on
 * `createdAt`), so Firestore's automatic indexes cover it and nothing extra
 * has to be deployed.
 */
export const purgeOldMessages = onSchedule({ schedule: "every 3 hours", timeoutSeconds: TIMEOUT_SECONDS }, async () => {
  // Leave headroom under the timeout; anything left is picked up next run.
  const stopAt = Date.now() + (TIMEOUT_SECONDS - 60) * 1000;
  const cutoff = Timestamp.fromDate(purgeCutoff(new Date()));
  // listDocuments, not get(): it also returns conversations whose doc was
  // deleted but whose messages subcollection still exists.
  const conversations = await db.collection("conversations").listDocuments();

  for (const conversation of conversations) {
    if (Date.now() >= stopAt) {
      logger.warn("Purge ran out of time; the rest is picked up next run.");
      return;
    }
    try {
      await purgeConversation(conversation, cutoff, stopAt);
    } catch (error) {
      // One conversation failing shouldn't hold up the rest; the next run
      // retries it.
      logger.error("Failed to purge conversation.", { conversationId: conversation.id, reason: String(error) });
    }
  }
});

async function purgeConversation(conversation: DocumentReference, cutoff: Timestamp, stopAt: number): Promise<void> {
  while (Date.now() < stopAt) {
    const old = await conversation.collection("messages")
      .where("createdAt", "<", cutoff)
      .limit(DELETE_BATCH_SIZE)
      .get();
    if (old.empty) {
      return;
    }

    const results = await Promise.allSettled(old.docs.map((message) => purgeMessage(conversation.id, message)));
    const failures = results.filter((result) => result.status === "rejected");
    for (const failure of failures) {
      logger.error("Failed to purge message.", { reason: String((failure as PromiseRejectedResult).reason) });
    }
    // On any failure, stop rather than re-query the same documents in a
    // tight loop; the next run retries them.
    if (failures.length > 0 || old.size < DELETE_BATCH_SIZE) {
      return;
    }
  }
}

async function purgeMessage(conversationId: string, message: QueryDocumentSnapshot): Promise<void> {
  // Blob first, then the doc: if the blob delete fails, the doc is still
  // there to retry from, so no blob is ever left without a message.
  if (message.get("type") !== "text") {
    await getStorage().bucket().file(mediaStoragePath(conversationId, message.id)).delete({ ignoreNotFound: true });
  }
  await message.ref.delete();
}
