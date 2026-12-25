#Requires -Version 7
<#
  Publica una version de MediaWatch: tele y APK, con TODAS las comprobaciones de la lista
  «Publicar una version» (MEDIAWATCH-PROYECTO.md §4). Se para en el primer fallo y dice en que paso.

  Uso:
    pwsh -File C:\tvwatch\publicar.ps1 -Android 4.4 -Tele 3.68.14            # todo
    pwsh -File C:\tvwatch\publicar.ps1 -Android 4.4 -Tele 3.68.14 -Ensayo    # solo comprueba, no cambia nada
    -SinTele / -SinApk  saltan esa parte.   -Forzar  instala aunque alguien haya visto algo hace poco.

  Antes: la seccion «## <Android> — dd/mm/aaaa» escrita en CHANGELOG.md y el resto del trabajo commiteado.
  No reinicia el servidor: eso va aparte (METODO-DE-TRABAJO.md §6).
  No contiene el dominio: lo lee del Caddyfile al comprobar y nunca lo imprime.
#>
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+$')][string]$Android,
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Tele,
    [switch]$Ensayo,
    [switch]$SinTele,
    [switch]$SinApk,
    [switch]$Forzar
)
$ErrorActionPreference = 'Stop'
$Repo     = $PSScriptRoot
$JavaHome = 'C:\tools\jdk17-extraido\jdk-17.0.21.1+2'
$Gradle   = 'C:\gradle\gradle-8.10.2\bin\gradle.bat'
$Caddy    = 'C:\Caddy\Caddyfile'
$IpTele   = '192.168.31.117'
$Apk      = Join-Path $Repo 'android\app\build\outputs\apk\release\app-release.apk'
$NombreApk = "MediaWatch-$Android.apk"
# El perfil de compilacion (Android 12 o mas): con el, el Chromecast compila la app al instalarla desde Ajustes.
$Perfil    = Join-Path $Repo 'android\app\build\outputs\apk\release\baselineProfiles\0\app-release.dm'
$Utf8     = [System.Text.UTF8Encoding]::new($false)

