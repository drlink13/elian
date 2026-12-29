# Run before publishing. Normalize version markers to avoid hashing the hash itself.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$utf8 = New-Object Text.UTF8Encoding($false)
$pattern = '(?<=\?v=|elian-app-shell-v)[a-z0-9-]+'
$files = Get-ChildItem -LiteralPath $root -File | Where-Object { $_.Extension -in '.html','.css','.js','.json' }
$files = @($files) + @(Get-ChildItem -LiteralPath "$root/js","$root/assets","$root/icons" -File -Recurse)
$hashes = foreach ($file in ($files | Sort-Object FullName)) {
    $relative = $file.FullName.Substring($root.Length).Replace('\','/')
    if ($relative -in '/index.html','/sw.js','/js/app.js') {
        $normalized = [IO.File]::ReadAllText($file.FullName) -replace $pattern, 'VERSION'
        $bytes = $utf8.GetBytes($normalized)
    } else { $bytes = [IO.File]::ReadAllBytes($file.FullName) }
    $relative + [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes))
}
$sum = [Security.Cryptography.SHA256]::Create().ComputeHash($utf8.GetBytes(($hashes -join '|')))
$version = [BitConverter]::ToString($sum).Replace('-','').Substring(0,16).ToLowerInvariant()
foreach ($file in 'index.html','sw.js','js/app.js') {
    $path = Join-Path $root $file
    $source = [IO.File]::ReadAllText($path)
    $new = $source -replace $pattern, $version
    if ($source -cne $new) { [IO.File]::WriteAllText($path, $new, $utf8) }
}
Write-Output "ELIAN $version"
