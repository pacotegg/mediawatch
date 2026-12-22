/*
 * La revision de «Al dia» en su propio hilo, como el escaneo (ver scan-worker.ts). Lee miles de .nfo de forma sincrona: del 17 al 19/12/2026 dejo el
 * servidor parado 1.288 s en 726 ratos, hasta 8 s seguidos. Aqui dentro puede tardar lo que quiera.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { revisar, revision } from './gestor.ts';

const { carpetas } = (workerData as { carpetas?: string[] } | null) ?? {};
let avisado = 0;
await revisar(carpetas, () => {
  if (Date.now() - avisado < 300) return;
  avisado = Date.now();
  parentPort?.postMessage({ ...revision });
});
parentPort?.postMessage({ ...revision });
