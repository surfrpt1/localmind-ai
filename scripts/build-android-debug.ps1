# LocalMind AI — Windows Debug APK Builder
$ErrorActionPreference = "Stop"

Write-Host "Checking Android SDK / JAVA_HOME..." -ForegroundColor Cyan
if (-not $env:ANDROID_HOME) {
    throw "ANDROID_HOME is not set. Configure Android SDK path first (see docs/WINDOWS_DEVELOPMENT.md)."
}
if (-not $env:JAVA_HOME) {
    throw "JAVA_HOME is not set. Install JDK 17 (Temurin) and set JAVA_HOME."
}

Push-Location "$PSScriptRoot\..\android"
try {
    .\gradlew.bat assembleDebug
    $apkPath = Resolve-Path "app\build\outputs\apk\debug\app-debug.apk"
    Write-Host "Debug APK built successfully: $apkPath" -ForegroundColor Green
} finally {
    Pop-Location
}
