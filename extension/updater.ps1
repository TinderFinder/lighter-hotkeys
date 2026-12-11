# Lighter Hotkeys updater (Windows PowerShell 5.1+).
# The overlay downloads this script wrapped in a .bat that sets LH_ID to the extension's own id.
# It finds the folder Chrome loads the extension from (written in the browser profile), downloads
# the latest version from GitHub and copies it over. Settings live in Chrome, so they are kept.
param(
  [string]$Id = $env:LH_ID,
  [string[]]$Roots = @(
    "$env:LOCALAPPDATA\Google\Chrome\User Data",
    "$env:LOCALAPPDATA\Google\Chrome Beta\User Data",
    "$env:LOCALAPPDATA\Microsoft\Edge\User Data",
    "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data"),
  [string]$ZipUrl = 'https://github.com/TinderFinder/lighter-hotkeys/archive/refs/heads/main.zip'
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Test-LhFolder([string]$dir) {
  $m = Join-Path $dir 'manifest.json'
  (Test-Path -LiteralPath $m) -and ((Get-Content -LiteralPath $m -Raw -Encoding UTF8) -match '"name"\s*:\s*"Lighter Hotkeys"')
}
function Get-LhVersion([string]$dir) {
  if ((Get-Content -LiteralPath (Join-Path $dir 'manifest.json') -Raw -Encoding UTF8) -match '"version"\s*:\s*"([0-9.]+)"') { $Matches[1] } else { '?' }
}

# 1. Where is the extension? Read "extensions.settings.<id>.path" in every browser profile.
function Find-LhFolders([string]$id, [string[]]$roots) {
  Add-Type -AssemblyName System.Web.Extensions
  $json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $json.MaxJsonLength = [int]::MaxValue
  $found = @()
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    foreach ($prof in Get-ChildItem -LiteralPath $root -Directory) {
      foreach ($name in 'Secure Preferences', 'Preferences') {
        $file = Join-Path $prof.FullName $name
        if (-not (Test-Path -LiteralPath $file)) { continue }
        try {
          $d = $json.DeserializeObject([IO.File]::ReadAllText($file))
          $path = $d['extensions']['settings'][$id]['path']
          if ($path -and [IO.Path]::IsPathRooted($path) -and (Test-LhFolder $path)) { $found += $path }
        } catch {}
      }
    }
  }
  $found | Select-Object -Unique
}

try {
  Write-Host ''
  Write-Host '=== Mise a jour de Lighter Hotkeys ===' -ForegroundColor Cyan
  if (-not $Id) { throw "Identifiant de l'extension manquant : retelecharge le script depuis l'overlay." }

  $targets = @(Find-LhFolders $Id $Roots)
  if (-not $targets.Count) { throw "Dossier de l'extension introuvable dans Chrome / Edge / Brave. Fais la mise a jour a la main (voir le README)." }
  foreach ($t in $targets) { Write-Host "Dossier trouve : $t (version $(Get-LhVersion $t))" }

  # 2. Download and unpack the latest version.
  $work = Join-Path $env:TEMP ('lh-update-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Path $work | Out-Null
  try {
    Write-Host 'Telechargement depuis GitHub...'
    $zip = Join-Path $work 'update.zip'
    Invoke-WebRequest -Uri $ZipUrl -OutFile $zip -UseBasicParsing
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $work 'x')
    $src = Get-ChildItem -LiteralPath (Join-Path $work 'x') -Directory | ForEach-Object { Join-Path $_.FullName 'extension' } | Where-Object { Test-LhFolder $_ } | Select-Object -First 1
    if (-not $src) { throw 'Le ZIP telecharge ne contient pas l''extension : rien n''a ete modifie.' }
    $new = Get-LhVersion $src
    Write-Host "Nouvelle version : $new"

    # 3. Copy over the old files (only into folders that really are Lighter Hotkeys).
    foreach ($t in $targets) {
      Copy-Item -Path (Join-Path $src '*') -Destination $t -Recurse -Force
      if ((Get-LhVersion $t) -ne $new) { throw "La copie dans $t a echoue." }
      Write-Host "OK : $t est maintenant en version $new" -ForegroundColor Green
    }
  } finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Host ''
  Write-Host 'Termine. Retourne sur Lighter et clique "Appliquer" dans le bandeau bleu.' -ForegroundColor Green
} catch {
  Write-Host ''
  Write-Host ("ERREUR : " + $_.Exception.Message) -ForegroundColor Red
  Write-Host 'Rien n''a ete casse. Tu peux reessayer, ou faire la mise a jour a la main (README).'
}
