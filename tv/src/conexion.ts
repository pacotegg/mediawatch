/** Conectar con el servidor y entrar con un perfil. */
import { token, imagen, servidor, api, guardarToken, guardarServidor } from './api.ts';
import { indexar, enfocar, enfocables, alPulsar, TECLA } from './nav.ts';
import { quitarEsquema, urlServidor } from './servidor-url.ts';
import { esc, marco } from './comun.ts';
import { esperaCargando, ponerVistaPintada, temporizadorHeroe } from './menu.ts';
import { pantallaPortada } from './portada.ts';
import { pantallaAjustes } from './pantalla-ajustes.ts';
import { arrancar } from './main.ts';

function pantallaSimple(contenido: string) {
  window.clearTimeout(esperaCargando);
  ponerVistaPintada('');
  window.clearInterval(temporizadorHeroe);
  marco.innerHTML = '<div class="marco"><div class="centrado"><div class="interior">' + contenido + '</div></div></div>';
  indexar();
}

/*
 * Cada vez que se abre esta pantalla se invalida el sondeo de la anterior: si
 * no, «Reintentar» o volver atrás dejaban sondeos vivos que podían cambiar de
 * usuario a destiempo.
 */
let generacionEmparejado = 0;

export async function pantallaConexion() {
  const gen = ++generacionEmparejado;
  // Con sesión abierta es que se viene de «Cambiar de usuario»: la sesión no
  // se suelta hasta entrar con otro perfil, y Atrás vuelve a la app.
  const cambiando = !!token();
  let perfiles: { id: number; name: string; has_pin: number; pin_len?: number | null }[] = [];
  let codigoActual = '';
  const dibujar = (codigo: string | null, estado: string, url?: string) => {
    pantallaSimple(
      '<h1 class="marca">Media Watch</h1>' +
        (codigo
          ? '<p class="sub">Apunta con la cámara del móvil a este código.<br>Se empareja solo, no hay que escribir nada.</p>' +
            (url ? '<div class="qr"><img src="' + esc(imagen.qr(url)) + '" alt=""></div>' : '') +
            '<p class="sub" style="margin-top:22px;font-size:22px">O escribe <b>' + codigo + '</b> en Ajustes → Biblioteca → Emparejar televisión</p>'
          : '<p class="sub">' + esc(estado) + '</p>') +
        (codigo && perfiles.length
          ? '<div class="perfiles">' +
            perfiles.map((p) => '<button class="boton" data-nav data-perfil="' + p.id + '">' + esc(p.name) + (p.has_pin ? ' (PIN)' : '') + '</button>').join('') +
            '</div>'
          : '') +
        '<div><button class="boton primario" data-nav data-reintentar>Reintentar</button>' +
        '<button class="boton" data-nav data-cambiar>Cambiar servidor</button></div>' +
        '<p class="pie">Servidor: ' + esc(servidor()) + '</p>',
    );
    const r = marco.querySelector<HTMLElement>('[data-reintentar]');
    if (r) r.addEventListener('click', () => void pantallaConexion());
    marco.querySelectorAll<HTMLElement>('[data-perfil]').forEach((el) => {
      el.addEventListener('click', () => {
        const p = perfiles.find((x) => String(x.id) === el.getAttribute('data-perfil'));
        if (p) pantallaPinEmparejar(p, codigoActual);
      });
    });
    const c = marco.querySelector<HTMLElement>('[data-cambiar]');
    if (c) c.addEventListener('click', () => pantallaServidor());
    enfocar(enfocables()[0]);
    alPulsar((t) => {
      if (cambiando && (t === TECLA.ATRAS || t === TECLA.ESCAPE)) {
        generacionEmparejado++;
        void pantallaPortada();
        return true;
      }
      return false;
    });
  };

  dibujar(null, 'Conectando…');

  try {
    // 24 bytes al azar, solo en memoria de esta pantalla: es lo que impide que otro recoja el token de esta tele.
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    const secreto = Array.prototype.map.call(bytes, (b: number) => ('0' + b.toString(16)).slice(-2)).join('');
    const inicio = await api.iniciarEmparejado(secreto);
    codigoActual = inicio.code;
    perfiles = await api.perfiles().then((r) => r.users).catch(() => []);
    dibujar(inicio.code, '', inicio.url);

    const desde = Date.now();
    const sondear = async () => {
      if (gen !== generacionEmparejado) return;
      if (Date.now() - desde > inicio.expiresInSeconds * 1000) {
        dibujar(null, 'El código ha caducado. Pulsa Reintentar para generar otro.');
        return;
      }
      try {
        const estado = await api.comprobarEmparejado(inicio.code, secreto);
        if (estado.paired && estado.token) {
          guardarToken(estado.token);
          void arrancar();
          return;
        }
      } catch (e) {
        /* aún sin emparejar */
      }
      setTimeout(() => void sondear(), 2000);
    };
    setTimeout(() => void sondear(), 2000);
  } catch (e) {
    dibujar(null, 'No se encuentra el servidor. Comprueba que el HTPC está encendido.');
  }
}

