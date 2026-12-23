/** Ventanas sueltas que usan varias pantallas: sinopsis, biografía, reseña, confirmar y lista de opciones. */
import { indexar, actual, manejadorActual, enfocar, alPulsar, TECLA } from './nav.ts';
import { esc, marco } from './comun.ts';
import { tr } from './i18n.ts';

/** Pregunta antes de algo irreversible. «Volver» del mando cancela. */
export function confirmar(titulo: string, detalle: string, alAceptar: () => void, si = 'Sí, eliminar') {
  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel"><h3>' + esc(titulo) + '</h3><p class="dato">' + esc(detalle) + '</p>' +
    '<button class="linea" data-nav data-cancelar>' + tr('Cancelar', 'Cancel') + '</button>' +
    '<button class="linea peligro" data-nav data-aceptar>' + esc(si) + '</button></div>';
  marco.appendChild(capa);
  indexar();
  const anterior = actual();
  // El mando vuelve a quien lo tenía, no a la portada: cancelar un borrado y
  // pulsar Volver te sacaba al inicio desde cualquier sitio.
  const teclasAntes = manejadorActual();
  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    indexar();
    enfocar(anterior);
    alPulsar(teclasAntes);
  };
  const bCancelar = capa.querySelector<HTMLElement>('[data-cancelar]');
  const bAceptar = capa.querySelector<HTMLElement>('[data-aceptar]');
  if (bCancelar) bCancelar.addEventListener('click', cerrar);
  if (bAceptar) bAceptar.addEventListener('click', () => { cerrar(); alAceptar(); });
  enfocar(bCancelar);
  alPulsar((tecla) => { if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) { cerrar(); return true; } return false; });
}

export type OpcionLista = { valor: number; texto: string; nota?: string };

/** ¿Se queda texto fuera de las líneas que enseña? Los 4 px descartan el redondeo de alturas. */
export function seCorta(el: HTMLElement): boolean {
  return el.scrollHeight - el.clientHeight > 4;
}

/**
 * La sinopsis entera, en grande, sobre la ficha. El 77 % de los títulos (1.452 de 1.889, 23/12/2026) tiene más texto del que
 * cabe en las tres líneas de la ficha. Si aun así no cabe, arriba y abajo lo deslizan (con `transform`, no a saltos).
 */
export function dialogoSinopsis(d: { titulo: string; datos: string[]; texto: string; pie: string; foto: string }) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();
  const capa = document.createElement('div');
  capa.className = 'capa capa-sinopsis';
  capa.innerHTML =
    '<div class="panel-sinopsis' + (d.foto ? '' : ' sin-foto') + '">' +
    (d.foto ? '<img class="sinopsis-poster" decoding="async" src="' + esc(d.foto) + '" alt="">' : '') +
    '<div class="sinopsis-lado">' +
    '<h3>' + esc(d.titulo) + '</h3>' +
    '<div class="sinopsis-datos">' + d.datos.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' +
    '<div class="sinopsis-ventana"><div class="sinopsis-texto">' + esc(d.texto) + '</div></div>' +
    (d.pie ? '<div class="sinopsis-pie">' + esc(d.pie) + '</div>' : '') +
    '<div class="sinopsis-ayuda"></div>' +
    '</div></div>';
  marco.appendChild(capa);

  const ventana = capa.querySelector<HTMLElement>('.sinopsis-ventana')!;
  const texto = capa.querySelector<HTMLElement>('.sinopsis-texto')!;
  const maximo = Math.max(0, texto.offsetHeight - ventana.offsetHeight);
  capa.querySelector<HTMLElement>('.sinopsis-ayuda')!.textContent = (maximo ? '▲ ▼ para seguir leyendo · ' : '') + 'OK o Volver para cerrar';
  let y = 0;
  const mover = (a: number) => {
    y = Math.max(0, Math.min(maximo, a));
    texto.style.transform = 'translate3d(0,' + -y + 'px,0)';
    ventana.classList.toggle('queda-arriba', y > 0);
    ventana.classList.toggle('queda-abajo', y < maximo);
  };
  mover(0);

  let cerrada = false;
  const cerrar = () => {
    if (cerrada) return;
    cerrada = true;
    capa.classList.add('cerrando');
    window.setTimeout(() => { if (capa.parentElement) capa.parentElement.removeChild(capa); }, 150);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };
  alPulsar((tecla, e) => {
    if (tecla === TECLA.ABAJO) mover(y + 132);
    else if (tecla === TECLA.ARRIBA) mover(y - 132);
    // Con OK mantenido, la repetición de la tecla cerraba la ventana recién abierta.
    else if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || (tecla === TECLA.ENTRAR && !e.repeat)) cerrar();
    return true;
  });
}

