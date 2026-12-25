param(
    [string]$AddOnsPath,
    [ValidateSet('retail', 'forever')][string]$Game = 'retail',
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
if (-not $PSBoundParameters.ContainsKey('AddOnsPath')) {
    if ($Game -eq 'forever') { throw 'Specify -AddOnsPath for the Forever client (Interface\AddOns).' }
    $AddOnsPath = 'I:\Game\World of Warcraft\_retail_\Interface\AddOns'
}
$targetRoot = (Resolve-Path -LiteralPath $AddOnsPath).Path
$target = Get-Item -LiteralPath $targetRoot
if (-not $target.PSIsContainer -or $target.Name -ne 'AddOns' -or $target.Parent.Name -ne 'Interface') {
    throw 'Choose an Interface\AddOns directory.'
}
$client = $target.Parent.Parent.Name
if (($client -match '^_retail(?:_[a-z0-9]+)*_$' -and $Game -ne 'retail') -or
    ($client -match '^_forever(?:_[a-z0-9]+)*_$|^_camelot_$' -and $Game -ne 'forever') -or
    $client -match '^_classic(?:_[a-z0-9]+)*_$|^_anniversary_$') {
    throw "Client directory $client does not match -Game $Game."
}
$telemetryFolder = if ($Game -eq 'retail') { 'WoWMapCompanion' } else { 'WoWForeverCompanion' }
$folders = @('WoWMacroImport', $telemetryFolder)
# Validate both addons before writing either of them.
foreach ($folder in $folders) {
    $sourceFolder = Join-Path $PSScriptRoot $folder
    $manifests = @("$folder.toc")
    if ($folder -eq 'WoWForeverCompanion') { $manifests += 'WoWForeverCompanion_Camelot.toc' }
    foreach ($name in $manifests) {
        $toc = Join-Path $sourceFolder $name
        if (-not (Test-Path -LiteralPath $toc -PathType Leaf)) { throw "Missing addon manifest: $name" }
        foreach ($file in Get-Content -LiteralPath $toc -Encoding utf8) {
            $file = $file.Trim()
            if ($file -match '^[^#].*\.lua$' -and -not (Test-Path -LiteralPath (Join-Path $sourceFolder $file) -PathType Leaf)) {
                throw "Missing addon file: $folder\$file"
            }
        }
    }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
foreach ($folder in $folders) {
    $sourceFolder = Join-Path $PSScriptRoot $folder
    $targetFolder = Join-Path $targetRoot $folder
    Write-Output "Install $sourceFolder -> $targetFolder"
    if ($CheckOnly) { continue }
    if (Test-Path -LiteralPath $targetFolder) {
        $backupFolder = Join-Path $PSScriptRoot "backups\macro-import-$stamp"
        New-Item -ItemType Directory -Path $backupFolder -Force | Out-Null
        Copy-Item -LiteralPath $targetFolder -Destination (Join-Path $backupFolder $folder) -Recurse
        Write-Output "Backup: $backupFolder"
    }
    New-Item -ItemType Directory -Path $targetFolder -Force | Out-Null
    Get-ChildItem -LiteralPath $sourceFolder -File | Where-Object { $_.Extension -in '.lua', '.toc', '.md' } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $targetFolder $_.Name) -Force
    }
}
if ($CheckOnly) { Write-Output 'Checks passed. No files were installed.' }
else { Write-Output 'Restart WoW and the companion. Use /import-macro to open the importer.' }
