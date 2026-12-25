// Copies one value from server/config/hosting-secrets.txt to the clipboard
// (without printing it), ready to paste into the host's environment settings.
//
//   node server/scripts/copy-secret.cjs JWT_PRIVATE_KEY
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const name = process.argv[2];
const file = path.join(__dirname, '..', 'config', 'hosting-secrets.txt');
if (!name) {
    console.log('Which one? e.g. node server/scripts/copy-secret.cjs JWT_PRIVATE_KEY');
    process.exit(1);
}
const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(name + '='));
if (!line) {
    console.log(`No ${name} in hosting-secrets.txt`);
    process.exit(1);
}
const value = line.slice(name.length + 1).trim();
const copy = process.platform === 'win32' ? 'clip' : process.platform === 'darwin' ? 'pbcopy' : 'xclip -selection clipboard';
execSync(copy, { input: value });
console.log(`Copied ${name} to the clipboard (${value.length} characters). Paste it into the host now.`);
