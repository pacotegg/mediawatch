/* Reproductor: aviso de edad al empezar. */
import type { Ficha } from './api.ts';
import { ajustes } from './ajustes.ts';
import { esc } from './comun.ts';

export function generarAvisoEdad(ficha: Ficha): { badge: string; motivos: string[] } {
  const m = (ficha.mpaa || '').toUpperCase();
  const es = ajustes().idiomaInterfaz === 'es';
  let badge = '12';
  let cat = '12';

  if (m.indexOf('18') >= 0 || m.indexOf('NC-17') >= 0 || m.indexOf('TV-MA') >= 0 || m.indexOf('R ') >= 0 || m.endsWith(' R') || m.indexOf('ADULTO') >= 0) {
    cat = '18';
    badge = es ? '18' : (m.indexOf('TV-MA') >= 0 ? 'TV-MA' : m.indexOf('NC-17') >= 0 ? 'NC-17' : '18+');
  } else if (m.indexOf('16') >= 0 || m.indexOf('TV-14') >= 0) {
    cat = '16';
    badge = es ? '16' : (m.indexOf('TV-14') >= 0 ? 'TV-14' : '16+');
  } else if (m.indexOf('12') >= 0 || m.indexOf('13') >= 0 || m.indexOf('PG-13') >= 0) {
    cat = '12';
    badge = es ? '12' : (m.indexOf('PG-13') >= 0 ? 'PG-13' : '12+');
  } else if (m.indexOf('7') >= 0 || m.indexOf('PG') >= 0 || m.indexOf('TV-PG') >= 0 || m.indexOf('TV-Y7') >= 0) {
    cat = '7';
    badge = es ? '7' : (m.indexOf('TV-PG') >= 0 ? 'TV-PG' : 'PG');
  } else if (m.indexOf('TP') >= 0 || m.indexOf('APTA') >= 0 || m.indexOf(':A') >= 0 || m.startsWith('G') || m.indexOf('TV-G') >= 0 || m.indexOf('TV-Y') >= 0) {
    cat = 'TP';
    badge = es ? 'TP' : (m.indexOf('TV-G') >= 0 ? 'TV-G' : 'G');
  } else {
    const g = (ficha.genres || []).map((x) => x.toLowerCase());
    if (g.some((x) => x.indexOf('terror') >= 0 || x.indexOf('crimen') >= 0)) {
      cat = '16';
      badge = es ? '16' : '16+';
    } else {
      cat = '12';
      badge = es ? '12' : '12+';
    }
  }

  const generos = (ficha.genres || []).map((x) => x.toLowerCase());
  const motivos: string[] = [];

  if (cat === '18') {
    if (generos.some((g) => g.indexOf('terror') >= 0 || g.indexOf('misterio') >= 0)) {
      motivos.push(es ? 'Terror y escenas perturbadoras' : 'Horror and intense fear');
    }
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('bélic') >= 0 || g.indexOf('belic') >= 0)) {
      motivos.push(es ? 'Violencia gráfica y explícita' : 'Graphic violence');
    } else {
      motivos.push(es ? 'Violencia y tensión intensa' : 'Intense violence and gore');
    }
    motivos.push(es ? 'Lenguaje inapropiado fuerte' : 'Strong language');
    if (motivos.length < 3) motivos.push(es ? 'Temas sugerentes para adultos' : 'Mature thematic content');
  } else if (cat === '16') {
    if (generos.some((g) => g.indexOf('terror') >= 0)) {
      motivos.push(es ? 'Terror y suspense psicológico' : 'Horror and psychological suspense');
    } else if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('crimen') >= 0)) {
      motivos.push(es ? 'Violencia y acción continuada' : 'Action violence');
    } else {
      motivos.push(es ? 'Violencia moderada' : 'Moderate violence');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor adulto' : 'Adult humour');
    motivos.push(es ? 'Lenguaje soez' : 'Coarse language');
    if (motivos.length < 3) motivos.push(es ? 'Situaciones de conflicto y tensión' : 'Suggestive material');
  } else if (cat === '12') {
    if (generos.some((g) => g.indexOf('acci') >= 0 || g.indexOf('aventur') >= 0)) {
      motivos.push(es ? 'Violencia fantástica y acción' : 'Action and fantasy violence');
    } else {
      motivos.push(es ? 'Tensión dramática moderada' : 'Moderate thematic elements');
    }
    if (generos.some((x) => x.indexOf('comedia') >= 0 || x.indexOf('humor') >= 0)) motivos.splice(0, 1, es ? 'Humor y situaciones cómicas' : 'Comedic situations');
    motivos.push(es ? 'Lenguaje moderado' : 'Mild coarse language');
  } else if (cat === '7') {
    motivos.push(es ? 'Violencia fantástica leve' : 'Mild fantasy action');
    motivos.push(es ? 'Situaciones de leve inquietud' : 'Mild peril and mischief');
  } else {
    motivos.push(es ? 'Apto para todos los públicos' : 'General audiences');
    motivos.push(es ? 'Entretenimiento para toda la familia' : 'Family friendly entertainment');
  }
  return { badge, motivos: motivos.slice(0, 3) };
}

export function mostrarAvisoEdad(ficha: Ficha, cont: HTMLElement) {
  // Sin calificación real no hay aviso: antes se inventaba un «12» con «Tensión dramática moderada» (visto en monólogos de humor).
  if (!ficha.mpaa || !String(ficha.mpaa).trim()) return;
  const { badge, motivos } = generarAvisoEdad(ficha);
  const div = document.createElement('div');
  div.className = 'aviso-edad-reproductor';
  div.innerHTML =
    '<div class="aviso-edad-icono">' + esc(badge) + '</div>' +
    '<div class="aviso-edad-separador"></div>' +
    '<div class="aviso-edad-textos">' +
    motivos.map((m) => '<span class="aviso-edad-motivo">' + esc(m) + '</span>').join('') +
    '</div>';
  cont.appendChild(div);
  window.setTimeout(() => {
    if (div.parentElement) div.parentElement.removeChild(div);
  }, 5500);
}
