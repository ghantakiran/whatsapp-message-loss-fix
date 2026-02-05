/**
 * Core types for WhatsApp message handling and encryption
 */

export interface Message {
  id: string;
  content: string;
  timestamp: number;
  senderId: string;
  recipientId: string;
  encrypted: boolean;
}

export interface EncryptedMessage extends Message {
  encrypted: true;
  ciphertext: string;
  ephemeralKey: string;
  mac: string;
}

export interface DecryptedMessage extends Message {
  encrypted: false;
  decryptionAttempts: number;
  wasRetried: boolean;
}

export interface DedupeEntry {
  key: string;
  timestamp: number;
  messageId: string;
  // CRITICAL: Store extracted message BEFORE dedupe check
  extractedMessage?: EncryptedMessage;
  markedAsSeen: boolean;
}

export interface SessionState {
  sessionId: string;
  chainKey: string;
  messageKeys: Map<number, string>;
  pendingPreKey: boolean;
  lastRenegotiation?: number;
}

export interface EncryptionError {
  type: 'BAD_MAC' | 'INVALID_KEY' | 'SESSION_EXPIRED';
  messageId: string;
  timestamp: number;
  recoverable: boolean;
}

export interface RetryQueueItem {
  message: EncryptedMessage;
  attempts: number;
  lastAttempt: number;
  error?: EncryptionError;
}