/*
 * PIN con teclado en pantalla: los mandos de ahora no traen números. Si el
 * servidor sabe cuántas cifras tiene (`pin_len`, se aprende la primera vez que
 * se acierta), se entra solo al teclear la última: un único intento, así que
 * el freno de cinco fallos no se resiente. Si no lo sabe, con «Entrar».
 *
 * Se pinta una vez y al teclear solo se cambian los puntos: repintar entero
 * movía el foco a la primera tecla en cada cifra.
 */
function pantallaPinEmparejar(perfil: { id: number; name: string; has_pin: number; pin_len?: number | null }, codigo: string) {
  let valor = '';
  let enviando = false;
  const largo = perfil.pin_len && perfil.pin_len > 0 ? perfil.pin_len : 0;

  const puntos = () => {
    const caja = marco.querySelector<HTMLElement>('[data-puntos-pin]');
    if (!caja) return;
    const total = largo || valor.length;
    let html = '';
    for (let i = 0; i < total; i++) html += '<i' + (i < valor.length ? ' class="lleno"' : '') + '></i>';
    caja.innerHTML = html;
  };

  const aviso = (texto: string) => {
    const p = marco.querySelector<HTMLElement>('[data-aviso-pin]');
    if (p) p.textContent = texto;
  };

  const enviar = () => {
    if (enviando) return;
    enviando = true;
    api
      .emparejarConPin(codigo, perfil.id, valor)
      .then(() => pantallaSimple('<h1 class="marca">Media Watch</h1><p class="sub">Entrando como ' + esc(perfil.name) + '…</p>'))
      .catch((e) => {
        enviando = false;
        valor = '';
        puntos();
        const m = e && (e as Error).message ? (e as Error).message : '';
        aviso(/intentos/i.test(m) ? m : 'PIN incorrecto o código caducado. Vuelve a intentarlo.');
      });
  };

  const anadir = (cifra: string) => {
    if (enviando || valor.length >= 12) return;
    valor += cifra;
    aviso('');
    puntos();
    if (largo && valor.length === largo) enviar();
  };

  const borrar = () => {
    if (enviando) return;
    valor = valor.slice(0, -1);
    puntos();
  };

  if (!perfil.has_pin) {
    enviar();
    return;
  }

  const tecla = (atributo: string, texto: string, clase = '') =>
    '<button class="tecla' + clase + '" data-nav ' + atributo + '>' + texto + '</button>';
  pantallaSimple(
    '<h1 class="marca">' + esc(perfil.name) + '</h1>' +
      '<p class="sub">' + (largo ? 'Escribe tu PIN.' : 'Escribe tu PIN y pulsa «Entrar».') + '</p>' +
      '<div class="puntos-pin" data-puntos-pin></div>' +
      '<div class="teclado-pin">' +
      ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((c) => tecla('data-cifra="' + c + '"', c)).join('') +
      tecla('data-borrar', 'Borrar', ' texto') +
      tecla('data-cifra="0"', '0') +
      tecla('data-entrar', 'Entrar', ' texto') +
      '</div>' +
      '<p class="sub" data-aviso-pin></p>' +
      '<div><button class="boton" data-nav data-volver>Volver</button></div>',
  );
  puntos();
  marco.querySelectorAll<HTMLElement>('[data-cifra]').forEach((el) => {
    el.addEventListener('click', () => anadir(el.getAttribute('data-cifra') || ''));
  });
  const b = marco.querySelector<HTMLElement>('[data-borrar]');
  if (b) b.addEventListener('click', borrar);
  const en = marco.querySelector<HTMLElement>('[data-entrar]');
  if (en) en.addEventListener('click', () => { if (valor.length > 0) enviar(); });
  const v = marco.querySelector<HTMLElement>('[data-volver]');
  if (v) v.addEventListener('click', () => void pantallaConexion());
  enfocar(marco.querySelector<HTMLElement>('[data-cifra="1"]'));

  alPulsar((t) => {
    // Los números del mando, en los que los tengan, siguen valiendo.
    if (t >= 48 && t <= 57) {
      anadir(String(t - 48));
      return true;
    }
    if (t === TECLA.ATRAS || t === TECLA.ESCAPE) {
      if (valor.length === 0) void pantallaConexion();
      else borrar();
      return true;
    }
    return false;
  });
}

