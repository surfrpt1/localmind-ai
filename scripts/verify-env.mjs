#!/usr/bin/env node
import { execSync } from 'node:child_process';
import process from 'node:process';

function check(label, cmd) {
  try {
    const out = execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim().split('\n')[0];
    console.log(`[OK]   ${label}: ${out}`);
    return true;
  } catch {
    console.log(`[MISS] ${label}: not found`);
    return false;
  }
}

console.log('LocalMind AI — Environment Check\n');
check('Node.js', 'node -v');
check('npm', 'npm -v');
check('Java (JDK 17)', 'java -version 2>&1');
check('ADB (Android Platform Tools)', 'adb version');
console.log(`[INFO] ANDROID_HOME=${process.env.ANDROID_HOME || '(unset)'}`);
console.log(`[INFO] JAVA_HOME=${process.env.JAVA_HOME || '(unset)'}`);
if (process.platform === 'darwin') {
  check('Xcode', 'xcodebuild -version');
  check('CocoaPods', 'pod --version');
} else {
  console.log('[INFO] Non-macOS host detected: use Android Studio locally and GitHub Actions macOS runners for iOS validation.');
}
