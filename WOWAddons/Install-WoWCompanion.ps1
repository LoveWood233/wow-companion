param(
    [string]$AddOnsPath = 'I:\Game\World of Warcraft\_retail_\Interface\AddOns',
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'WoWMapCompanion'
$manifest = Join-Path $source 'WoWMapCompanion.toc'
if (-not (Test-Path -LiteralPath $manifest -PathType Leaf)) {
    throw 'The addon source is missing.'
}
if (-not (Test-Path -LiteralPath $AddOnsPath -PathType Container)) {
    throw "AddOns directory does not exist: $AddOnsPath"
}
$target = Get-Item -LiteralPath $AddOnsPath
if ($target.Name -ne 'AddOns' -or $target.Parent.Name -ne 'Interface' -or
    $target.Parent.Parent.Name -match '^_(forever|camelot|classic)(?:_[a-z0-9]+)*_$') {
    throw 'Choose the retail Interface\AddOns directory.'
}
$destination = Join-Path $target.FullName 'WoWMapCompanion'
$files = @(Get-ChildItem -LiteralPath $source -File | Where-Object { $_.Extension -in '.lua', '.toc' -or $_.Name -eq 'README.md' })
$modules = @(Get-Content -LiteralPath $manifest -Encoding utf8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^[^#].*\.lua$' })
if (-not $modules.Count) { throw 'No Lua modules found in WoWMapCompanion.toc.' }
foreach ($module in $modules) {
    if ($module -notin $files.Name) { throw "Missing addon file: $module" }
}
Write-Output "Source: $source"
Write-Output "Destination: $destination"
Write-Output "Files: $($files.Count)"
if ($CheckOnly) { return }
if (Test-Path -LiteralPath $destination) {
    $backup = Join-Path $PSScriptRoot ('backups\WoWMapCompanion-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
    New-Item -ItemType Directory -Path $backup -Force | Out-Null
    Copy-Item -LiteralPath $destination -Destination $backup -Recurse
    Write-Output "Backup: $backup"
}
New-Item -ItemType Directory -Path $destination -Force | Out-Null
foreach ($file in $files) {
    Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $destination $file.Name) -Force
}
Write-Output 'Installed. Fully restart WoW to load new modules, then enable WoW Map Companion.'
