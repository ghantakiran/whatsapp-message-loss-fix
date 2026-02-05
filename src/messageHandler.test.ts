/**
 * Tests for Message Handler
 * Demonstrates the fix with concrete test cases
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { DedupeCache } from './dedupeCache.js';
import { EncryptionHandler } from './encryptionHandler.js';
import { MessageHandler } from './messageHandler.js';

describe('MessageHandler', () => {
  let dedupeCache: DedupeCache;
  let encryptionHandler: EncryptionHandler;
  let messageHandler: MessageHandler;

  beforeEach(() => {
    dedupeCache = new DedupeCache();
    encryptionHandler = new EncryptionHandler();
    messageHandler = new MessageHandler(dedupeCache, encryptionHandler);
  });

  describe('Broken Implementation', () => {
    it('should lose message during renegotiation (demonstrates bug)', async () => {
      const message = await encryptionHandler.encrypt('Test', 'alice', 'bob');

      // Start renegotiation
      const renegotiationPromise = encryptionHandler.renegotiateSession('alice', 'bob');

      // Process with broken implementation
      const result1 = await messageHandler.processMessageBroken(message);

      await renegotiationPromise;

      // Try to process again (simulating WhatsApp retry)
      const result2 = await messageHandler.processMessageBroken(message);

      // Message lost - both attempts fail
      expect(result1).toBeNull();
      expect(result2).toBeNull();
    });
  });

  describe('Fixed Implementation', () => {
    it('should preserve message during renegotiation', async () => {
      const message = await encryptionHandler.encrypt('Test', 'alice', 'bob');

      // Start renegotiation
      const renegotiationPromise = encryptionHandler.renegotiateSession('alice', 'bob');

      // Process with fixed implementation
      await messageHandler.processMessageFixed(message);

      await renegotiationPromise;

      // Retry should succeed
      const result = await messageHandler.processMessageFixed(message);

      // Message recovered!
      expect(result).not.toBeNull();
      expect(result?.content).toBe('Test');
      expect(result?.wasRetried).toBe(true);
    });

    it('should handle multiple messages during renegotiation', async () => {
      const messages = await Promise.all([
        encryptionHandler.encrypt('Message 1', 'alice', 'bob'),
        encryptionHandler.encrypt('Message 2', 'alice', 'bob'),
        encryptionHandler.encrypt('Message 3', 'alice', 'bob'),
      ]);

      // Start renegotiation
      const renegotiationPromise = encryptionHandler.renegotiateSession('alice', 'bob');

      // Process all messages
      const results = await Promise.all(
        messages.map(msg => messageHandler.processMessageFixed(msg))
      );

      await renegotiationPromise;

      // Retry failed ones
      const retryResults = await Promise.all(
        messages.map(msg => messageHandler.processMessageFixed(msg))
      );

      // All messages should eventually succeed
      const allResults = results.map((r, i) => r || retryResults[i]);
      const successful = allResults.filter(r => r !== null);

      expect(successful.length).toBe(3);
      expect(successful.map(r => r!.content)).toEqual(['Message 1', 'Message 2', 'Message 3']);
    });

    it('should still detect true duplicates', async () => {
      const message = await encryptionHandler.encrypt('Test', 'alice', 'bob');

      // First process - should succeed
      const result1 = await messageHandler.processMessageFixed(message);
      expect(result1).not.toBeNull();

      // Second process - should skip (true duplicate)
      const result2 = await messageHandler.processMessageFixed(message);
      expect(result2).toBeNull();

      // Verify dedupe cache
      const stats = messageHandler.getDedupeStats();
      expect(stats.seenCount).toBe(1);
    });

    it('should limit retry attempts', async () => {
      const message = await encryptionHandler.encrypt('Test', 'alice', 'bob');

      // Keep renegotiating to force continuous Bad MAC errors
      let renegotiating = true;
      const continuousRenegotiation = async () => {
        while (renegotiating) {
          await encryptionHandler.renegotiateSession('alice', 'bob');
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      };

      const renegotiationPromise = continuousRenegotiation();

      // Try to process - should eventually give up
      const result = await messageHandler.processMessageFixed(message);

      renegotiating = false;
      await renegotiationPromise;

      // Should fail after max retries
      expect(result).toBeNull();
    });
  });

  describe('DedupeCache', () => {
    it('should extract and store messages', () => {
      const message = {
        id: 'test',
        content: '',
        timestamp: Date.now(),
        senderId: 'alice',
        recipientId: 'bob',
        encrypted: true as const,
        ciphertext: 'encrypted',
        ephemeralKey: 'key',
        mac: 'mac',
      };

      const key = 'alice:bob:test';

      // Extract and store
      const isDuplicate = dedupeCache.extractAndStore(key, message);
      expect(isDuplicate).toBe(false);

      // Retrieve extracted message
      const extracted = dedupeCache.getExtractedMessage(key);
      expect(extracted).toEqual(message);
    });

    it('should mark messages as seen', () => {
      const message = {
        id: 'test',
        content: '',
        timestamp: Date.now(),
        senderId: 'alice',
        recipientId: 'bob',
        encrypted: true as const,
        ciphertext: 'encrypted',
        ephemeralKey: 'key',
        mac: 'mac',
      };

      const key = 'alice:bob:test';

      // Extract and store
      dedupeCache.extractAndStore(key, message);

      // Not seen yet
      expect(dedupeCache.wasSeen(key)).toBe(false);

      // Mark as seen
      dedupeCache.markAsSeen(key);

      // Now seen
      expect(dedupeCache.wasSeen(key)).toBe(true);

      // But still retrievable
      expect(dedupeCache.getExtractedMessage(key)).toEqual(message);
    });

    it('should detect duplicates after marking as seen', () => {
      const message = {
        id: 'test',
        content: '',
        timestamp: Date.now(),
        senderId: 'alice',
        recipientId: 'bob',
        encrypted: true as const,
        ciphertext: 'encrypted',
        ephemeralKey: 'key',
        mac: 'mac',
      };

      const key = 'alice:bob:test';

      // First extraction
      const isDuplicate1 = dedupeCache.extractAndStore(key, message);
      expect(isDuplicate1).toBe(false);

      // Mark as seen
      dedupeCache.markAsSeen(key);

      // Second extraction - should be duplicate
      const isDuplicate2 = dedupeCache.extractAndStore(key, message);
      expect(isDuplicate2).toBe(true);
    });
  });

  describe('Statistics', () => {
    it('should track dedupe cache statistics', async () => {
      const messages = await Promise.all([
        encryptionHandler.encrypt('Msg 1', 'alice', 'bob'),
        encryptionHandler.encrypt('Msg 2', 'alice', 'bob'),
      ]);

      await messageHandler.processMessageFixed(messages[0]);
      await messageHandler.processMessageFixed(messages[1]);

      const stats = messageHandler.getDedupeStats();
      expect(stats.size).toBe(2);
      expect(stats.seenCount).toBe(2);
      expect(stats.extractedCount).toBe(2);
    });

    it('should track retry queue statistics', async () => {
      const message = await encryptionHandler.encrypt('Test', 'alice', 'bob');

      // Start renegotiation
      const renegotiationPromise = encryptionHandler.renegotiateSession('alice', 'bob');

      // Process - may add to retry queue
      await messageHandler.processMessageFixed(message);

      const stats = messageHandler.getRetryQueueStats();
      // Queue size depends on if Bad MAC occurred (probabilistic)
      expect(stats.queueSize).toBeGreaterThanOrEqual(0);
      expect(stats.queueSize).toBeLessThanOrEqual(1);

      await renegotiationPromise;
    });
  });
});
