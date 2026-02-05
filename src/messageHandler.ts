/**
 * Message Handler with Retry Queue
 *
 * Implements the fix for message loss during encryption renegotiation
 */

import { EncryptedMessage, DecryptedMessage, RetryQueueItem, EncryptionError } from './types.js';
import { DedupeCache } from './dedupeCache.js';
import { EncryptionHandler } from './encryptionHandler.js';

export class MessageHandler {
  private dedupeCache: DedupeCache;
  private encryptionHandler: EncryptionHandler;
  private retryQueue: Map<string, RetryQueueItem> = new Map();
  private readonly maxRetries = 5;
  private readonly retryDelayMs = 200;

  constructor(dedupeCache: DedupeCache, encryptionHandler: EncryptionHandler) {
    this.dedupeCache = dedupeCache;
    this.encryptionHandler = encryptionHandler;
  }

  /**
   * BROKEN IMPLEMENTATION (OLD - causes message loss)
   */
  async processMessageBroken(message: EncryptedMessage): Promise<DecryptedMessage | null> {
    const key = this.getDedupeKey(message);

    // Line 593 - BEFORE extraction
    if (this.dedupeCache.check(key)) {
      console.log(`❌ [BROKEN] Duplicate detected, skipping: ${message.id}`);
      return null; // MESSAGE LOST IF RETRY HAPPENS
    }

    try {
      const decrypted = await this.encryptionHandler.decrypt(message);
      this.dedupeCache.markAsSeen(key);
      return decrypted;
    } catch (error) {
      const encError = error as EncryptionError;
      if (encError.type === 'BAD_MAC') {
        console.log(`⚠️  [BROKEN] Bad MAC error, but message already marked as seen`);
        // Message is lost - can't retry because dedupe cache thinks it's processed
      }
      return null;
    }
  }

  /**
   * FIXED IMPLEMENTATION (NEW - prevents message loss)
   */
  async processMessageFixed(message: EncryptedMessage): Promise<DecryptedMessage | null> {
    const key = this.getDedupeKey(message);

    // CRITICAL FIX: Extract message FIRST, then check dedupe
    const isDuplicate = this.dedupeCache.extractAndStore(key, message);

    if (isDuplicate) {
      console.log(`ℹ️  [FIXED] Duplicate detected, but checking retry queue: ${message.id}`);

      // Check if this message is in retry queue
      if (this.retryQueue.has(key)) {
        console.log(`🔄 [FIXED] Message in retry queue, attempting retry: ${message.id}`);
        return await this.retryMessage(key);
      }

      // True duplicate, skip
      return null;
    }

    try {
      // Attempt decryption
      const decrypted = await this.encryptionHandler.decrypt(message);

      // Success - mark as seen
      this.dedupeCache.markAsSeen(key);

      // Remove from retry queue if present
      this.retryQueue.delete(key);

      return {
        ...decrypted,
        wasRetried: false,
        decryptionAttempts: 1,
      };
    } catch (error) {
      const encError = error as EncryptionError;

      if (encError.type === 'BAD_MAC' && encError.recoverable) {
        console.log(`⚠️  [FIXED] Bad MAC error, adding to retry queue: ${message.id}`);
        return await this.handleBadMAC(key, message);
      }

      console.error(`❌ [FIXED] Unrecoverable error: ${encError.type}`);
      return null;
    }
  }

  /**
   * Handle Bad MAC error by queueing for retry
   */
  private async handleBadMAC(key: string, message: EncryptedMessage): Promise<DecryptedMessage | null> {
    const existing = this.retryQueue.get(key);

    if (existing) {
      existing.attempts++;
      existing.lastAttempt = Date.now();

      if (existing.attempts >= this.maxRetries) {
        console.error(`❌ Max retries reached for message: ${message.id}`);
        this.retryQueue.delete(key);
        return null;
      }
    } else {
      // Add to retry queue
      this.retryQueue.set(key, {
        message,
        attempts: 1,
        lastAttempt: Date.now(),
      });
    }

    // Wait for session to be fixed
    await this.waitForSessionFix(message.senderId, message.recipientId);

    // Retry decryption
    return await this.retryMessage(key);
  }

  /**
   * Retry message decryption after session is fixed
   */
  private async retryMessage(key: string): Promise<DecryptedMessage | null> {
    const queueItem = this.retryQueue.get(key);
    if (!queueItem) {
      // Try to retrieve from dedupe cache
      const message = this.dedupeCache.getExtractedMessage(key);
      if (!message) {
        console.error(`❌ Message not found in retry queue or cache: ${key}`);
        return null;
      }

      // Recreate queue item
      this.retryQueue.set(key, {
        message,
        attempts: 1,
        lastAttempt: Date.now(),
      });

      return await this.retryMessage(key);
    }

    const { message, attempts } = queueItem;

    console.log(`🔄 Retrying message (attempt ${attempts + 1}): ${message.id}`);

    try {
      const decrypted = await this.encryptionHandler.decrypt(message);

      // Success!
      this.dedupeCache.markAsSeen(key);
      this.retryQueue.delete(key);

      console.log(`✅ Message decrypted successfully after retry: ${message.id}`);

      return {
        ...decrypted,
        wasRetried: true,
        decryptionAttempts: attempts + 1,
      };
    } catch (error) {
      const encError = error as EncryptionError;

      if (encError.type === 'BAD_MAC' && attempts < this.maxRetries) {
        queueItem.attempts++;
        queueItem.lastAttempt = Date.now();

        // Wait and retry
        await new Promise(resolve => setTimeout(resolve, this.retryDelayMs));
        return await this.retryMessage(key);
      }

      console.error(`❌ Retry failed: ${encError.type}`);
      this.retryQueue.delete(key);
      return null;
    }
  }

  /**
   * Wait for session renegotiation to complete
   */
  private async waitForSessionFix(senderId: string, recipientId: string): Promise<void> {
    let attempts = 0;
    const maxAttempts = 50;

    while (this.encryptionHandler.isRenegotiating(senderId, recipientId) && attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, 50));
      attempts++;
    }
  }

  /**
   * Generate dedupe key
   */
  private getDedupeKey(message: EncryptedMessage): string {
    return `${message.senderId}:${message.recipientId}:${message.id}`;
  }

  /**
   * Get retry queue statistics
   */
  getRetryQueueStats() {
    return {
      queueSize: this.retryQueue.size,
      messages: Array.from(this.retryQueue.entries()).map(([key, item]) => ({
        key,
        messageId: item.message.id,
        attempts: item.attempts,
        lastAttempt: item.lastAttempt,
      })),
    };
  }

  /**
   * Get dedupe cache statistics
   */
  getDedupeStats() {
    return this.dedupeCache.getStats();
  }
}
