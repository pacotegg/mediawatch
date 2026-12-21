<#
  Vigilante de TvWatch.

  El servidor no esta registrado como servicio -hace falta ser administrador y
  esta sesion no lo es-, asi que se arranca al iniciar sesion y se revisa cada
  15 segundos. Vive en la carpeta de Inicio del usuario.

  Cosas aprendidas a base de que fallara:

  1. (08/09) **No usar `-RedirectStandardOutput` de `Start-Process`.** Trunca el
     fichero en cada intento, asi que al caerse el servidor se perdia justo el
     motivo. Se lanza a traves de `cmd /c` con `>>`, que anade.
  2. (08/09) **Registrar tambien los fallos**, y comprobar si de verdad arranco.
     Con todo en silencio, el vigilante apunto "levantando" cada minuto durante
     horas sin que arrancara nada y sin decir por que.
  3. (08/09) **Mantener vivo el mutex.** Si nadie lo referencia, el recolector de
     .NET se lo lleva, el candado se suelta y acaban corriendo dos vigilantes.
  4. (13/09) **Ruta absoluta a node.exe.** En el entorno con el que arranca la
     sesion `node` no esta en el PATH: el servidor estuvo cinco dias caido y el
     vigilante apuntando "node no se reconoce" cada minuto. Regla del HTPC
     desde el principio: rutas absolutas, nunca el PATH. Aqui no se cumplio.
  5. (13/09) **`cmd /s /c "..."`.** Al poner la ruta entre comillas, `cmd /c`
     a secas se comia la primera y la ultima comilla y salia con codigo 1 sin
     ejecutar nada.
  6. (08/10) **Que exista el proceso no es que funcione.** Antes "vivo" era "hay
     un node.exe con index.ts" y "levantado" se apuntaba a los 8 s sin mas: un
     servidor colgado -proceso vivo, puerto abierto, sin contestar a nada, el
     sintoma documentado en index.ts- contaba como sano. Ahora se pregunta a
     GET /api/salud (publico, solo devuelve {"ok":true} tras un SELECT 1).
  7. (08/10) **Un log sin fecha engana.** server.err se abre en modo anadir y un
     SyntaxError de hace dias se tomo por el de un reinicio sano. Ahora cada
     arranque rota server.log y server.err a *.AAAAMMDD-HHMMSS (se guardan 5) y
     el servidor pone la hora en cada linea: lo que hay en server.err es de este
     arranque.
  8. (08/10) **Freno.** Con el codigo roto reintentaba cada ~23 s para siempre
     (1005 "NO arranco" en la racha larga). Tras 5 fallos seguidos espera 60 s;
     tras 8, 300 s. Y no mata por cuelgue mas de 6 veces por hora, para que un
     fallo del propio chequeo no deje un bucle de reinicios de un servidor sano.

  9. (20/10) **Dejar pruebas de por que se cuelga.** Dos veces en 14 horas (19/10 19:53 y 20/10 08:02) el
     servidor quedo "vivo pero sin respuesta", el vigilante lo relanzo bien en ~80 s, pero no quedo nada que
     dijera POR QUE: ni excepcion en server.err ni aviso en latido.log. Ahora, al primer fallo y justo antes de
     matar, se apunta el error del chequeo (tiempo agotado o conexion rechazada), si el puerto sigue en
     escucha, las conexiones por estado (CloseWait acumulado = el sintoma de index.ts), memoria e hilos de cada
     node.exe (un CLI aparte con la base bloqueada se veria aqui) y cuantos ffmpeg hay.

  10. (12/12/2026) **Ni el vigilante ni el servidor pueden colgar de Claude.** Si una sesion de Claude relanza el
     vigilante desde su terminal, queda dentro de la app de Claude, y al actualizarse la app Windows cierra todo lo
     suyo: el 12/12 a las 16:08 se llevo por delante vigilante y servidor en plena pelicula. Ahora, si arranca con
     claude.exe entre sus antecesores, suelta el candado, pide a la tarea programada que lo lance y se sale. Y si el
     servidor que encuentra cuelga de Claude, lo relanza en cuanto nadie este viendo nada.
  11. (12/12/2026) **Prioridad.** La tarea programada arranca con prioridad 7 (por debajo de lo normal) y se heredaba:
     el servidor corria por debajo de los encodes, y con dos en marcha se congelo 20 s. Ahora se le pone Alta.
  12. (12/12/2026) **Foto del equipo cada minuto** (server\scripts\foto-sistema.ps1 -> data\sistema-AAAA-MM-DD.log, 14 dias):
     CPU, memoria, discos y los procesos que mas gastan, con su prioridad.

  Se puede cargar con `. .\vigilar-servidor.ps1` (punto delante) para probar las
  funciones sin que arranque el bucle ni coja el candado.
