/** El buscador. */
import { type Titulo, type DialogoHit, api } from './api.ts';
import { actual, enfocar, alPulsar, TECLA } from './nav.ts';
import { aviso, esc, marco, reloj } from './comun.ts';
import { atrasHaciaMenu, focoBuscar, pintar, ponerFocoBuscar } from './menu.ts';
import { entrarEn, turnoPantalla } from './volver.ts';
import { conectarTarjetas, tarjeta } from './tarjetas.ts';
import { pantallaReproductor } from './video.ts';

const TECLAS_ABC = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ0123456789'.split('');

export function pantallaBuscar(inicial = '') {
  // Volver de una ficha a la búsqueda con la caja vacía obligaba a teclear el
  // título otra vez con el mando, que es justo lo que a nadie le apetece.
  let consulta = inicial;
  entrarEn('buscar', () => pantallaBuscar(consulta));
  const turno = turnoPantalla;
  let resultados: Titulo[] = [];
  let dialogos: DialogoHit[] = [];
  let buscando = 0;

  const pintarTodo = () => {
    const foco = actual();
    const claveFoco = foco ? foco.getAttribute('data-tecla') || foco.getAttribute('data-id') || foco.getAttribute('data-dialogo') : null;

    let htmlDialogos = '';
    if (dialogos.length) {
      htmlDialogos =
        '<div class="dialogos-busqueda" data-bloque>' +
        '<h3>Frases y diálogos (' + dialogos.length + ')</h3>' +
        '<div class="lista-dialogos">' +
        dialogos.map((d, i) =>
          '<button class="linea-dialogo" data-nav data-dialogo="' + i + '">' +
          // esc() antes de resaltar: el texto sale de subtítulos de internet (misma trampa que en la web).
          '<div class="dialogo-texto">«' + esc(d.snippet).replace(/«/g, '<b>').replace(/»/g, '</b>') + '»</div>' +
          '<div class="dialogo-meta">' + esc(d.title) +
          (d.season ? ' · T' + d.season + 'E' + d.episode : d.year ? ' · ' + d.year : '') +
          ' <span class="dialogo-tiempo">' + reloj(Math.floor(d.startMs / 1000)) + '</span>' +
          '</div>' +
          '</button>',
        ).join('') +
        '</div></div>';
    }

    const cuerpo =
      '<div class="buscador" data-bloque>' +
      '<div class="consulta">' + (esc(consulta) || '<span class="cursor">Escribe un título o frase…</span>') + '</div>' +
      '<div class="teclado">' +
      TECLAS_ABC.map((c) => '<button class="tecla" data-nav data-tecla="' + c + '">' + c + '</button>').join('') +
      '<button class="tecla ancha" data-nav data-tecla="ESPACIO">espacio</button>' +
      '<button class="tecla ancha" data-nav data-tecla="BORRAR">borrar</button>' +
      '</div>' +
      '<p class="desde-el-movil">O escríbelo en el móvil: abre Media Watch, busca y pulsa «Enviar a la tele».</p>' +
      '</div>' +
      (resultados.length
        ? '<div class="seccion-busqueda-titulos" data-bloque>' +
          (dialogos.length ? '<h3 class="cabecera-seccion" style="padding: 16px 0 8px 150px; font-size: 22px; color: var(--texto-sec);">Películas y series (' + resultados.length + ')</h3>' : '') +
          '<div class="rejilla">' + resultados.map(tarjeta).join('') + '</div></div>'
        : consulta.length >= 2 && !dialogos.length
          ? '<div class="vacio">Sin resultados para «' + esc(consulta) + '»</div>'
          : '') +
      htmlDialogos;

    pintar('buscar', cuerpo);
    conectarTarjetas();

    marco.querySelectorAll<HTMLElement>('[data-tecla]').forEach((el) => {
      el.addEventListener('click', () => pulsar(el.getAttribute('data-tecla') || ''));
    });

    marco.querySelectorAll<HTMLElement>('[data-dialogo]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-dialogo'));
        const hit = dialogos[idx];
        if (!hit) return;
        aviso('Abriendo escena de «' + hit.title + '»…');
        api.ficha(hit.itemId)
          .then((f) => pantallaReproductor(f, hit.fileId, hit.episodeId, Math.max(0, Math.floor(hit.startMs / 1000) - 2)))
          .catch(() => aviso('No se pudo abrir la escena'));
      });
    });

    // Al volver de una ficha, a la tarjeta que se pulsó; si no, donde estaba
    // el foco antes de repintar; si no, la primera tecla.
    const volver = claveFoco
      ? marco.querySelector<HTMLElement>('[data-tecla="' + claveFoco + '"]') ||
        marco.querySelector<HTMLElement>('[data-id="' + claveFoco + '"]') ||
        marco.querySelector<HTMLElement>('[data-dialogo="' + claveFoco + '"]')
      : focoBuscar
        ? marco.querySelector<HTMLElement>('[data-id="' + focoBuscar + '"]')
        : null;
    ponerFocoBuscar(null);
    enfocar(volver || marco.querySelector<HTMLElement>('[data-tecla]'));
    alPulsar(manejar);
  };

  const buscar = () => {
    const propia = ++buscando;
    const q = consulta.trim();
    if (q.length < 2) {
      resultados = [];
      dialogos = [];
      pintarTodo();
      return;
    }
    api
      .buscar(q)
      .then((r) => {
        // Llegó tarde: hay una búsqueda más nueva, o ya se ha salido del buscador (repintarlo taparía la ficha).
        if (propia !== buscando || turno !== turnoPantalla) return;
        resultados = r.items;
        pintarTodo();
      })
      .catch(() => undefined);

    if (q.length >= 3) {
      api
        .buscarDialogo(q)
        .then((r) => {
          if (propia !== buscando || turno !== turnoPantalla) return;
          dialogos = r.hits || [];
          pintarTodo();
        })
        .catch(() => undefined);
    } else {
      dialogos = [];
    }
  };

  const pulsar = (tecla: string) => {
    if (tecla === 'ESPACIO') consulta += ' ';
    else if (tecla === 'BORRAR') consulta = consulta.slice(0, -1);
    else consulta += tecla;
    buscar();
  };

  const manejar = (tecla: number) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      const foco = actual();
      if (foco && foco.closest('.rejilla, .dialogos-busqueda')) {
        const primeraTecla = marco.querySelector<HTMLElement>('[data-tecla]');
        if (primeraTecla) {
          enfocar(primeraTecla);
          return true;
        }
      }
      return atrasHaciaMenu();
    }
    return false;
  };

  pintarTodo();
  if (consulta.length >= 2) buscar();
}
