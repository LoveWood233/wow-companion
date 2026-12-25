$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$root = Join-Path ([IO.Path]::GetTempPath()) ('wow retail addon ' + [guid]::NewGuid())
$installer = Join-Path $root 'Install-WoWCompanion.ps1'

function Assert-RejectedInstall([string]$Path, [string]$Message) {
    try {
        & $installer -AddOnsPath $Path -CheckOnly | Out-Null
    } catch {
        if ($_.Exception.Message -like $Message) { return }
        throw
    }
    throw "Expected check to reject $Path"
}

try {
    $fixture = New-Item -ItemType Directory -Path (Join-Path $root 'WoWMapCompanion') -Force
    Copy-Item -LiteralPath (Join-Path $source 'Install-WoWCompanion.ps1') -Destination $installer
    Get-ChildItem -LiteralPath (Join-Path $source 'WoWMapCompanion') -File | Copy-Item -Destination $fixture.FullName
    $addons = (New-Item -ItemType Directory -Path (Join-Path $root '_retail_\Interface\AddOns') -Force).FullName
    $target = Join-Path $addons 'WoWMapCompanion'
    & $installer -AddOnsPath $addons -CheckOnly | Out-Null
    if (Get-ChildItem -LiteralPath $addons) { throw 'CheckOnly wrote files' }
    foreach ($folder in 'AddOns', '_forever_\Interface\AddOns', '_camelot_\Interface\AddOns', '_classic_era_\Interface\AddOns') {
        $invalid = New-Item -ItemType Directory -Path (Join-Path $root $folder) -Force
        Assert-RejectedInstall $invalid.FullName 'Choose the retail *'
    }
    & $installer -AddOnsPath $addons | Out-Null
    foreach ($file in Get-Content -LiteralPath (Join-Path $target 'WoWMapCompanion.toc') -Encoding utf8) {
        if ($file -match '^[^#].*\.lua$' -and -not (Test-Path -LiteralPath (Join-Path $target $file) -PathType Leaf)) {
            throw "Missing installed module $file"
        }
    }
    $module = Join-Path $target 'Protocol.lua'
    Set-Content -LiteralPath $module -Value 'previous version'
    & $installer -AddOnsPath $addons | Out-Null
    $saved = Get-ChildItem -LiteralPath (Join-Path $root 'backups') -Filter 'Protocol.lua' -Recurse
    if (-not $saved -or (Get-Content -LiteralPath $saved.FullName -Raw).Trim() -ne 'previous version') {
        throw 'The previous version was not backed up'
    }
    $expected = (Get-FileHash -LiteralPath (Join-Path $fixture.FullName 'Protocol.lua')).Hash
    if ((Get-FileHash -LiteralPath $module).Hash -ne $expected) { throw 'Module was not updated' }
    Remove-Item -LiteralPath (Join-Path $fixture.FullName 'Protocol.lua')
    Assert-RejectedInstall $addons 'Missing addon file*Protocol.lua'
    if ((Get-FileHash -LiteralPath $module).Hash -ne $expected) { throw 'Failed check changed the current install' }
    Write-Output 'PASS: retail preflight, client selection, installation, upgrade, backup and incomplete module checks.'
} finally {
    if ((Test-Path -LiteralPath $root) -and (Resolve-Path -LiteralPath $root).Path -eq $root) {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