function Paso([string]$t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok([string]$t)   { Write-Host "   OK  $t" -ForegroundColor Green }
function Aviso([string]$t){ Write-Host "   !!  $t" -ForegroundColor Yellow }
function Falla([string]$t){ Write-Host "   XX  $t" -ForegroundColor Red; exit 1 }
function G { $o = & git.exe -C $Repo @args 2>&1; if ($LASTEXITCODE) { Falla "git $($args -join ' '): $o" }; $o }

# Sustituye con una expresion regular que TIENE que casar exactamente una vez. Sin BOM ni cambio de finales de linea.
function Fijar([string]$rel, [string]$patron, [string]$valor) {
    $f = Join-Path $Repo $rel
    $t = [IO.File]::ReadAllText($f)
    $n = [regex]::Matches($t, $patron).Count
    if ($n -ne 1) { Falla "$rel : el patron de version casa $n veces (debe ser 1)" }
    $nuevo = [regex]::Replace($t, $patron, $valor)
    if ($nuevo -ne $t) {
        if ($Ensayo) { Aviso "$rel : cambiaria a $([regex]::Match($nuevo, $patron).Value)" }
        else { [IO.File]::WriteAllText($f, $nuevo, $Utf8); Ok "$rel -> $([regex]::Match($nuevo, $patron).Value)" }
    } else { Ok "$rel ya esta en esa version" }
}

function Dominio {
    $l = Get-Content -LiteralPath $Caddy
    $i = ($l | Select-String -SimpleMatch 'reverse_proxy 127.0.0.1:8730' | Select-Object -First 1).LineNumber
    if (-not $i) { Falla 'no encuentro en el Caddyfile el bloque que va al 8730' }
    for ($k = $i - 1; $k -ge 0; $k--) { if ($l[$k] -match '^(\S+)\s.*\{\s*$') { return $Matches[1] } }
    Falla 'no encuentro la cabecera del bloque del 8730 en el Caddyfile'
}

function ComprobarDominio([string]$version) {
    $h = Dominio
    $apkLocal = Join-Path $Repo "web\public\MediaWatch-$version.apk"
    try { $r = Invoke-WebRequest -Uri "https://$h/MediaWatch-$version.apk" -TimeoutSec 60 -SkipHttpErrorCheck } catch { Falla "el dominio no responde: $($_.Exception.Message)" }
    if ($r.StatusCode -ne 200) { Falla "el dominio da $($r.StatusCode) para MediaWatch-$version.apk" }
    $tam = $r.RawContentLength
    if ((Test-Path -LiteralPath $apkLocal) -and $tam -ne (Get-Item -LiteralPath $apkLocal).Length) { Falla "el dominio sirve $tam bytes y el local tiene $((Get-Item -LiteralPath $apkLocal).Length)" }
    Ok "el dominio sirve MediaWatch-$version.apk ($tam bytes, igual que el local)"
    $html = (Invoke-WebRequest -Uri "https://$h/instalar.html" -TimeoutSec 30).Content
    if ($html -notmatch [regex]::Escape("MediaWatch-$version.apk")) { Falla "instalar.html del dominio no enlaza la $version" }
    Ok "instalar.html del dominio enlaza la $version"
}

function Barrido {
    $p = 'duckdns|no-ip\.|dyndns|[0-9]{1,3}(\.[0-9]{1,3}){3}|([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}|@gmail|api[_-]?key|token|password'
    $x = '192\.168\.|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0|localhost|micasa'
    G fetch -q origin | Out-Null
    $add = (G diff origin/main..HEAD) | Where-Object { $_ -match '^\+' -and $_ -notmatch '^\+\+\+' -and $_ -match $p -and $_ -notmatch $x }
    $msg = (G log --format=%B origin/main..HEAD) | Where-Object { $_ -match '[0-9]{1,3}(\.[0-9]{1,3}){3}|@' -and $_ -notmatch 'noreply' }
    if ($add -or $msg) { $add + $msg | Select-Object -First 15 | ForEach-Object { Write-Host "      $_" }; Falla 'el barrido encuentra posibles datos sensibles en lo que se va a empujar (skill publicar-sin-filtrar-datos)' }
    Ok "barrido limpio ($((G rev-list --count origin/main..HEAD)) commits por empujar)"
}

Write-Host "MediaWatch: Android $Android, tele $Tele$(if ($Ensayo) { '  [ENSAYO: no se cambia nada]' })"

# --- 1. Estado de git -------------------------------------------------------------------
Paso '1. Nada sin commitear que se cuele en el build'
if ((G rev-parse --abbrev-ref HEAD) -ne 'main') { Falla 'no estoy en main' }
$propios = @('CHANGELOG.md', 'tv/package.json', 'tv/public/config.xml', 'tv/src/main.ts', 'android/app/build.gradle.kts', 'web/public/instalar.html')
$sucio = G status --porcelain -- web tv android server | Where-Object { $propios -notcontains ($_.Substring(3).Trim('"')) }
if ($sucio) { $sucio | ForEach-Object { Write-Host "      $_" }; Falla 'hay cambios sin commitear o ficheros sueltos que entrarian en la tele, la web o el APK' }
Ok 'arbol limpio (salvo los ficheros de version)'

# --- 2. Versiones ------------------------------------------------------------------------
Paso '2. Versiones y CHANGELOG'
$changelog = [IO.File]::ReadAllText((Join-Path $Repo 'CHANGELOG.md'))
$sec = [regex]::Match($changelog, "(?ms)^## $([regex]::Escape($Android)) — \d\d/\d\d/\d{4}\s*\r?\n(.*?)(?=^## |\z)")
if (-not $sec.Success) { Falla "CHANGELOG.md no tiene la seccion '## $Android — dd/mm/aaaa'" }
$notas = ($sec.Groups[1].Value -split '\r?\n' | Where-Object { $_ -match '^- ' }) -join "`n"
if (-not $notas) { Falla "la seccion $Android del CHANGELOG no tiene lineas '- '" }
Ok "CHANGELOG $Android con $(($notas -split "`n").Count) linea(s)"
if (-not $SinTele) {
    Fijar 'tv/package.json'      '"version": "\d+\.\d+\.\d+"'           "`"version`": `"$Tele`""
    Fijar 'tv/public/config.xml' '(?m)(?<=^\s*)version="\d+\.\d+\.\d+"' "version=`"$Tele`""
    Fijar 'tv/src/main.ts'       "const VERSION_APP = '\d+\.\d+\.\d+';" "const VERSION_APP = '$Tele';"
}
if (-not $SinApk) {
    $gk = Join-Path $Repo 'android/app/build.gradle.kts'
    $g  = [IO.File]::ReadAllText($gk)
    $nombre = [regex]::Match($g, 'versionName = "([^"]+)"').Groups[1].Value
    $codigo = [int][regex]::Match($g, 'versionCode = (\d+)').Groups[1].Value
    if ($nombre -ne $Android) {
        Fijar 'android/app/build.gradle.kts' 'versionCode = \d+' "versionCode = $($codigo + 1)"
        Fijar 'android/app/build.gradle.kts' 'versionName = "[^"]+"' "versionName = `"$Android`""
    } else { Aviso "versionName ya es ${Android}: se deja versionCode = $codigo (comprueba que subio)" }
}

