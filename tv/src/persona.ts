/** La pantalla de una persona del reparto. */
import { api, imagen } from './api.ts';
import { enfocar, alPulsar, TECLA } from './nav.ts';
import { esc, marco } from './comun.ts';
import { pintar, pintarCargando } from './menu.ts';
import { entrarEn, turnoPantalla } from './volver.ts';
import { conectarTarjetas, tarjeta } from './tarjetas.ts';
import { pantallaPortada } from './portada.ts';
import { pantallaFicha } from './ficha.ts';
import { dialogoBio } from './dialogos.ts';

export async function pantallaPersona(id: number, volverA?: number | (() => void) | null) {
  entrarEn('persona-' + id, () => void pantallaPersona(id, volverA));
  const turno = turnoPantalla;
  pintarCargando(null);
  const volverFn = () => {
    if (typeof volverA === 'function') volverA();
    else if (volverA) void pantallaFicha(volverA);
    else void pantallaPortada();
  };
  let persona;
  try {
    persona = await api.persona(id);
    if (turno !== turnoPantalla) return;
  } catch (e) {
    if (turno !== turnoPantalla) return;
    pintar(null, '<div class="vacio">No se pudo abrir la ficha de esa persona.' +
      '<div class="acciones" data-bloque>' +
      '<button class="boton primario" data-nav data-reintentar>Reintentar</button>' +
      '<button class="boton" data-nav data-volver>Volver</button>' +
      '</div></div>');
    const bReintentar = marco.querySelector<HTMLElement>('[data-reintentar]');
    const bVolver = marco.querySelector<HTMLElement>('[data-volver]');
    if (bReintentar) bReintentar.addEventListener('click', () => void pantallaPersona(id, volverA));
    if (bVolver) bVolver.addEventListener('click', volverFn);
    enfocar(bReintentar || bVolver);
    alPulsar((tecla) => (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE ? (volverFn(), true) : false));
    return;
  }

  const d = persona.detalle;
  const anyos = (fecha: string | null | undefined) => (fecha ? fecha.slice(0, 4) : '');
  const vida = d && d.birthday ? anyos(d.birthday) + (d.deathday ? ' – ' + anyos(d.deathday) : '') : '';
  const datos = [vida, d && d.birthplace ? d.birthplace : ''].filter(Boolean).join('  ·  ');

  // La foto de TMDb suele ser más reciente que la que quedó guardada al
  // scrapear la película, que es de la que se queja todo el mundo en Plex.
  // La de TMDb, por el servidor: la tele no carga https y la ficha de 37.000 actores salía sin foto. Las de Wikimedia
  // (unas 30) se quedan con la guardada, que el proxy de arte es solo para administradores.
  const deTmdb = d && d.profile && /^https:\/\/image\.tmdb\.org\//.test(d.profile) ? imagen.externa(d.profile) : '';
  const foto = deTmdb || (persona.has_thumb ? imagen.persona(id, 600) : '');

  const cuerpo =
    '<div class="persona-ficha" data-bloque>' +
    '<div class="persona-foto' + (foto ? ' con-foto" data-nav role="button" tabindex="0' : '') + '">' + (foto ? '<img src="' + esc(foto) + '" alt="">' : '') + '</div>' +
    '<div class="persona-datos">' +
    '<h1>' + esc(persona.name) + '</h1>' +
    (datos ? '<p class="persona-vida">' + esc(datos) + '</p>' : '') +
    (d && d.biography ? '<div class="persona-bio" data-nav role="button" tabindex="0">' + esc(d.biography.replace(/\*+([^*]+)\*+/g, '$1')) + '</div>' : '') +
    '<p class="persona-cuenta">' + persona.credits.length + ' títulos en tu biblioteca</p>' +
    '</div></div>' +
    '<div class="rejilla" data-bloque>' + persona.credits.map(tarjeta).join('') + '</div>';

  pintar(null, cuerpo);
  conectarTarjetas();

  const bioTexto = d && d.biography ? d.biography.replace(/\*+([^*]+)\*+/g, '$1') : '';
  const abrirBio = () => {
    dialogoBio(persona.name, 'Biografía', bioTexto, foto);
  };

  const elBio = marco.querySelector<HTMLElement>('.persona-bio');
  if (elBio) {
    elBio.addEventListener('click', abrirBio);
  }

  const elFoto = marco.querySelector<HTMLElement>('.persona-foto.con-foto');
  if (elFoto) {
    elFoto.addEventListener('click', abrirBio);
  }

  const focoInicial = marco.querySelector<HTMLElement>('.rejilla [data-nav]') || marco.querySelector<HTMLElement>('.persona-bio');
  enfocar(focoInicial);
  // Volver debe devolverte a la película desde la que entraste, no al inicio.
  alPulsar((tecla) => {
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      volverFn();
      return true;
    }
    return false;
  });
}
