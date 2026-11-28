param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Za-z0-9_.-]+@[A-Za-z0-9][A-Za-z0-9.-]*$')]
    [string]$Nas,
    [switch]$Watch
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$endpoint = "ssh://$Nas"
$container = 'folbum-selective-test'
$volume = 'folbum-selective-test-data'
$image = 'folbum:selective-test'

function Invoke-NasDocker {
    & docker --host $endpoint @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed: $($args[0])" }
}

function Get-BuildFiles {
    Get-Item -LiteralPath "$repo/Dockerfile", "$repo/LICENSE"
    Get-ChildItem -LiteralPath "$repo/app", "$repo/static" -Recurse -File |
        Where-Object { $_.FullName -notmatch '[\\/]__pycache__[\\/]' }
}

function Get-Revision {
    (Get-BuildFiles | Sort-Object FullName | ForEach-Object {
        "$($_.FullName)|$($_.Length)|$($_.LastWriteTimeUtc.Ticks)"
    }) -join "`n"
}

function Publish-TestBuild {
    $stage = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
    New-Item -ItemType Directory -Path $stage | Out-Null
    try {
        foreach ($file in Get-BuildFiles) {
            $dest = Join-Path $stage $file.FullName.Substring($repo.Length + 1)
            New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
            Copy-Item -LiteralPath $file.FullName -Destination $dest
        }
        Invoke-NasDocker build -t $image $stage
    } finally {
        # The directory was created exclusively for this build.
        Remove-Item -LiteralPath $stage -Recurse -Force
    }

    $existing = Invoke-NasDocker ps -aq --filter "name=^/${container}$"
    if ($existing) {
        $info = (Invoke-NasDocker inspect $existing | Out-String | ConvertFrom-Json)[0]
        $data = $info.Mounts | Where-Object Destination -eq '/app/data'
        if ($info.Config.Image -ne $image -or $data.Name -ne $volume) {
            throw "The name $container belongs to a different deployment."
        }
        Invoke-NasDocker rm -f $existing
    }
    Invoke-NasDocker run -d --name $container -p '8766:8765' -v "${volume}:/app/data" $image
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        & docker --host $endpoint exec $container python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/api/health', timeout=2)" 2>$null
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Ready at http://$($Nas.Split('@')[1]):8766"
            return
        }
        Start-Sleep -Seconds 1
    }
    Invoke-NasDocker logs --tail 30 $container
    throw 'The test instance did not pass its health check.'
}

$revision = Get-Revision
Publish-TestBuild
if ($Watch) {
    Write-Host 'Watching app, static, Dockerfile and LICENSE. Press Ctrl+C to stop watching.'
    while ($true) {
        Start-Sleep -Seconds 2
        $next = Get-Revision
        if ($next -ne $revision) {
            $revision = $next
            try { Publish-TestBuild } catch { Write-Warning $_ }
        }
    }
}