export function pantallaServidor() {
  let valor = quitarEsquema(servidor());
  const volverA = () => (token() ? pantallaAjustes('sistema') : void pantallaConexion());
  const CARACTERES = 'abcdefghijklmnopqrstuvwxyz0123456789.-:'.split('');

  // Se pinta una vez y al teclear solo cambia la caja: repintar entero devolvía el foco a la primera tecla.
  const caja = () => {
    const c = marco.querySelector<HTMLElement>('[data-entrada-servidor]');
    if (c) c.textContent = (urlServidor(valor || 'a').indexOf('http://') === 0 ? 'http://' : 'https://') + valor;
  };
  const anadir = (c: string) => { if (valor.length < 80) { valor += c; caja(); } };
  const borrar = () => { valor = valor.slice(0, -1); caja(); };

  pantallaSimple(
    '<h1 class="marca">Dirección del servidor</h1>' +
      '<p class="sub">Una IP va por http; un nombre con letras, por https.</p>' +
      '<div class="entrada" data-entrada-servidor></div>' +
      '<div class="teclado">' +
      CARACTERES.map((c) => '<button class="tecla" data-nav data-car="' + c + '">' + c + '</button>').join('') +
      '<button class="tecla ancha" data-nav data-borrar>borrar</button>' +
      '</div>' +
      '<div><button class="boton primario" data-nav data-guardar>Guardar</button>' +
      '<button class="boton" data-nav data-volver>Volver</button></div>',
  );
  caja();
  marco.querySelectorAll<HTMLElement>('[data-car]').forEach((el) => {
    el.addEventListener('click', () => anadir(el.getAttribute('data-car') || ''));
  });
  const bo = marco.querySelector<HTMLElement>('[data-borrar]');
  if (bo) bo.addEventListener('click', borrar);
  const g = marco.querySelector<HTMLElement>('[data-guardar]');
  if (g) {
    g.addEventListener('click', () => {
      if (!valor) return;
      guardarServidor(urlServidor(valor));
      void arrancar();
    });
  }
  const v = marco.querySelector<HTMLElement>('[data-volver]');
  if (v) v.addEventListener('click', volverA);
  enfocar(marco.querySelector<HTMLElement>('[data-car="a"]'));

  alPulsar((tecla) => {
    if (tecla >= 48 && tecla <= 57) { anadir(String(tecla - 48)); return true; }
    if (tecla >= 65 && tecla <= 90) { anadir(String.fromCharCode(tecla + 32)); return true; }
    if (tecla === 190 || tecla === 110) { anadir('.'); return true; }
    if (tecla === 189 || tecla === 109) { anadir('-'); return true; }
    if (tecla === 186 || tecla === 59) { anadir(':'); return true; }
    if (tecla === TECLA.ATRAS || tecla === TECLA.ESCAPE) {
      if (valor.length === 0) {
        volverA();
        return true;
      }
      borrar();
      return true;
    }
    return false;
  });
}
