// Makes fresh secrets for the hosted server and writes them to
// server/config/hosting-secrets.txt (gitignored, never commit it).
// Copy each line's value into the matching environment variable on the host.
//
//   node server/scripts/make-secrets.cjs
//
// Running it again makes new secrets; anyone signed in would have to sign in
// again once the host uses them.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, '..', 'config', 'hosting-secrets.txt');
if (fs.existsSync(out) && !process.argv.includes('--force')) {
    console.log('hosting-secrets.txt already exists. Use --force to replace it.');
    process.exit(0);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const oneLine = (pem) => pem.trim().replace(/\r?\n/g, '\\n');

const lines = [
    '# Secrets for the hosted Voidly server. Keep private; do not commit.',
    '# Paste each value (everything after the first "=") into the host\'s environment variables.',
    '',
    `APP_API_SECRET=${crypto.randomBytes(32).toString('hex')}`,
    `JWT_PRIVATE_KEY=${oneLine(privateKey)}`,
    `JWT_PUBLIC_KEY=${oneLine(publicKey)}`,
    '',
];
fs.writeFileSync(out, lines.join('\n'), { mode: 0o600 });
console.log('Wrote', out);
