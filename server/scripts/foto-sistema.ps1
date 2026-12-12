<#
  Foto del equipo en una linea: CPU, memoria, discos y los procesos que mas CPU gastan, con su prioridad.

  Para saber DESPUES por que el servidor se atasco (12/12/2026: congelado 20 s con dos encodes en marcha y sin un solo
  dato del resto del equipo). La llama el vigilante cada minuto y el hilo vigia del servidor cuando el bucle se atasca.

  Escribe en data\sistema-AAAA-MM-DD.log y borra los de mas de 14 dias (solo ficheros sistema-*.log de esa carpeta).
  Solo lee contadores de WMI: no necesita administrador y no despierta discos en reposo.
#>
param(
  [string]$Datos = 'C:\tvwatch\data',
  [string]$Motivo = 'minuto'
)

$ErrorActionPreference = 'Stop'
try {
  $cpus = [Environment]::ProcessorCount
  $total = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $so = Get-CimInstance Win32_OperatingSystem
  $libre = [math]::Round($so.FreePhysicalMemory / 1MB, 1)
  $discos = (Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk |
    Where-Object { $_.Name -ne '_Total' } |
    ForEach-Object { $_.Name + ' cola ' + $_.CurrentDiskQueueLength + ' ocupado ' + [math]::Min(100, $_.PercentDiskTime) + '%' }) -join ' ; '
  $procs = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process |
    Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' -and $_.PercentProcessorTime -gt 0 } |
    Sort-Object PercentProcessorTime -Descending | Select-Object -First 6
  $top = ($procs | ForEach-Object {
    $prio = ''
    try { $prio = [string](Get-Process -Id $_.IDProcess -ErrorAction Stop).PriorityClass } catch { $prio = '?' }
    ($_.Name -replace '#\d+$', '') + ' ' + $_.IDProcess + ' ' + [math]::Round($_.PercentProcessorTime / $cpus) + '% ' + $prio
  }) -join ' ; '
  $node = Get-NetTCPConnection -LocalPort 8730 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  $srv = 'sin servidor'
  if ($node) {
    try { $srv = 'servidor ' + $node.OwningProcess + ' ' + [string](Get-Process -Id $node.OwningProcess).PriorityClass } catch { $srv = 'servidor ?' }
  }
  $linea = "cpu $total% | libre $libre GB | $srv | discos: $discos | top: $top"
} catch {
  $linea = 'foto fallida: ' + $_.Exception.Message
}

$fichero = Join-Path $Datos ('sistema-' + (Get-Date -Format 'yyyy-MM-dd') + '.log')
"$(Get-Date -Format 's')  [$Motivo] $linea" | Out-File -Append -Encoding utf8 -LiteralPath $fichero

$limite = (Get-Date).AddDays(-14)
Get-ChildItem -LiteralPath $Datos -Filter 'sistema-*.log' -File -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -lt $limite } |
  ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
