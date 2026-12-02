// node scripts/hash-password.mjs 'my password'  ->  prints PW_SALT and PW_HASH (the password itself is never stored)
import crypto from 'node:crypto';
const pw = process.argv[2];
if (!pw) { console.error("Usage: node scripts/hash-password.mjs 'my password'"); process.exit(1); }
const salt = crypto.randomBytes(16);
console.log('PW_SALT=' + salt.toString('hex'));
console.log('PW_HASH=' + crypto.scryptSync(pw, salt, 32).toString('hex'));
console.log('SESSION_SECRET=' + crypto.randomBytes(32).toString('hex'));
