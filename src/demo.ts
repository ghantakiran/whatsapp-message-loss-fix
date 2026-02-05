/**
 * Demo: WhatsApp Message Loss Fix
 *
 * Demonstrates the fix for message loss during encryption renegotiation
 */

import { DedupeCache } from './dedupeCache.js';
import { EncryptionHandler } from './encryptionHandler.js';
import { MessageHandler } from './messageHandler.js';
import { EncryptedMessage } from './types.js';

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

function log(color: keyof typeof colors, message: string) {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Scenario 1: Demonstrate the BROKEN implementation
 */
async function demonstrateBrokenImplementation() {
  log('bright', '\n' + '='.repeat(80));
  log('bright', '❌ SCENARIO 1: BROKEN IMPLEMENTATION (Message Loss)');
  log('bright', '='.repeat(80) + '\n');

  const dedupeCache = new DedupeCache();
  const encryptionHandler = new EncryptionHandler();
  const messageHandler = new MessageHandler(dedupeCache, encryptionHandler);

  const senderId = 'alice';
  const recipientId = 'bob';

  // Step 1: User sends message #2
  log('blue', '📤 Step 1: Alice sends message #2');
  const message = await encryptionHandler.encrypt('Hello Bob!', senderId, recipientId);
  console.log(`   Message ID: ${message.id}\n`);

  // Step 2: Start processing with BROKEN implementation
  log('yellow', '⚙️  Step 2: Baileys tries to decrypt with BROKEN implementation');

  // Start renegotiation in background
  log('cyan', '🔄 Step 3: Session renegotiation triggered (simulating background process)');
  const renegotiationPromise = encryptionHandler.renegotiateSession(senderId, recipientId);

  await sleep(50); // Let renegotiation start

  // Try to process message
  log('yellow', '⚙️  Step 4: Attempting to decrypt message #2...');
  const result = await messageHandler.processMessageBroken(message);

  if (!result) {
    log('red', '❌ Step 5: Bad MAC error occurred - message marked as "seen" in dedupe cache');
    log('red', '❌ Step 6: Message is LOST - cannot retry because dedupe cache blocks it\n');
  }

  await renegotiationPromise;

  // Try to send message #2 again after renegotiation
  log('blue', '📤 Step 7: WhatsApp retries sending message #2 after session fix');
  const result2 = await messageHandler.processMessageBroken(message);

  if (!result2) {
    log('red', '❌ Step 8: Dedupe cache sees it as duplicate → skips it');
    log('red', '💔 RESULT: Message #2 lost forever!\n');
  }

  // Stats
  log('magenta', '📊 Final Statistics (Broken):');
  console.log('   Dedupe cache:', dedupeCache.getStats());
  console.log('   Retry queue:', messageHandler.getRetryQueueStats());
  console.log('');
}

/**
 * Scenario 2: Demonstrate the FIXED implementation
 */
async function demonstrateFixedImplementation() {
  log('bright', '\n' + '='.repeat(80));
  log('bright', '✅ SCENARIO 2: FIXED IMPLEMENTATION (Message Preserved)');
  log('bright', '='.repeat(80) + '\n');

  const dedupeCache = new DedupeCache();
  const encryptionHandler = new EncryptionHandler();
  const messageHandler = new MessageHandler(dedupeCache, encryptionHandler);

  const senderId = 'alice';
  const recipientId = 'bob';

  // Step 1: User sends message #2
  log('blue', '📤 Step 1: Alice sends message #2');
  const message = await encryptionHandler.encrypt('Hello Bob!', senderId, recipientId);
  console.log(`   Message ID: ${message.id}\n`);

  // Step 2: Start processing with FIXED implementation
  log('yellow', '⚙️  Step 2: Baileys tries to decrypt with FIXED implementation');

  // Start renegotiation in background
  log('cyan', '🔄 Step 3: Session renegotiation triggered (simulating background process)');
  const renegotiationPromise = encryptionHandler.renegotiateSession(senderId, recipientId);

  await sleep(50); // Let renegotiation start

  // Try to process message
  log('yellow', '⚙️  Step 4: Attempting to decrypt message #2...');
  let result = await messageHandler.processMessageFixed(message);

  if (!result) {
    log('yellow', '⚠️  Step 5: Bad MAC error occurred - but message is STORED in dedupe cache');
    log('cyan', '💾 Step 6: Message added to retry queue (not lost!)\n');
  }

  await renegotiationPromise;

  // The retry happens automatically in the fixed implementation
  log('green', '✅ Step 7: Session fixed, retry queue processes message #2');

  // Simulate WhatsApp retry
  log('blue', '📤 Step 8: Processing retry from queue...');
  result = await messageHandler.processMessageFixed(message);

  if (result) {
    log('green', '✅ SUCCESS: Message decrypted successfully!');
    log('green', `📨 Content: "${result.content}"`);
    log('green', `🔄 Was retried: ${result.wasRetried}`);
    log('green', `🔢 Decryption attempts: ${result.decryptionAttempts}\n`);
  }

  // Stats
  log('magenta', '📊 Final Statistics (Fixed):');
  console.log('   Dedupe cache:', dedupeCache.getStats());
  console.log('   Retry queue:', messageHandler.getRetryQueueStats());
  console.log('');
}

/**
 * Scenario 3: Multiple messages during renegotiation
 */
async function demonstrateMultipleMessages() {
  log('bright', '\n' + '='.repeat(80));
  log('bright', '🔥 SCENARIO 3: MULTIPLE MESSAGES DURING RENEGOTIATION');
  log('bright', '='.repeat(80) + '\n');

  const dedupeCache = new DedupeCache();
  const encryptionHandler = new EncryptionHandler();
  const messageHandler = new MessageHandler(dedupeCache, encryptionHandler);

  const senderId = 'alice';
  const recipientId = 'bob';

  // Create multiple messages
  log('blue', '📤 Creating 5 messages from Alice to Bob...\n');
  const messages: EncryptedMessage[] = [];
  for (let i = 1; i <= 5; i++) {
    const msg = await encryptionHandler.encrypt(`Message ${i}`, senderId, recipientId);
    messages.push(msg);
    await sleep(10);
  }

  // Start renegotiation
  log('cyan', '🔄 Starting session renegotiation...\n');
  const renegotiationPromise = encryptionHandler.renegotiateSession(senderId, recipientId);

  await sleep(50);

  // Process all messages with FIXED implementation
  log('yellow', '⚙️  Processing all messages during renegotiation...\n');
  const results: Array<any> = [];

  for (let i = 0; i < messages.length; i++) {
    const result = await messageHandler.processMessageFixed(messages[i]);
    results.push(result);
    await sleep(20);
  }

  await renegotiationPromise;

  // Retry failed messages
  log('green', '\n✅ Session fixed, processing retry queue...\n');
  for (let i = 0; i < messages.length; i++) {
    if (!results[i]) {
      results[i] = await messageHandler.processMessageFixed(messages[i]);
    }
  }

  // Summary
  log('magenta', '\n📊 RESULTS SUMMARY:');
  const successful = results.filter(r => r !== null).length;
  const failed = results.length - successful;

  console.log(`   Total messages: ${messages.length}`);
  console.log(`   ✅ Successfully decrypted: ${successful}`);
  console.log(`   ❌ Lost: ${failed}`);

  results.forEach((result, i) => {
    if (result) {
      console.log(
        `   Message ${i + 1}: ✅ "${result.content}" (attempts: ${result.decryptionAttempts}, retried: ${result.wasRetried})`
      );
    } else {
      console.log(`   Message ${i + 1}: ❌ Lost`);
    }
  });

  console.log('\n   Dedupe cache:', dedupeCache.getStats());
  console.log('   Retry queue:', messageHandler.getRetryQueueStats());
  console.log('');
}

/**
 * Main demo runner
 */
async function main() {
  log('bright', '\n' + '█'.repeat(80));
  log('bright', '█' + ' '.repeat(78) + '█');
  log('bright', '█  WhatsApp Message Loss Fix - Live Demo' + ' '.repeat(38) + '█');
  log('bright', '█  Fix for: Messages lost during encryption renegotiation' + ' '.repeat(21) + '█');
  log('bright', '█' + ' '.repeat(78) + '█');
  log('bright', '█'.repeat(80) + '\n');

  try {
    // Run all scenarios
    await demonstrateBrokenImplementation();
    await sleep(1000);

    await demonstrateFixedImplementation();
    await sleep(1000);

    await demonstrateMultipleMessages();

    log('bright', '\n' + '='.repeat(80));
    log('green', '✅ DEMO COMPLETE');
    log('bright', '='.repeat(80) + '\n');

    log('cyan', 'Key Takeaways:');
    console.log('1. Extract message AFTER dedupe check (line 593)');
    console.log('2. Store extracted message in dedupe cache');
    console.log('3. Use retry queue for Bad MAC errors');
    console.log('4. Messages can be retried even if marked as "seen"');
    console.log('5. No messages lost during session renegotiation!\n');
  } catch (error) {
    log('red', `\n❌ Error during demo: ${error}`);
    console.error(error);
    process.exit(1);
  }
}

// Run demo
main();
