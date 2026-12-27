# Windows Development & Android Build Guide

LocalMind AI is engineered so day-to-day development, TypeScript verification, Jest testing, and Android APK builds run natively on Windows 10/11 without requiring a Mac.

## 1. Prerequisites on Windows

1. **Node.js 22.13+**: Install via `nvm-windows` or the official LTS installer (matches `.nvmrc`).
2. **JDK 17 (Eclipse Temurin)**: Install OpenJDK 17 and set `JAVA_HOME`, e.g.:
   `C:\Program Files\Eclipse Adoptium\jdk-17.0.14.7-hotspot`
3. **Android Studio**: Install Android Studio and open **SDK Manager**:
   - **SDK Platforms**: Android 16 (API 36)
   - **SDK Tools**:
     - Android SDK Build-Tools `36.0.0`
     - NDK (Side by side) `27.1.12297006`
     - Android SDK Command-line Tools (latest)
     - Android SDK Platform-Tools (`adb`)
4. **Environment Variables** (System Properties → Environment Variables):
   - `ANDROID_HOME` = `%LOCALAPPDATA%\Android\Sdk`
   - Add `%ANDROID_HOME%\platform-tools` and `%JAVA_HOME%\bin` to `Path`.

## 2. Install Dependencies & Verify

```powershell
git clone https://github.com/localmind-ai/localmind-ai.git
cd localmind-ai
npm install
npm run verify:env
npm run typecheck
npm test
```

## 3. Generate a Debug APK

```powershell
.\scripts\build-android-debug.ps1
```

Output: `android\app\build\outputs\apk\debug\app-debug.apk`

Install onto a USB-connected ARM64 Android phone:
```powershell
adb install -r android\app\build\outputs\apk\debug\app-debug.apk
```

## 4. Generate a Signed Release APK

1. Create a release keystore once (keep it out of git):
   ```powershell
   keytool -genkeypair -v -storetype PKCS12 -keystore localmind-release.keystore -alias localmind -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Set signing environment variables and run the release script:
   ```powershell
   $env:LOCALMIND_UPLOAD_STORE_FILE = "C:\path\to\localmind-release.keystore"
   $env:LOCALMIND_UPLOAD_STORE_PASSWORD = "your-store-password"
   $env:LOCALMIND_UPLOAD_KEY_ALIAS = "localmind"
   $env:LOCALMIND_UPLOAD_KEY_PASSWORD = "your-key-password"
   .\scripts\build-android-release.ps1
   ```
Output: `android\app\build\outputs\apk\release\app-release.apk` (ARM64-only, R8 minified, `com.rnllama.**` preserved via `proguard-rules.pro`).
