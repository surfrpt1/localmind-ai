# LocalMind AI — Windows Release APK Builder
$ErrorActionPreference = "Stop"

if (-not $env:ANDROID_HOME) { throw "ANDROID_HOME is not set." }
if (-not $env:JAVA_HOME) { throw "JAVA_HOME is not set." }
if (-not $env:LOCALMIND_UPLOAD_STORE_FILE) {
    Write-Warning "LOCALMIND_UPLOAD_STORE_FILE not set; Gradle will fall back to debug keystore."
}

Push-Location "$PSScriptRoot\..\android"
try {
    .\gradlew.bat assembleRelease
    $apkPath = Resolve-Path "app\build\outputs\apk\release\app-release.apk"
    Write-Host "Release APK built successfully: $apkPath" -ForegroundColor Green
} finally {
    Pop-Location
}
