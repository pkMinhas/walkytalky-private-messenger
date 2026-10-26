// Pure purge rules, kept free of Firebase imports so they can be unit
// tested without an emulator. index.ts wires these to Firestore/Storage.

/** Messages (and their media) older than this are deleted by the server. */
export const MESSAGE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** Messages created before this moment are past the maximum age. */
export function purgeCutoff(now: Date): Date {
  return new Date(now.getTime() - MESSAGE_MAX_AGE_SECONDS * 1000);
}

/**
 * Where the iOS client uploads a media message's blob. Always derived from
 * the message's own location, never from its `storagePath` field: that
 * field is written by the sender, so trusting it would let a sender point
 * it at another conversation's media and have the purge delete it.
 */
export function mediaStoragePath(conversationId: string, messageId: string): string {
  return `media/${conversationId}/${messageId}`;
}
