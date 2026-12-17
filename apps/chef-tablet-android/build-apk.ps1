param(
  [string]$SdkRoot = "$env:LOCALAPPDATA\Android\Sdk",
  [string]$BuildToolsVersion = "35.0.0",
  [string]$PlatformVersion = "android-36"
)

$ErrorActionPreference = "Stop"

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BuildDir = Join-Path $ProjectDir "build"
$ResFlatDir = Join-Path $BuildDir "res-flat"
$GenDir = Join-Path $BuildDir "gen"
$ClassesDir = Join-Path $BuildDir "classes"
$DexDir = Join-Path $BuildDir "dex"
$OutDir = Join-Path $ProjectDir "dist"

$BuildTools = Join-Path $SdkRoot "build-tools\$BuildToolsVersion"
$AndroidJar = Join-Path $SdkRoot "platforms\$PlatformVersion\android.jar"

$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"

# Locate JDK
$JavaHome = $env:JAVA_HOME
if (-not $JavaHome -or -not (Test-Path (Join-Path $JavaHome "bin\javac.exe"))) {
  $LocalTools = Join-Path $ProjectDir "..\..\.local-tools"
  $jdk = Get-ChildItem -Path $LocalTools,"C:\Program Files\Microsoft","C:\Program Files\Java","C:\Program Files\Eclipse Adoptium" -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName "bin\javac.exe") } |
    Sort-Object Name -Descending |
    Select-Object -First 1
  if ($jdk) {
    $JavaHome = $jdk.FullName
  }
}
if (-not $JavaHome) {
  throw "JDK not found. Install OpenJDK 17+ or set JAVA_HOME."
}

$env:JAVA_HOME = $JavaHome
$env:PATH = "$(Join-Path $JavaHome 'bin');$env:PATH"
$Javac = Join-Path $JavaHome "bin\javac.exe"
$Keytool = Join-Path $JavaHome "bin\keytool.exe"

Write-Host "Using JAVA_HOME: $JavaHome"
Write-Host "Using Android SDK: $SdkRoot ($PlatformVersion / $BuildToolsVersion)"

# Clean build directory
if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $ResFlatDir, $GenDir, $ClassesDir, $DexDir, $OutDir | Out-Null

# Ensure launcher icon exists from chef-admin logo
$IconTargetDir = Join-Path $ProjectDir "src\main\res\mipmap-xxhdpi"
$IconTarget = Join-Path $IconTargetDir "ic_launcher.png"
if (-not (Test-Path $IconTarget)) {
  $SourceLogo = Join-Path $ProjectDir "..\chef-admin\public\logo-icon.png"
  if (Test-Path $SourceLogo) {
    New-Item -ItemType Directory -Force -Path $IconTargetDir | Out-Null
    Copy-Item $SourceLogo $IconTarget
  }
}

# 1. Compile resources with aapt2
Write-Host "[1/6] Compiling resources..."
& $Aapt2 compile --dir (Join-Path $ProjectDir "src\main\res") -o (Join-Path $BuildDir "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

# 2. Link resources and generate R.java + base APK
Write-Host "[2/6] Linking resources..."
$BaseApk = Join-Path $BuildDir "base.apk"
& $Aapt2 link `
  -I $AndroidJar `
  --manifest (Join-Path $ProjectDir "src\main\AndroidManifest.xml") `
  --java $GenDir `
  -o $BaseApk `
  (Join-Path $BuildDir "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

# 3. Compile Java sources
Write-Host "[3/6] Compiling Java..."
$JavaFiles = @(
  Get-ChildItem -Path (Join-Path $ProjectDir "src\main\java") -Recurse -Filter "*.java"
  Get-ChildItem -Path $GenDir -Recurse -Filter "*.java"
) | ForEach-Object { $_.FullName }

& $Javac --release 11 -classpath $AndroidJar -d $ClassesDir @JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

# 4. Convert .class to classes.dex with d8
Write-Host "[4/6] Dexing with d8..."
$ClassFiles = Get-ChildItem -Path $ClassesDir -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
& $D8 --min-api 24 --lib $AndroidJar --output $DexDir @ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# 5. Package classes.dex into APK and zipalign
Write-Host "[5/6] Packaging and aligning APK..."
$UnalignedApk = Join-Path $BuildDir "unaligned.apk"
Copy-Item $BaseApk $UnalignedApk

# Use jar to add classes.dex at root of APK
$JarExe = Join-Path $JavaHome "bin\jar.exe"
Push-Location $DexDir
& $JarExe uf $UnalignedApk classes.dex
$jarExit = $LASTEXITCODE
Pop-Location
if ($jarExit -ne 0) { throw "jar uf classes.dex failed" }

$AlignedApk = Join-Path $BuildDir "aligned.apk"
& $ZipAlign -f -p 4 $UnalignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

# 6. Sign APK with local RideNDine kitchen keystore
Write-Host "[6/6] Signing APK..."
$KeystorePath = Join-Path $ProjectDir "ridendine-chef-debug.jks"
if (-not (Test-Path $KeystorePath)) {
  & $Keytool -genkeypair `
    -keystore $KeystorePath `
    -storepass ridendine123 `
    -keypass ridendine123 `
    -alias ridendinechef `
    -keyalg RSA `
    -keysize 2048 `
    -validity 10000 `
    -dname "CN=RideNDine Chef, OU=Kitchen, O=RideNDine, L=Hamilton, ST=ON, C=CA"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

$FinalApk = Join-Path $OutDir "RideNDine-Chef.apk"
& $ApkSigner sign `
  --ks $KeystorePath `
  --ks-pass pass:ridendine123 `
  --key-pass pass:ridendine123 `
  --ks-key-alias ridendinechef `
  --out $FinalApk `
  $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

& $ApkSigner verify $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$sizeKb = [Math]::Round((Get-Item $FinalApk).Length / 1KB, 1)
Write-Host "SUCCESS: Built signed APK at $FinalApk ($sizeKb KB)"