#>
param(
  [string]$Raiz = 'C:\tvwatch\server',
  [string]$Logs = 'C:\tvwatch\data',
  [int]$Puerto = 8730
)

$node = 'C:\Program Files\nodejs\node.exe'
$registro = Join-Path $Logs 'vigilante.log'
$salida = Join-Path $Logs 'server.log'
$errores = Join-Path $Logs 'server.err'
$urlSalud = "http://127.0.0.1:$Puerto/api/salud"

$FallosParaMatar = 3      # comprobaciones seguidas sin respuesta, con el proceso vivo
$MaxMuertesPorHora = 6    # tope de kills por cuelgue; mas alla solo se avisa
$EsperaArranque = 40      # segundos que se le dan a un arranque para contestar
$CopiasDeLog = 5          # rotaciones de server.log y de server.err que se conservan

function Apuntar($texto) {
  "$(Get-Date -Format s)  $texto" | Out-File -Append -Encoding utf8 $registro
}

# Pid de quien escucha en el puerto. A diferencia de la linea de comandos, esto se ve aunque el proceso sea de otro nivel
# de permisos.
function Get-PidEscucha {
  $c = Get-NetTCPConnection -LocalPort $Puerto -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return [int]$c.OwningProcess }
  return 0
}

function Test-ServidorVivo {
  $p = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
       Where-Object { $_.CommandLine -like '*index.ts*' }
  # CommandLine sale VACIA para un proceso elevado cuando el vigilante no lo es (20/10/2026: el vigilante relanzado por la
  # tarea programada no veia el servidor que habia levantado el de una terminal de administrador, lo daba por caido y
  # lanzaba un servidor tras otro contra el puerto ocupado). Si alguien escucha en el puerto, hay servidor.
  return ([bool]$p) -or ((Get-PidEscucha) -ne 0)
}

$script:ultimoError = ''

function Test-Responde {
  try {
    $r = Invoke-WebRequest -Uri $urlSalud -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
    $bien = ($r.StatusCode -eq 200 -and $r.Content -match '"ok"\s*:\s*true')
    if (-not $bien) { $script:ultimoError = ('respondio ' + $r.StatusCode + ' sin {"ok":true}') }
    return $bien
  } catch {
    $script:ultimoError = $_.Exception.Message
    return $false
  }
}