/** Modal inmersivo para leer la biografía de un actor con su foto grande fija al lado. */
export function dialogoBio(autor: string, fuente: string, contenido: string, fotoUrl?: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-bio' + (fotoUrl ? ' con-foto' : '') + '">' +
    (fotoUrl
      ? '<div class="bio-modal-foto-wrap"><img src="' + esc(fotoUrl) + '" class="bio-modal-foto" alt="" /></div>'
      : '') +
    '<div class="bio-modal-info">' +
    '<h3>' + esc(autor) + (fuente ? '<span class="nota-linea">' + esc(fuente) + '</span>' : '') + '</h3>' +
    '<div class="bio-modal-scroll">' +
    (contenido ? '<div class="resena-modal-cuerpo">' + esc(contenido) + '</div>' : '<p class="vacio-modal">Sin biografía disponible</p>') +
    '</div>' +
    '<p class="pista-ayuda">Enter o Volver para cerrar</p>' +
    '</div>' +
    '</div>';
  marco.appendChild(capa);

  const scrollEl = (capa.querySelector<HTMLElement>('.bio-modal-scroll') || capa.querySelector<HTMLElement>('.panel'))!;
  scrollEl.scrollTop = 0;

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  alPulsar((tecla, e) => {
    if (tecla === TECLA.ENTRAR && e.repeat) return true; // OK mantenido: la repetición la cerraba nada más abrirse
    if (tecla === TECLA.ABAJO) { scrollEl.scrollTop += 90; return true; }
    if (tecla === TECLA.ARRIBA) { scrollEl.scrollTop -= 90; return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}

/** Modal para leer una reseña completa con el mando. */
export function dialogoResena(autor: string, fuente: string, contenido: string) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  const capa = document.createElement('div');
  capa.className = 'capa';
  capa.innerHTML =
    '<div class="panel panel-resena">' +
    '<h3>' + esc(autor) + (fuente ? '<span class="nota-linea">' + esc(fuente) + '</span>' : '') + '</h3>' +
    '<div class="resena-modal-cuerpo">' + esc(contenido) + '</div>' +
    '<p class="pista-ayuda">Enter o Volver para cerrar</p>' +
    '</div>';
  marco.appendChild(capa);

  const panel = capa.querySelector<HTMLElement>('.panel')!;
  panel.scrollTop = 0;

  const cerrar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  alPulsar((tecla, e) => {
    if (tecla === TECLA.ENTRAR && e.repeat) return true;
    if (tecla === TECLA.ABAJO) { panel.scrollTop += 80; return true; }
    if (tecla === TECLA.ARRIBA) { panel.scrollTop -= 80; return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE || tecla === TECLA.ENTRAR) {
      cerrar();
      return true;
    }
    return true;
  });
}

export function menuLista(
  titulo: string,
  opciones: OpcionLista[],
  elegida: number,
  alElegir: (valor: number) => void,
  alCerrar?: () => void,
  anclaX?: number,
) {
  const teclasAntes = manejadorActual();
  const focoAntes = actual();

  /*
   * `anclaX`: menú pequeño del reproductor (03/12/2026), encima del botón pulsado y sin oscurecer la pantalla; el vídeo
   * sigue a la vista. Sin él, el panel de siempre en el centro con la capa oscura.
   */
  const compacto = anclaX !== undefined;
  const capa = document.createElement('div');
  capa.className = compacto ? 'capa capa-compacta' : 'capa';
  capa.innerHTML =
    '<div class="panel' + (compacto ? ' panel-compacto' : '') + '"' +
    (compacto ? ' style="left: ' + Math.max(60, Math.min(1920 - 620, Math.round(anclaX as number) - 20)) + 'px"' : '') +
    '><h3>' + esc(titulo) + '</h3>' +
    opciones
      .map(
        (o) =>
          '<button class="linea' + (o.valor === elegida ? ' elegida' : '') + '">' +
          esc(o.texto) +
          (o.nota ? '<span class="nota-linea">' + esc(o.nota) + '</span>' : '') +
          '</button>',
      )
      .join('') +
    '</div>';
  marco.appendChild(capa);

  const lineas: HTMLElement[] = [];
  capa.querySelectorAll<HTMLElement>('.linea').forEach((el) => lineas.push(el));
  let i = 0;
  for (let n = 0; n < opciones.length; n++) if (opciones[n].valor === elegida) i = n;

  const pintarFoco = () => {
    for (let n = 0; n < lineas.length; n++) {
      if (n === i) lineas[n].classList.add('enfocado');
      else lineas[n].classList.remove('enfocado');
    }
    if (lineas[i]) lineas[i].scrollIntoView({ block: 'nearest' });
  };
  pintarFoco();

  const quitar = () => {
    if (capa.parentElement) capa.parentElement.removeChild(capa);
    alPulsar(teclasAntes);
    if (focoAntes) enfocar(focoAntes);
  };

  const seleccionar = (idx: number) => {
    const v = opciones[idx]?.valor;
    if (v !== undefined) {
      quitar();
      alElegir(v);
    }
  };

  lineas.forEach((b, n) => {
    b.addEventListener('click', () => seleccionar(n));
  });

  alPulsar((tecla) => {
    if (tecla === TECLA.ABAJO) { i = Math.min(lineas.length - 1, i + 1); pintarFoco(); return true; }
    if (tecla === TECLA.ARRIBA) { i = Math.max(0, i - 1); pintarFoco(); return true; }
    if (tecla === TECLA.ENTRAR) { seleccionar(i); return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      quitar();
      if (alCerrar) alCerrar();
      return true;
    }
    return true;
  });
}
