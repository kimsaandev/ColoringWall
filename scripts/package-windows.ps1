#Requires -Version 5.1
# Run npm ci first. To build offline, pass -NodeArchive with the official ZIP.
[CmdletBinding()]
param([string]$NodeArchive)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$version = '24.24.0'
$runtime = "node-v$version-win-x64"
# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
$sha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$name = 'ColoringWall-win-x64.zip'
$id = [guid]::NewGuid().ToString('N')
$stage = Join-Path $dist "build-$id"
$app = Join-Path $stage 'ColoringWall'
$archive = Join-Path $stage $name

# Only ship known assets, never a working directory, local settings or custom artwork.
$files = @(
    'Start.cmd', 'LICENSE', 'README.md', 'README.ko.md', 'THIRD_PARTY_NOTICES.md',
    'docs/coloring-wall-demo.gif',
    'public/index.html', 'public/style.css', 'public/app.js', 'public/paint.js',
    'public/artwork.svg', 'public/mark.svg', 'public/rounded.woff2',
    'licenses/Dijkstra.txt', 'licenses/Nunito.txt', 'licenses/pngjs.txt',
    'licenses/QRCode.txt', 'licenses/WebSocket.txt'
)
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules/.bin/esbuild.cmd'))) {
    throw 'Run npm ci in the source directory before building the portable release.'
}
New-Item -ItemType Directory -Path $dist -Force | Out-Null
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    foreach ($folder in 'docs', 'licenses', 'public', 'runtime') {
        New-Item -ItemType Directory -Path (Join-Path $app $folder) -Force | Out-Null
    }
    foreach ($file in $files) {
        Copy-Item -LiteralPath (Join-Path $root $file) -Destination (Join-Path $app $file)
    }
    if (-not $NodeArchive) {
        $NodeArchive = Join-Path $stage "$runtime.zip"
        Invoke-WebRequest -Uri "https://nodejs.org/dist/v$version/$runtime.zip" `
            -OutFile $NodeArchive -UseBasicParsing
    }
    $zipPath = (Resolve-Path -LiteralPath $NodeArchive).ProviderPath
    if ((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash -ne $sha256) {
        throw "Unexpected SHA-256 for $runtime.zip"
    }

    # Extract only the official runtime and its complete license and third-party notices.
    $nodeZip = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $exe = Join-Path $app 'runtime/node.exe'
        $license = Join-Path $app 'runtime/LICENSE.txt'
        [IO.Compression.ZipFileExtensions]::ExtractToFile($nodeZip.GetEntry("$runtime/node.exe"), $exe)
        [IO.Compression.ZipFileExtensions]::ExtractToFile($nodeZip.GetEntry("$runtime/LICENSE"), $license)
    } finally {
        $nodeZip.Dispose()
    }

    Push-Location -LiteralPath $root
    try {
        $server = Join-Path $app 'server.cjs'
        & .\node_modules\.bin\esbuild.cmd server.js --bundle --platform=node --format=cjs `
            --target=node24 --minify --legal-comments=inline "--outfile=$server"
        if ($LASTEXITCODE -ne 0) { throw 'Server bundling failed' }
        & $exe --check $server
        if ($LASTEXITCODE -ne 0) { throw 'The bundled server failed its syntax check' }
    } finally {
        Pop-Location
    }

    [IO.Compression.ZipFile]::CreateFromDirectory(
        $app, $archive, [IO.Compression.CompressionLevel]::Optimal, $true
    )
    $output = Join-Path $dist $name
    Copy-Item -LiteralPath $archive -Destination $output -Force
    Get-FileHash -LiteralPath $output -Algorithm SHA256
} finally {
    $resolved = (Resolve-Path -LiteralPath $stage).ProviderPath
    if ($resolved -eq (Join-Path $dist "build-$id") -and $id -match '^[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