# Deja en vigilante.log lo que se ve en este momento, para saber DESPUES por que se colgo.
# Nunca puede tumbar al vigilante: todo va dentro de un try.
# (11/12/2026) Quien tiene abierta la base: el 10/12 el servidor no arrancaba por 'database is locked'
# y no se supo quien la bloqueaba. Restart Manager lo dice sin ser administrador.
function Get-QuienTieneAbierto([string[]]$rutas) {
  if (-not ('RmQuien' -as [type])) {
    Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class RmQuien {
  [StructLayout(LayoutKind.Sequential)] struct RM_UNIQUE_PROCESS { public int dwProcessId; public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType; public uint AppStatus; public uint TSSessionId; [MarshalAs(UnmanagedType.Bool)] public bool bRestartable; }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmStartSession(out uint h, int f, string k);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint h);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)] static extern int RmRegisterResources(uint h, uint n, string[] f, uint a, RM_UNIQUE_PROCESS[] p, uint s, string[] sv);
  [DllImport("rstrtmgr.dll")] static extern int RmGetList(uint h, out uint need, ref uint n, [In, Out] RM_PROCESS_INFO[] info, ref uint reason);
  public static int[] Quien(string[] rutas) {
    uint h; var r = new List<int>();
    if (RmStartSession(out h, 0, Guid.NewGuid().ToString()) != 0) return r.ToArray();
    try {
      if (RmRegisterResources(h, (uint)rutas.Length, rutas, 0, null, 0, null) != 0) return r.ToArray();
      uint need = 0, n = 0, reason = 0;
      int res = RmGetList(h, out need, ref n, null, ref reason);
      if (res == 234 && need > 0) { var info = new RM_PROCESS_INFO[need]; n = need;
        if (RmGetList(h, out need, ref n, info, ref reason) == 0) for (int i = 0; i < n; i++) r.Add(info[i].Process.dwProcessId); }
    } finally { RmEndSession(h); }
    return r.ToArray();
  }
}
'@
  }
  [RmQuien]::Quien($rutas) | ForEach-Object {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$_" -ErrorAction SilentlyContinue
    $c = [string]$p.CommandLine; if ($c.Length -gt 90) { $c = $c.Substring(0, 90) }
    'pid ' + $_ + ' ' + $p.Name + ' [' + $c + ']'
  }
}

function Diagnostico([string]$momento) {
  try {
    $escucha = [bool](Get-NetTCPConnection -LocalPort $Puerto -State Listen -ErrorAction SilentlyContinue)
    $estados = (Get-NetTCPConnection -LocalPort $Puerto -ErrorAction SilentlyContinue |
                Group-Object State | ForEach-Object { $_.Name + '=' + $_.Count }) -join ' '
    $nodos = (Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
              ForEach-Object {
                $c = [string]$_.CommandLine
                if ($c.Length -gt 70) { $c = $c.Substring($c.Length - 70) }
                'pid ' + $_.ProcessId + ' ' + [int]($_.WorkingSetSize / 1MB) + 'MB hilos ' + $_.ThreadCount + ' handles ' + $_.HandleCount + ' [' + $c + ']'
              }) -join ' | '
    $ffmpeg = @(Get-Process ffmpeg -ErrorAction SilentlyContinue).Count
    Apuntar ('diagnostico (' + $momento + '): chequeo=' + $script:ultimoError + ' | escucha=' + $escucha + ' | conexiones ' + $estados + ' | ffmpeg=' + $ffmpeg)
    Apuntar ('diagnostico (' + $momento + '): node: ' + $nodos)
    Apuntar ('diagnostico (' + $momento + '): base abierta por: ' + ((Get-QuienTieneAbierto @((Join-Path (Split-Path $Raiz) 'data\tvwatch.db'), (Join-Path (Split-Path $Raiz) 'data\tvwatch.db-wal'))) -join ' | '))
  } catch {
    Apuntar ('diagnostico fallo: ' + $_.Exception.Message)
  }
}

# Nombres de los procesos de los que cuelga $id, de padre en padre (hasta 12 niveles).
# Windows reutiliza los PID: un padre creado DESPUES que el hijo es otro proceso con el mismo numero, y ahi se corta.
# Sin esto, el 21/12/2026 se relanzo el servidor 130 veces, una por minuto.
function Get-Antecesores([int]$id) {
  $nombres = @()
  $creadoHijo = $null
  for ($i = 0; $i -lt 12 -and $id -gt 0; $i++) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    if (-not $p) { break }
    if ($creadoHijo -and $p.CreationDate -gt $creadoHijo) { break }
    $creadoHijo = $p.CreationDate
    $padre = [int]$p.ParentProcessId
    if ($i -gt 0) { $nombres += [string]$p.Name }
    if ($padre -eq $id) { break }
    $id = $padre
  }
  return $nombres
}

function Test-DentroDeClaude([int]$id) {
  return [bool](Get-Antecesores $id | Where-Object { $_ -ieq 'claude.exe' })
}