# --- 3. Nadie viendo ---------------------------------------------------------------------
Paso '3. Nadie viendo nada'
$q = "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('C:/tvwatch/data/tvwatch.db',{readOnly:true});console.log(d.prepare('select max(updated_at) m from playbacks').get().m)"
$ult = & node -e $q
$hace = [int]((Get-Date).ToUniversalTime() - [datetime]::Parse($ult, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AdjustToUniversal)).TotalSeconds
if ($hace -lt 120 -and -not $SinTele) {
    if ($Forzar -or $Ensayo) { Aviso "hay una reproduccion actualizada hace $hace s (-Forzar: sigo)" } else { Falla "hay una reproduccion actualizada hace $hace s: alguien esta viendo algo (-Forzar para seguir)" }
} else { Ok "ultima reproduccion hace $hace s" }

if ($Ensayo) {
    Paso 'Ensayo: comprobaciones que no cambian nada'
    & docker info *> $null; if ($LASTEXITCODE) { Aviso 'Docker no responde (C:\scripts\WinKlean\docker-arreglar-sockets.ps1)' } else { Ok 'Docker responde' }
    if (-not (Test-Path -LiteralPath $JavaHome)) { Falla "no existe el JDK $JavaHome" } else { Ok 'JDK presente' }
    if (-not (Test-Path -LiteralPath $Gradle)) { Falla "no existe Gradle $Gradle" } else { Ok 'Gradle presente' }
    & gh auth status *> $null; if ($LASTEXITCODE) { Falla 'gh no tiene sesion' } else { Ok 'gh con sesion' }
    Barrido
    $actual = [regex]::Match([IO.File]::ReadAllText((Join-Path $Repo 'android/app/build.gradle.kts')), 'versionName = "([^"]+)"').Groups[1].Value
    ComprobarDominio $actual
    Write-Host "`nEnsayo terminado: nada cambiado." -ForegroundColor Green
    exit 0
}

# --- 4. Build web y tele -----------------------------------------------------------------
Paso '4. npm run build (web/dist y tv/dist)'
Push-Location $Repo; & npm run build; $rc = $LASTEXITCODE; Pop-Location
if ($rc) { Falla "npm run build salio con $rc" }
if (-not $SinTele) {
    foreach ($f in 'tv/dist/config.xml', 'tv/dist/app.js') {
        if (-not (Select-String -LiteralPath (Join-Path $Repo $f) -SimpleMatch $Tele -Quiet)) { Falla "$f no lleva la $Tele" }
    }
    Ok "tv/dist lleva la $Tele"
}

