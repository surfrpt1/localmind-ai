import fs from 'fs';
import path from 'path';

const targetPath = path.resolve(
  process.cwd(),
  'node_modules/react-native-fs/RNFSManager.m',
);

if (!fs.existsSync(targetPath)) {
  console.log('[patch-rnfs-ios] Skipping: react-native-fs/RNFSManager.m not found.');
  process.exit(0);
}

const original = fs.readFileSync(targetPath, 'utf8');
let patched = original;

// React Native 0.89 New Architecture Objective-C interop rejects NSInteger / NSInteger *
// arguments. Replace them with `double` in read: and write: while keeping safe native casts.
const replacements = [
  {
    from: 'position:(NSInteger)position',
    to: 'position:(double)position',
  },
  {
    from: '[fH seekToFileOffset:position];',
    to: '[fH seekToFileOffset:(unsigned long long)position];',
  },
  {
    from: 'length: (NSInteger *)length',
    to: 'length: (double)length',
  },
  {
    from: 'position: (NSInteger *)position',
    to: 'position: (double)position',
  },
  {
    from: '[file seekToFileOffset: (int)position];',
    to: '[file seekToFileOffset: position > 0 ? (unsigned long long)position : 0];',
  },
  {
    from: 'if ((int)length > 0) {\n        content = [file readDataOfLength: (int)length];',
    to: 'if (length > 0) {\n        content = [file readDataOfLength: (NSUInteger)length];',
  },
];

let changed = 0;
for (const { from, to } of replacements) {
  if (patched.includes(from)) {
    patched = patched.replace(from, to);
    changed += 1;
  }
}

if (changed === 0) {
  console.log('[patch-rnfs-ios] Already patched (no changes needed).');
  process.exit(0);
}

fs.writeFileSync(targetPath, patched, 'utf8');
console.log(`[patch-rnfs-ios] Applied ${changed} Objective-C interop patch(es) to RNFSManager.m.`);