# Alguien ve algo si `actividad.timestamp` (ver server/src/media/ocupado.ts) es de hace menos de 10 min.
function Test-AlguienViendo {
  try {
    $ms = [double](Get-Content -LiteralPath (Join-Path $Logs 'actividad.timestamp') -Raw -ErrorAction Stop).Trim()
    $hace = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $ms
    return ($hace -lt 600000)
  } catch { return $true }  # sin dato, se supone que si: mejor no cortar a nadie
}

$script:avisoPrioridad = ''
function Ajustar-Prioridad {
  $q = Get-PidEscucha
  if ($q -eq 0) { return }
  try {
    $p = Get-Process -Id $q -ErrorAction Stop
    if ($p.PriorityClass -ne 'High') {
      $antes = [string]$p.PriorityClass
      $p.PriorityClass = 'High'
      Apuntar ('prioridad del servidor ' + $q + ': ' + $antes + ' -> High')
    }
    $script:avisoPrioridad = ''
  } catch {
    $m = 'no pude subir la prioridad del servidor ' + $q + ': ' + $_.Exception.Message
    if ($m -ne $script:avisoPrioridad) { Apuntar $m; $script:avisoPrioridad = $m }
  }
}

$fotoSistema = Join-Path $Raiz 'scripts\foto-sistema.ps1'
function Foto-Sistema {
  try { & $fotoSistema -Datos $Logs -Motivo 'minuto' } catch { Apuntar ('foto del sistema fallo: ' + $_.Exception.Message) }
}

function Get-Pausa([int]$seguidos) {
  if ($seguidos -ge 8) { return 300 }
  if ($seguidos -ge 5) { return 60 }
  return 0
}

function Rotar-Logs {
  $marca = Get-Date -Format 'yyyyMMdd-HHmmss'
  foreach ($f in @($salida, $errores)) {
    if ((Test-Path -LiteralPath $f) -and ((Get-Item -LiteralPath $f).Length -gt 0)) {
      try {
        Move-Item -LiteralPath $f -Destination ($f + '.' + $marca) -ErrorAction Stop
      } catch {
        Apuntar ('no se pudo rotar ' + (Split-Path $f -Leaf) + ': ' + $_.Exception.Message)
      }
    }
    $viejas = @(Get-ChildItem -Path ($f + '.*') -File -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | Select-Object -Skip $CopiasDeLog)
    foreach ($v in $viejas) { Remove-Item -LiteralPath $v.FullName -Force -ErrorAction SilentlyContinue }
  }
}

function Matar-Servidor {
  $ps = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
          Where-Object { $_.CommandLine -like '*index.ts*' })
  foreach ($p in $ps) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  # Y el que escucha en el puerto, por si su linea de comandos no se podia leer. Si es de un nivel superior, esto falla y
  # lo dice (antes lo hacia en silencio).
  $q = Get-PidEscucha
  if ($q -ne 0 -and (Get-Process -Id $q -ErrorAction SilentlyContinue)) {
    try { Stop-Process -Id $q -Force -ErrorAction Stop } catch { Apuntar ('no pude matar el pid ' + $q + ' que escucha en el puerto: ' + $_.Exception.Message) }
  }
}

# Devuelve 'ok:<segundos>', 'murio' (el proceso desaparecio) o 'mudo' (vive y no contesta).
function Iniciar-Servidor {
  Rotar-Logs
  $orden = "`"$node`" src\index.ts >> `"$salida`" 2>> `"$errores`""
  # `/s` y comillas exteriores: sin ellas, cmd le quita la primera y la
  # ultima comilla a una orden que empieza por ruta entrecomillada, la ruta
  # se rompe y cmd sale con codigo 1 sin ejecutar nada ni decir por que.
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/s', '/c', ('"' + $orden + '"') `
    -WorkingDirectory $Raiz -WindowStyle Hidden -ErrorAction Stop
  $t0 = Get-Date
  while (((Get-Date) - $t0).TotalSeconds -lt $EsperaArranque) {
    Start-Sleep -Seconds 2
    if (-not (Test-ServidorVivo)) { return 'murio' }
    if (Test-Responde) { return ('ok:' + [int]((Get-Date) - $t0).TotalSeconds) }
  }
  return 'mudo'
}

