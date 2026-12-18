$ErrorActionPreference = 'Stop'

$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BuildDir = Join-Path $ProjectDir 'build'
$DistDir = Join-Path $ProjectDir 'dist'
$SrcRes = Join-Path $ProjectDir 'src\main\res'
$SrcJava = Join-Path $ProjectDir 'src\main\java'
$Manifest = Join-Path $ProjectDir 'src\main\AndroidManifest.xml'
$Keystore = Join-Path $ProjectDir 'ridendine-customer.jks'
$OutApk = Join-Path $DistDir 'RideNDine-Customer.apk'

# Locate JDK
$JdkCandidates = @(
    $env:JAVA_HOME,
    'C:\Users\assoc\.jdks\jdk-25.0.4+7',
    'D:\Projects\RIDENDINE\ridendine-marketplace\.local-tools\jdk-17.0.21.1+2'
) | Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\javac.exe')) }

if ($JdkCandidates.Count -eq 0) {
    throw 'JDK not found. Set JAVA_HOME to a valid JDK 17+.'
}
$JavaHome = $JdkCandidates[0]
$Javac = Join-Path $JavaHome 'bin\javac.exe'
$Keytool = Join-Path $JavaHome 'bin\keytool.exe'
$env:JAVA_HOME = $JavaHome

# Locate Android SDK
$SdkRoot = if ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$PlatformDir = Get-ChildItem (Join-Path $SdkRoot 'platforms') -Directory | Sort-Object Name -Descending | Select-Object -First 1
$BuildToolsDir = Get-ChildItem (Join-Path $SdkRoot 'build-tools') -Directory | Sort-Object Name -Descending | Select-Object -First 1

$AndroidJar = Join-Path $PlatformDir.FullName 'android.jar'
$Aapt2 = Join-Path $BuildToolsDir.FullName 'aapt2.exe'
$D8 = Join-Path $BuildToolsDir.FullName 'd8.bat'
$Zipalign = Join-Path $BuildToolsDir.FullName 'zipalign.exe'
$Apksigner = Join-Path $BuildToolsDir.FullName 'apksigner.bat'

Write-Host "Using JAVA_HOME: $JavaHome"
Write-Host "Using Android SDK: $SdkRoot ($($PlatformDir.Name) / $($BuildToolsDir.Name))"

if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $BuildDir, $DistDir, (Join-Path $BuildDir 'compiled_res'), (Join-Path $BuildDir 'gen'), (Join-Path $BuildDir 'classes'), (Join-Path $BuildDir 'dex') | Out-Null

Write-Host '[1/6] Compiling resources...'
& $Aapt2 compile --dir $SrcRes -o (Join-Path $BuildDir 'compiled_res\res.zip')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[2/6] Linking resources...'
$BaseApk = Join-Path $BuildDir 'base.apk'
& $Aapt2 link `
    -I $AndroidJar `
    --manifest $Manifest `
    --java (Join-Path $BuildDir 'gen') `
    -o $BaseApk `
    (Join-Path $BuildDir 'compiled_res\res.zip')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[3/6] Compiling Java...'
$JavaFiles = @(
    Get-ChildItem -Path $SrcJava -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName
    Get-ChildItem -Path (Join-Path $BuildDir 'gen') -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName
)
& $Javac --release 11 -classpath $AndroidJar -d (Join-Path $BuildDir 'classes') $JavaFiles
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[4/6] Dexing with d8...'
$ClassFiles = Get-ChildItem -Path (Join-Path $BuildDir 'classes') -Recurse -Filter '*.class' | Select-Object -ExpandProperty FullName
& $D8 --lib $AndroidJar --min-api 24 --output (Join-Path $BuildDir 'dex') $ClassFiles
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[5/6] Packaging and aligning APK...'
$UnalignedApk = Join-Path $BuildDir 'unaligned.apk'
Copy-Item $BaseApk $UnalignedApk
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Zip = [System.IO.Compression.ZipFile]::Open($UnalignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip, (Join-Path $BuildDir 'dex\classes.dex'), 'classes.dex') | Out-Null
} finally {
    $Zip.Dispose()
}

$AlignedApk = Join-Path $BuildDir 'aligned.apk'
& $Zipalign -f 4 $UnalignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[6/6] Signing APK...'
if (-not (Test-Path $Keystore)) {
    & $Keytool -genkeypair -v -keystore $Keystore -storepass ridendine2026 -keypass ridendine2026 -alias ridendinecustomer -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=RideNDine Customer, OU=Marketplace, O=RideNDine, L=Hamilton, ST=ON, C=CA'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

& $Apksigner sign --ks $Keystore --ks-pass pass:ridendine2026 --key-pass pass:ridendine2026 --ks-key-alias ridendinecustomer --out $OutApk $AlignedApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& $Apksigner verify $OutApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$SizeKb = [Math]::Round((Get-Item $OutApk).Length / 1KB, 1)
Write-Host "SUCCESS: Built signed APK at $OutApk ($SizeKb KB)"