# --- 5. Tele -----------------------------------------------------------------------------
if (-not $SinTele) {
    Paso "5. Instalar la tele $Tele"
    & docker info *> $null
    if ($LASTEXITCODE) { & 'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -ExecutionPolicy Bypass -File 'C:\scripts\WinKlean\docker-arreglar-sockets.ps1'; & docker info *> $null; if ($LASTEXITCODE) { Falla 'Docker no responde' } }
    $sh = @"
export PATH=`$PATH:/tizen-studio/tools:/tizen-studio/tools/ide/bin
sdb connect $IpTele >/dev/null 2>&1
TELE=`$(sdb devices | grep -v "List of" | awk '{print `$3}' | head -1)
echo "tele: `$TELE"
mkdir -p /build && cp -r /app/dist/* /build/ && cd /build
tizen build-web -- /build >/dev/null 2>&1
tizen package -t wgt -s dev -- /build/.buildResult
mv "/build/.buildResult/Media Watch.wgt" "/build/.buildResult/MediaWatch.wgt"
tizen install -n MediaWatch.wgt -t "`$TELE" -- /build/.buildResult
sdb shell 0 was_kill Cineteca01.Cineteca
"@ -replace "`r", ''
    $out = & docker run --rm --network host -v "$($Repo.Replace('\','/'))/tv:/app" --entrypoint sh ghcr.io/georift/install-jellyfin-tizen:latest -c $sh 2>&1
    $out | Select-String 'tele:|Installed the package|error|fail' | ForEach-Object { Write-Host "      $_" }
    if (-not ($out -match 'Installed the package')) { $out | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" }; Falla 'la tele no confirma la instalacion' }
    Ok "tele $Tele instalada (falta mirar la version en Ajustes, en la tele)"
}

# --- 6. APK ------------------------------------------------------------------------------
if (-not $SinApk) {
    Paso "6. APK $Android"
    $antes = if (Test-Path -LiteralPath $Apk) { (Get-Item -LiteralPath $Apk).LastWriteTime } else { [datetime]::MinValue }
    $env:JAVA_HOME = $JavaHome
    Push-Location (Join-Path $Repo 'android'); & $Gradle --no-daemon :app:assembleRelease; $rc = $LASTEXITCODE; Pop-Location
    if ($rc) { Falla "gradle salio con $rc" }
    if ((Get-Item -LiteralPath $Apk).LastWriteTime -le $antes) { Falla 'el APK no se ha regenerado' }
    $aapt = Get-ChildItem 'C:\android-sdk\build-tools\*\aapt.exe' | Sort-Object FullName | Select-Object -Last 1
    $badge = (& $aapt.FullName dump badging $Apk | Select-Object -First 1)
    if ($badge -notmatch "versionName='$([regex]::Escape($Android))'") { Falla "el APK dice: $badge" }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($Apk)
    try { $ffm = @($zip.Entries | Where-Object { $_.Name -eq 'libffmpegJNI.so' }).Count } finally { $zip.Dispose() }
    if ($ffm -lt 1) { Falla 'el APK no lleva libffmpegJNI.so (el audio AC3/DD+/DTS dejaria de descodificarse en el movil)' }
    Ok "$($badge -replace '^package: ','' -replace ' platform.*','') con FFmpeg ($ffm ABI)"
    if (-not (Test-Path -LiteralPath $Perfil) -or (Get-Item -LiteralPath $Perfil).Length -lt 1000 -or (Get-Item -LiteralPath $Perfil).LastWriteTime -le $antes) { Falla 'no hay perfil de compilacion nuevo (.dm)' }

    Paso '7. APK en web/public y web/dist, e instalar.html'
    foreach ($d in 'web/public', 'web/dist') {
        $dir = Join-Path $Repo $d
        Copy-Item -LiteralPath $Apk -Destination (Join-Path $dir $NombreApk) -Force
        Copy-Item -LiteralPath $Apk -Destination (Join-Path $dir 'MediaWatch.apk') -Force
        Copy-Item -LiteralPath $Perfil -Destination (Join-Path $dir "MediaWatch-$Android.dm") -Force
        $ih = Join-Path $dir 'instalar.html'
        $t = [IO.File]::ReadAllText($ih)
        $t2 = [regex]::Replace($t, 'MediaWatch-\d+\.\d+\.apk', $NombreApk)
        $t2 = [regex]::Replace($t2, 'Descargar Media Watch \(v\d+\.\d+\)', "Descargar Media Watch (v$Android)")
        if ($t2 -notmatch [regex]::Escape("Descargar Media Watch (v$Android)")) { Falla "$d/instalar.html: no encuentro el boton de descarga" }
        if ($t2 -ne $t) { [IO.File]::WriteAllText($ih, $t2, $Utf8) }
        Ok "$d : $NombreApk, MediaWatch.apk e instalar.html"
    }
}

# --- 8. Commit, barrido, push, release ---------------------------------------------------
Paso '8. Commit, barrido y push'
G add -- @($propios) | Out-Null
if (G diff --cached --name-only) { G commit -q -m "Version $Android (tele $Tele)" | Out-Null; Ok 'commit hecho' } else { Ok 'nada que commitear' }
Barrido
G push -q origin main | Out-Null
Ok 'push a main'
if (-not $SinApk) {
    & gh release view "v$Android" -R pacotegg/mediawatch *> $null
    if (-not $LASTEXITCODE) { Aviso "la release v$Android ya existe: no se toca" }
    else {
        Push-Location $Repo
        & gh release create "v$Android" (Join-Path $Repo "web/public/$NombreApk") --target main --title "MediaWatch $Android" --notes $notas
        $rc = $LASTEXITCODE; Pop-Location
        if ($rc) { Falla 'gh release create fallo' }
        Ok "release v$Android con $NombreApk"
    }
    Paso '9. Comprobar el dominio'
    ComprobarDominio $Android
}
Write-Host "`nPublicado: Android $Android, tele $Tele. Si ha cambiado server/, reiniciar el servidor aparte (METODO-DE-TRABAJO.md §6)." -ForegroundColor Green
