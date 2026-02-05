/**
 * Encryption Handler with Renegotiation Support
 *
 * Simulates WhatsApp's Double Ratchet encryption with session renegotiation
 */

import { EncryptedMessage, DecryptedMessage, SessionState, EncryptionError } from './types.js';

export class EncryptionHandler {
  private sessions: Map<string, SessionState> = new Map();
  private renegotiationInProgress: Set<string> = new Set();

  // Simulation parameters
  private badMacProbability = 0.3; // 30% chance of Bad MAC during renegotiation
  private renegotiationDelay = 100; // ms

  constructor() {}

  /**
   * Encrypt a message
   */
  async encrypt(content: string, senderId: string, recipientId: string): Promise<EncryptedMessage> {
    const sessionKey = this.getSessionKey(senderId, recipientId);
    let session = this.sessions.get(sessionKey);

    if (!session) {
      session = this.createSession(sessionKey);
      this.sessions.set(sessionKey, session);
    }

    // Simulate encryption
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const ciphertext = this.simulateEncrypt(content, session.chainKey);
    const mac = this.generateMAC(ciphertext, session.chainKey);

    return {
      id: messageId,
      content: '', // Encrypted, content hidden
      timestamp: Date.now(),
      senderId,
      recipientId,
      encrypted: true,
      ciphertext,
      ephemeralKey: session.chainKey,
      mac,
    };
  }

  /**
   * Decrypt a message - may throw Bad MAC error during renegotiation
   */
  async decrypt(message: EncryptedMessage): Promise<DecryptedMessage> {
    const sessionKey = this.getSessionKey(message.senderId, message.recipientId);
    let session = this.sessions.get(sessionKey);

    if (!session) {
      throw this.createError('SESSION_EXPIRED', message.id, false);
    }

    // Check if renegotiation is in progress
    if (this.renegotiationInProgress.has(sessionKey)) {
      // Simulate Bad MAC error during renegotiation
      if (Math.random() < this.badMacProbability) {
        throw this.createError('BAD_MAC', message.id, true);
      }
    }

    // Verify MAC
    const expectedMAC = this.generateMAC(message.ciphertext, message.ephemeralKey);
    if (expectedMAC !== message.mac) {
      throw this.createError('BAD_MAC', message.id, true);
    }

    // Decrypt
    const content = this.simulateDecrypt(message.ciphertext, message.ephemeralKey);

    return {
      id: message.id,
      content,
      timestamp: message.timestamp,
      senderId: message.senderId,
      recipientId: message.recipientId,
      encrypted: false,
      decryptionAttempts: 1,
      wasRetried: false,
    };
  }

  /**
   * Trigger session renegotiation (simulates WhatsApp session key rotation)
   */
  async renegotiateSession(senderId: string, recipientId: string): Promise<void> {
    const sessionKey = this.getSessionKey(senderId, recipientId);

    console.log(`🔄 Starting session renegotiation for ${sessionKey}`);
    this.renegotiationInProgress.add(sessionKey);

    // Simulate renegotiation delay
    await new Promise(resolve => setTimeout(resolve, this.renegotiationDelay));

    const session = this.sessions.get(sessionKey);
    if (session) {
      // Rotate session keys
      session.chainKey = this.rotateKey(session.chainKey);
      session.lastRenegotiation = Date.now();
      session.pendingPreKey = false;
    }

    this.renegotiationInProgress.delete(sessionKey);
    console.log(`✅ Session renegotiation complete for ${sessionKey}`);
  }

  /**
   * Check if session is currently renegotiating
   */
  isRenegotiating(senderId: string, recipientId: string): boolean {
    const sessionKey = this.getSessionKey(senderId, recipientId);
    return this.renegotiationInProgress.has(sessionKey);
  }

  /**
   * Create error object
   */
  private createError(
    type: EncryptionError['type'],
    messageId: string,
    recoverable: boolean
  ): EncryptionError {
    return {
      type,
      messageId,
      timestamp: Date.now(),
      recoverable,
    };
  }

  /**
   * Generate session key
   */
  private getSessionKey(senderId: string, recipientId: string): string {
    return [senderId, recipientId].sort().join(':');
  }

  /**
   * Create new session
   */
  private createSession(sessionId: string): SessionState {
    return {
      sessionId,
      chainKey: this.generateKey(),
      messageKeys: new Map(),
      pendingPreKey: false,
    };
  }

  /**
   * Simulate encryption
   */
  private simulateEncrypt(content: string, key: string): string {
    return Buffer.from(content).toString('base64') + '_' + key.slice(0, 8);
  }

  /**
   * Simulate decryption
   */
  private simulateDecrypt(ciphertext: string, key: string): string {
    const parts = ciphertext.split('_');
    return Buffer.from(parts[0], 'base64').toString('utf-8');
  }

  /**
   * Generate MAC
   */
  private generateMAC(ciphertext: string, key: string): string {
    return Buffer.from(ciphertext + key).toString('base64').slice(0, 16);
  }

  /**
   * Generate random key
   */
  private generateKey(): string {
    return Math.random().toString(36).substr(2, 16);
  }

  /**
   * Rotate key
   */
  private rotateKey(oldKey: string): string {
    return this.generateKey();
  }

  /**
   * Get session info
   */
  getSessionInfo(senderId: string, recipientId: string) {
    const sessionKey = this.getSessionKey(senderId, recipientId);
    const session = this.sessions.get(sessionKey);
    return {
      exists: !!session,
      isRenegotiating: this.renegotiationInProgress.has(sessionKey),
      session,
    };
  }
}
