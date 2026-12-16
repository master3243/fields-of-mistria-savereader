param([switch]$UseExistingWebBuild)

$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$website = Join-Path $project 'dist\savereader\browser'
$output = Join-Path $project 'dist\desktop'
$sdkVersion = '1.0.4402.50'
$sdkHash = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$sdkCache = Join-Path $project 'dist\desktop-sdk'
$sdkPackage = Join-Path $sdkCache "webview2-$sdkVersion.nupkg"
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw 'The Windows x64 .NET Framework compiler could not be found.'
}
if (!$UseExistingWebBuild) {
    Push-Location $project
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'The shared website build failed.' }
    } finally {
        Pop-Location
    }
}
foreach ($name in 'index.html', 'catalog.json', 'chest.png') {
    if (!(Test-Path -LiteralPath (Join-Path $website $name) -PathType Leaf)) {
        throw "Missing $name in the shared website build."
    }
}

New-Item -ItemType Directory -Force -Path $sdkCache, $output | Out-Null
if (!(Test-Path -LiteralPath $sdkPackage)) {
    $sdkUrl = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
    Invoke-WebRequest -Uri $sdkUrl -OutFile $sdkPackage
}
if ((Get-FileHash -LiteralPath $sdkPackage -Algorithm SHA256).Hash -ne $sdkHash) {
    throw "The WebView2 SDK checksum did not match. Remove the cached package and build again: $sdkPackage"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem, System.Drawing
$staging = Join-Path $output ('build-' + [guid]::NewGuid().ToString('N'))
$runtime = Join-Path $staging 'payload\runtime'
$site = Join-Path $staging 'payload\site'
New-Item -ItemType Directory -Path $runtime, $site | Out-Null
try {
    foreach ($asset in Get-ChildItem -LiteralPath $website -Force) {
        Copy-Item -LiteralPath $asset.FullName -Destination $site -Recurse -Force
    }

    $sdk = [IO.Compression.ZipFile]::OpenRead($sdkPackage)
    try {
        foreach ($member in @(
            'lib/net462/Microsoft.Web.WebView2.Core.dll',
            'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
            'runtimes/win-x64/native/WebView2Loader.dll'
        )) {
            $entry = $sdk.GetEntry($member)
            if ($null -eq $entry) { throw "Missing SDK file $member." }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $runtime $entry.Name))
        }
        foreach ($notice in $sdk.Entries | Where-Object { $_.Name -match '^(LICENSE|NOTICE)' }) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($notice, (Join-Path $runtime $notice.Name), $true)
        }
    } finally {
        $sdk.Dispose()
    }

    $iconPath = Join-Path $staging 'viewer.ico'
    $bitmap = [Drawing.Bitmap]::new((Join-Path $website 'chest.png'))
    $windowIcon = [Drawing.Icon]::FromHandle($bitmap.GetHicon())
    try {
        $stream = [IO.File]::Create($iconPath)
        try { $windowIcon.Save($stream) } finally { $stream.Dispose() }
    } finally {
        $windowIcon.Dispose()
        $bitmap.Dispose()
    }

    $bundle = Join-Path $staging 'mistria-desktop.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $staging 'payload'), $bundle)
    $builtExe = Join-Path $staging 'Mistria_Chest_Viewer.exe'
    $compileArgs = @(
        '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
        '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
        '/reference:System.Web.Extensions.dll', '/reference:System.IO.Compression.dll',
        '/reference:System.IO.Compression.FileSystem.dll',
        "/reference:$runtime\Microsoft.Web.WebView2.Core.dll",
        "/reference:$runtime\Microsoft.Web.WebView2.WinForms.dll",
        "/win32icon:$iconPath", "/resource:$bundle,mistria-desktop.zip", "/out:$builtExe",
        (Join-Path $project 'desktop\Program.cs'), (Join-Path $project 'desktop\ViewerForm.cs')
    )
    & $compiler @compileArgs
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile the Windows launcher.' }

    $deliverable = Join-Path $output 'Mistria_Chest_Viewer.exe'
    Copy-Item -LiteralPath $builtExe -Destination $deliverable -Force
    Write-Host "Built $deliverable"
} finally {
    $verifiedStaging = (Resolve-Path -LiteralPath $staging).Path
    $verifiedOutput = (Resolve-Path -LiteralPath $output).Path
    if ((Split-Path -Path $verifiedStaging -Parent) -ne $verifiedOutput) {
        throw 'The temporary build directory is outside the desktop output folder.'
    }
    Remove-Item -LiteralPath $verifiedStaging -Recurse -Force
}