if ($MyInvocation.InvocationName -ne '.') {
  $candado = New-Object System.Threading.Mutex($false, 'Local\TvWatchVigilante')
  if (-not $candado.WaitOne(0)) { exit 0 }

  if (Test-DentroDeClaude $PID) {
    # Lanzado desde una terminal de Claude: al actualizarse la app nos mataria. Que lo lance la tarea programada.
    $candado.ReleaseMutex()
    $candado.Dispose()
    try {
      Start-ScheduledTask -TaskName 'MediaWatch vigilante' -ErrorAction Stop
      Apuntar 'arrancado desde Claude: paso el relevo a la tarea programada'
    } catch {
      Apuntar ('arrancado desde Claude y no pude pasar el relevo a la tarea: ' + $_.Exception.Message)
    }
    exit 0
  }

  if (-not (Test-Path $node)) {
    Apuntar "no existe $node; sin eso no hay servidor"
    exit 1
  }

  Apuntar 'vigilante en marcha'

  $seguidos = 0   # arranques fallidos seguidos
  $fallos = 0     # comprobaciones seguidas sin respuesta con el servidor vivo
  $muertes = @()  # cuando se mato por cuelgue (ultima hora)
  $vueltas = 0

  while ($true) {
    # El mutex tiene que seguir referenciado o .NET lo recoge y suelta el candado.
    [void]$candado.GetType()

    # Cada minuto (4 vueltas de 15 s): foto del equipo, prioridad y que el servidor no cuelgue de Claude.
    if ($vueltas % 4 -eq 0) {
      Foto-Sistema
      Ajustar-Prioridad
      $q = Get-PidEscucha
      if ($q -ne 0 -and (Test-DentroDeClaude $q)) {
        if (Test-AlguienViendo) {
          if ($vueltas % 60 -eq 0) { Apuntar ('el servidor ' + $q + ' cuelga de Claude; lo relanzo cuando nadie este viendo nada') }
        } else {
          Apuntar ('el servidor ' + $q + ' cuelga de Claude y nadie ve nada: lo relanzo fuera')
          Matar-Servidor
        }
      }
    }
    $vueltas++

    if (-not (Test-ServidorVivo)) {
      $fallos = 0
      Apuntar 'servidor caido, levantando'
      try {
        $res = Iniciar-Servidor
        if ($res -like 'ok:*') {
          Ajustar-Prioridad
          Apuntar ('levantado: contesta /api/salud a los ' + $res.Substring(3) + ' s')
          $seguidos = 0
        } else {
          $seguidos++
          if ($res -eq 'mudo') {
            Apuntar "arranco pero NO contesta /api/salud en $EsperaArranque s; mirar server.err (fallos seguidos: $seguidos)"
          } else {
            Apuntar "NO arranco: el proceso murio; mirar server.err (fallos seguidos: $seguidos)"
          }
          $pausa = Get-Pausa $seguidos
          if ($pausa -gt 0) {
            Apuntar "freno: espero $pausa s antes de reintentar"
            Start-Sleep -Seconds $pausa
          }
        }
      } catch {
        $seguidos++
        Apuntar ('fallo al lanzarlo: ' + $_.Exception.Message)
      }
    } elseif (Test-Responde) {
      $fallos = 0
    } else {
      $fallos++
      Apuntar "vivo pero sin respuesta de /api/salud ($fallos de $FallosParaMatar)"
      if ($fallos -eq 1) { Diagnostico 'primer fallo' }
      if ($fallos -ge $FallosParaMatar) {
        Diagnostico 'antes de matar'
        $fallos = 0
        $limite = (Get-Date).AddHours(-1)
        $muertes = @($muertes | Where-Object { $_ -gt $limite })
        if ($muertes.Count -ge $MaxMuertesPorHora) {
          Apuntar ('colgado, pero ya se mato ' + $muertes.Count + ' veces en la ultima hora: no lo toco, mirar a mano')
        } else {
          Apuntar 'colgado: lo mato para que se relance'
          Matar-Servidor
          $muertes += (Get-Date)
        }
      }
    }
    Start-Sleep -Seconds 15
  }
}
