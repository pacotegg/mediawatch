/**
 * Dice DÓNDE se atasca el hilo principal, no solo cuánto.
 *
 * El latido de `index.ts` apunta el retraso cuando el bucle por fin vuelve, y con el servidor muerto 60 s no apunta nada. Aquí un
 * hilo aparte mira un contador que el principal sube cada 250 ms; si lleva más de 1,5 s sin moverse (con 3 s se escapaban los atascos de ~2 s de madrugada), se engancha al hilo principal
 * con el inspector, le pide una pausa y apunta la pila en `data/latido.log` (una vez por atasco). Una llamada nativa que espera
 * (un `node:sqlite` esperando un bloqueo) no se interrumpe: la pausa salta al volver a JS, que es justo la línea que esperó.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Session } from 'node:inspector';
import { workerData } from 'node:worker_threads';

const { compartido, dir } = workerData as { compartido: SharedArrayBuffer; dir: string };
const marca = new Float64Array(compartido);
const registro = join(dir, 'latido.log');
const apuntar = (t: string) => { try { appendFileSync(registro, `${new Date().toISOString()}  ${t}\n`); } catch { /* nada que hacer */ } };

/** Monótono y común a los dos hilos: con Date.now() un ajuste de hora de Windows parecía un atasco. */
const paradoMs = () => Number(process.hrtime.bigint() / 1_000_000n) - marca[0];

let apuntado = false;

/*
 * Y qué pasaba en el resto del equipo en ese momento (12/12/2026: congelado 20 s con dos encodes y sin un dato de CPU ni de
 * prioridades). Lo hace `foto-sistema.ps1` en un proceso aparte, a lo sumo una vez por minuto, con tope de 20 s.
 */
const PWSH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
const FOTO = fileURLToPath(new URL('../scripts/foto-sistema.ps1', import.meta.url));
let ultimaFoto = 0;
function fotoDelSistema() {
  if (process.platform !== 'win32' || Date.now() - ultimaFoto < 60_000 || !existsSync(PWSH)) return;
  ultimaFoto = Date.now();
  try {
    const p = spawn(PWSH, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FOTO, '-Datos', dir, '-Motivo', 'atasco'], { windowsHide: true, stdio: 'ignore', timeout: 20_000 });
    p.on('error', (e) => apuntar(`[pila] no se pudo sacar la foto del sistema: ${e.message}`));
  } catch (e) {
    apuntar(`[pila] no se pudo sacar la foto del sistema: ${(e as Error).message}`);
  }
}
setInterval(() => {
  const parado = paradoMs();
  if (parado < 1500) { apuntado = false; return; }
  if (apuntado) return;
  apuntado = true;
  fotoDelSistema();
  const s = new Session();
  try {
    s.connectToMainThread();
    s.on('Debugger.paused', (m) => {
      const marcos = (m.params.callFrames as { functionName: string; url: string; location: { lineNumber: number } }[])
        .slice(0, 12).map((f) => `${f.functionName || '(anonima)'} ${f.url.replace(/^file:\/\/\/?/, '').replace(/.*\/server\//, '')}:${f.location.lineNumber + 1}`);
      apuntar(`[pila] hilo principal parado ${paradoMs()} ms | ${marcos.join(' < ')}`);
      s.post('Debugger.resume', () => { s.disconnect(); });
    });
    s.post('Debugger.enable', () => { s.post('Debugger.pause'); });
  } catch (e) {
    apuntar(`[pila] no se pudo mirar el hilo principal: ${(e as Error).message}`);
  }
}, 250);
