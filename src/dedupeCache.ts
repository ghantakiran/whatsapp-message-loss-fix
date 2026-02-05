/**
 * Dedupe Cache Implementation with Message Extraction
 *
 * KEY FIX: Extract message AFTER dedupe check to prevent loss during renegotiation
 */

import { DedupeEntry, EncryptedMessage } from './types.js';

export class DedupeCache {
  private cache: Map<string, DedupeEntry> = new Map();
  private readonly maxSize: number;
  private readonly ttlMs: number;

  constructor(maxSize = 10000, ttlMs = 86400000) { // 24h default TTL
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
  }

  /**
   * BEFORE FIX (Line 593 - causes message loss):
   * if (dedupeCache.check(key)) {
   *   continue; // Skip duplicates - MESSAGE LOST IF RETRY HAPPENS
   * }
   *
   * AFTER FIX:
   * Extract message first, then check dedupe, allowing retry access
   */

  /**
   * Check if key exists in cache (OLD LOGIC - problematic)
   */
  check(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return false;
    }

    return entry.markedAsSeen;
  }

  /**
   * NEW METHOD: Extract message and store in dedupe cache
   * This ensures message is accessible even if marked as duplicate later
   */
  extractAndStore(key: string, message: EncryptedMessage): boolean {
    // First check if we've already processed this
    const existing = this.cache.get(key);

    if (existing) {
      // Check if expired
      if (Date.now() - existing.timestamp > this.ttlMs) {
        this.cache.delete(key);
      } else {
        // Message exists - store it anyway for retry access
        existing.extractedMessage = message;
        return existing.markedAsSeen; // Return true if already seen
      }
    }

    // Create new entry with extracted message
    const entry: DedupeEntry = {
      key,
      timestamp: Date.now(),
      messageId: message.id,
      extractedMessage: message,
      markedAsSeen: false, // Not marked yet
    };

    this.cache.set(key, entry);
    this.cleanup();

    return false; // Not a duplicate
  }

  /**
   * Mark message as seen in dedupe cache
   * Called AFTER successful decryption
   */
  markAsSeen(key: string): void {
    const entry = this.cache.get(key);
    if (entry) {
      entry.markedAsSeen = true;
    }
  }

  /**
   * Retrieve extracted message for retry scenarios
   * CRITICAL: Allows access to message even if marked as duplicate
   */
  getExtractedMessage(key: string): EncryptedMessage | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return undefined;
    }

    return entry.extractedMessage;
  }

  /**
   * Check if message was marked as seen (for duplicate detection)
   */
  wasSeen(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;

    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return false;
    }

    return entry.markedAsSeen;
  }

  /**
   * Clean up expired entries
   */
  private cleanup(): void {
    if (this.cache.size <= this.maxSize) return;

    const now = Date.now();
    const entries = Array.from(this.cache.entries());

    // Remove expired entries
    for (const [key, entry] of entries) {
      if (now - entry.timestamp > this.ttlMs) {
        this.cache.delete(key);
      }
    }

    // If still too large, remove oldest entries
    if (this.cache.size > this.maxSize) {
      const sorted = entries
        .sort((a, b) => a[1].timestamp - b[1].timestamp)
        .slice(0, this.cache.size - this.maxSize);

      for (const [key] of sorted) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Get cache statistics
   */
  getStats() {
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      seenCount: Array.from(this.cache.values()).filter(e => e.markedAsSeen).length,
      extractedCount: Array.from(this.cache.values()).filter(e => e.extractedMessage).length,
    };
  }

  /**
   * Clear cache
   */
  clear(): void {
    this.cache.clear();
  }
}
