/*
 * El gestor («Al día»): detectar nombres, ediciones y .nfo viejos, ponerlos al dia y sustituir una version. Todo con datos y biblioteca temporales.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'mediawatch-gestor-'));
const datos = join(base, 'datos');
const pelis = join(base, 'peliculas');
const series = join(base, 'series');
const entrada = join(base, 'entrada');
for (const d of [datos, pelis, series, entrada]) mkdirSync(d);
process.env.MEDIAWATCH_DATA_DIR = datos;
writeFileSync(join(datos, 'config.json'), JSON.stringify({
  libraries: [{ name: 'Pelis', path: pelis, kind: 'movie' }, { name: 'Series', path: series, kind: 'show' }],
  fuentesScraper: [{ name: 'Entrada', path: entrada, kind: 'movie' }], transcodeDir: join(base, 'tmp'),
}));
const { scanLibrary } = await import('../src/scanner/scan.ts');
const { config } = await import('../src/config.ts');
const { db } = await import('../src/db.ts');
const { edicionDeNombre, sugerirEdicion } = await import('../src/scanner/ediciones.ts');
const { fusionarNfo, partirNfo } = await import('../src/scanner/nfo-fusionar.ts');
const { adoptar, descartarSugerencia, listar, planDe, ponerAlDiaUno, revisar } = await import('../src/scanner/gestor.ts');
const { formatoDeVideo } = await import('../src/scanner/nombres-tmm.ts');
const { ejecutarLote } = await import('../src/scanner/lote.ts');
const { planSustitucion, sustituir } = await import('../src/scanner/sustituir.ts');

const video = (r, mb = 6) => { mkdirSync(join(r, '..'), { recursive: true }); const fd = openSync(r, 'w'); ftruncateSync(fd, mb * 1024 * 1024); closeSync(fd); };
const nfoPeli = (titulo, anio, tmdb, extra = '') => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!--created by tinyMediaManager-->
<movie>
  <title>${titulo}</title>
  <year>${anio}</year>
  <plot>Sinopsis de ${titulo} &amp; más</plot>
  <runtime>100</runtime>
  <thumb aspect="poster">https://ejemplo/p.jpg</thumb>
  <tmdbid>${tmdb}</tmdbid>
  <uniqueid default="false" type="tmdb">${tmdb}</uniqueid>
  <uniqueid default="false" type="tvdb">39611</uniqueid>
  <genre>Terror</genre>
  <tag>alien</tag>
  <actor>
    <name>Sigourney Weaver</name>
    <role>Ripley</role>
    <profile>https://www.themoviedb.org/person/10205</profile>
  </actor>
  <dateadded>2024-01-02 03:04:05</dateadded>
  <fileinfo>
    <streamdetails>
      <video>
        <codec>h264</codec>
        <width>1920</width>
        <height>1080</height>
        <durationinseconds>6000</durationinseconds>
      </video>
      <audio>
        <codec>AC3</codec>
        <language>spa</language>
        <channels>6</channels>
      </audio>
    </streamdetails>
  </fileinfo>${extra}
</movie>
`;
const peli = (raiz, carpeta, fichero, nfo, mb) => { video(join(raiz, carpeta, fichero + '.mkv'), mb); if (nfo) writeFileSync(join(raiz, carpeta, fichero + '.nfo'), nfo); };
const id = (t) => db.prepare('SELECT id FROM items WHERE title = ?').get(t).id;
const medir = (itemId, { w = 1920, h = 1080, v = 'h264', min = 100, audios = [['ac3', 'spa', 6]], hdr = null } = {}) => {
  const f = db.prepare('SELECT id FROM media_files WHERE item_id = ?').get(itemId).id;
  db.prepare('UPDATE media_files SET width = ?, height = ?, video_codec = ?, duration = ?, hdr = ?, probed = 1 WHERE id = ?').run(w, h, v, min * 60, hdr, f);
  db.prepare('DELETE FROM audio_tracks WHERE file_id = ?').run(f);
  audios.forEach(([c, l, n], i) => db.prepare('INSERT INTO audio_tracks (file_id, idx, codec, language, channels) VALUES (?,?,?,?,?)').run(f, i + 1, c, l, n));
  return f;
};
const escanear = async () => { for (const l of config.libraries) await scanLibrary(l); };
const fila = (itemId) => listar({}).items.find((x) => x.id === itemId);

before(async () => {
  peli(pelis, 'Aliens (1986)', 'Aliens (1986) 1080p AC3', nfoPeli('Aliens', 1986, 679));
  peli(pelis, 'Troya - Directorˈs Cut (2004)', 'Troya - Directorˈs Cut (2004) 1080p AC3', nfoPeli('Troya', 2004, 652));
  peli(pelis, 'Gladiator (2000)', 'Gladiator (2000) 1080p AC3', nfoPeli('Gladiator', 2000, 98));
  peli(pelis, 'Al dia (2001)', 'Al dia (2001) 1080p AC3', nfoPeli('Al dia', 2001, 1));
  const s = join(series, 'Serie (2010)');
  video(join(s, 'Season 1', 'Serie - S01E01 - Piloto.mkv'));
  writeFileSync(join(s, 'tvshow.nfo'), '<tvshow>\n  <title>Serie</title>\n  <year>2010</year>\n  <tmdbid>77</tmdbid>\n  <tag>cosa</tag>\n</tvshow>\n');
  writeFileSync(join(s, 'Season 1', 'Serie - S01E01 - Piloto.nfo'), '<episodedetails>\n  <title>Piloto</title>\n  <showtitle>Serie</showtitle>\n  <season>1</season>\n  <episode>1</episode>\n  <plot>Empieza</plot>\n  <epbookmark>3</epbookmark>\n</episodedetails>\n');
  await escanear();
  for (const t of ['Aliens', 'Troya', 'Gladiator', 'Al dia']) medir(id(t));
  // Duracion oficial ya sabida: las pruebas no salen a la red.
  db.prepare('UPDATE items SET duracion_oficial = 100, duracion_oficial_de = tmdb_id').run();
});
after(() => { try { db.close(); } catch { /* ya cerrada */ } rmSync(base, { recursive: true, force: true }); });

test('la edicion sale del nombre, y un guion del titulo no es una edicion', () => {
  assert.equal(edicionDeNombre('Aliens∶ El regreso - Extended Edition (1986) 2160p EAC3', 'Aliens: El regreso'), 'Extended Edition');
  assert.equal(edicionDeNombre('Troya - Directorˈs Cut (2004)', 'Troya'), 'Directorˈs Cut');
  assert.equal(edicionDeNombre("Troya (2004) {edition-Director's Cut} 2160p AC3", 'Troya'), "Director's Cut", 'formato de Plex');
  assert.equal(edicionDeNombre('John Williams - The Berlin Concert (2022)', 'John Williams - The Berlin Concert'), null);
  assert.equal(edicionDeNombre('Aliens (1986)', 'Aliens'), null);
});

test('la duracion delata otro montaje, y una copia PAL no lo es', () => {
  const s = (min, oficial, edicion = null, tituloInterno = null) => sugerirEdicion({ segundos: min * 60, oficial, edicion, tituloInterno });
  assert.deepEqual([s(156, 137).edicion, s(156, 137).confianza], ['Extended Edition', 'probable']);
  assert.deepEqual([s(116, 109, null, 'Alien Resurrection Special Edition').edicion, s(116, 109, null, 'Alien Resurrection Special Edition').confianza], ['Special Edition', 'alta']);
  assert.equal(s(101, 100), null);
  assert.equal(s(95.9, 100), null, 'PAL: un 4 % mas corta');
  assert.equal(s(160, 137, 'Extended Edition'), null, 'ya lleva su edicion');
  assert.equal(s(137, 137, 'Extended Edition').confianza, 'dudosa');
  assert.equal(s(137, 137, 'IMAX'), null, 'IMAX no alarga');
  assert.equal(s(250, 139).edicion, null, 'demasiado larga: no se propone nombre');
});

test('fusionar: lo igual sale identico, solo cambia lo distinto y lo que no gestionamos se conserva', () => {
  const viejo = nfoPeli('Aliens', 1986, 679, '\n  <raro a="x>y"><![CDATA[</movie>]]></raro>');
  assert.ok(partirNfo(viejo));
  assert.equal(fusionarNfo(viejo, viejo).xml, viejo);
  const r = fusionarNfo(viejo, viejo.replace('<width>1920</width>', '<width>3840</width>').replace(/<tag>.*<\/tag>|<thumb.*<\/thumb>|<raro.*<\/raro>/g, ''));
  assert.deepEqual(r.cambios, ['datos técnicos']);
  for (const x of ['<width>3840</width>', '<tag>alien</tag>', 'type="tvdb">39611', '<profile>', '<raro a="x>y">', 'aspect="poster"']) assert.ok(r.xml.includes(x), x);
  assert.equal(fusionarNfo(r.xml, r.xml).xml, r.xml);
  const otra = nfoPeli('Otra', 1999, 5);
  assert.equal(fusionarNfo(viejo, otra).xml, otra, 'el .nfo de otro titulo no se mezcla');
  assert.ok(fusionarNfo(viejo, viejo.replace(/ {2}<plot>.*<\/plot>\n/, '')).xml.includes('Sinopsis de Aliens'), 'un hueco de la base no borra nada');
});

test('renombrar en lote conserva la edicion', async () => {
  const t = id('Troya');
  medir(t, { w: 3840, h: 2160, v: 'hevc', audios: [['eac3', 'spa', 6]] });
  const [r] = await ejecutarLote([t], { copiarArte: false });
  assert.equal(r.ok, true, r.error);
  assert.ok(existsSync(join(pelis, "Troya (2004) {edition-Director's Cut}", "Troya (2004) {edition-Director's Cut} 2160p EAC3.mkv")));
});

test('revisar: lista lo viejo con su motivo y deja fuera lo que esta al dia', async () => {
  medir(id('Aliens'), { w: 3840, h: 2160, v: 'hevc', audios: [['eac3', 'spa', 6]] });
  medir(id('Gladiator'), { min: 116 });
  adoptar();
  await revisar();
  assert.deepEqual(fila(id('Aliens')).motivos.sort(), ['audio', 'nfo', 'resolucion']);
  assert.equal(fila(id('Aliens')).nuevo, 'Aliens (1986) 2160p EAC3');
  assert.equal(fila(id('Gladiator')).sugerencia.edicion, 'Extended Edition');
  assert.equal(fila(id('Al dia')), undefined, JSON.stringify(fila(id('Al dia'))));
  assert.ok(existsSync(join(pelis, 'Aliens (1986)', 'Aliens (1986) 1080p AC3.mkv')), 'revisar no toca nada');
});

test('poner al dia renombra, reescribe el .nfo sin perder nada y guarda el anterior', async () => {
  const a = id('Aliens');
  const plan = await planDe({ id: a });
  assert.ok(plan.pasos.length >= 2 && plan.nfo.length === 1);
  const r = await ponerAlDiaUno({ id: a });
  assert.equal(r.ok, true, r.error);
  const nfo = readFileSync(join(pelis, 'Aliens (1986)', 'Aliens (1986) 2160p EAC3.nfo'), 'utf8');
  for (const x of ['<width>3840</width>', '<tag>alien</tag>', '39611', '<profile>']) assert.ok(nfo.includes(x), x);
  assert.ok(readdirSync(join(pelis, '_retirados'), { recursive: true }).some((f) => String(f).endsWith('.nfo')));
  assert.equal(fila(a), undefined);
  await escanear();
  assert.equal(id('Aliens'), a, 'el escaneo siguiente conserva el titulo');
});

test('aceptar la edicion la pone en la carpeta, el fichero y el .nfo; descartarla no la vuelve a proponer', async () => {
  const g = id('Gladiator');
  const r = await ponerAlDiaUno({ id: g, edicion: 'Extended Edition' });
  assert.equal(r.ok, true, r.error);
  const dir = join(pelis, 'Gladiator (2000) {edition-Extended Edition}');
  assert.match(readFileSync(join(dir, 'Gladiator (2000) {edition-Extended Edition} 1080p AC3.nfo'), 'utf8'), /<edition>Extended Edition<\/edition>/);
  assert.equal(fila(g), undefined);
  await ponerAlDiaUno({ id: g, edicion: '' });
  assert.ok(existsSync(join(pelis, 'Gladiator (2000)')));
  assert.ok(fila(g).sugerencia);
  await descartarSugerencia(g);
  assert.equal(fila(g), undefined);
});

test('gestionado por MediaWatch: cambiar el .nfo por fuera no cambia la base, y sale como viejo', async () => {
  const s = id('Serie');
  const nfo = join(series, 'Serie (2010)', 'Season 1', 'Serie - S01E01 - Piloto.nfo');
  writeFileSync(nfo, readFileSync(nfo, 'utf8').replace('Empieza', 'Otra cosa'));
  // Un episodio NUEVO en una serie gestionada si lee su .nfo la primera vez.
  video(join(series, 'Serie (2010)', 'Season 1', 'Serie - S01E02 - Dos.mkv'));
  writeFileSync(join(series, 'Serie (2010)', 'Season 1', 'Serie - S01E02 - Dos.nfo'), '<episodedetails><title>Dos</title><season>1</season><episode>2</episode><plot>Sigue</plot></episodedetails>');
  await escanear();
  const eps = db.prepare('SELECT title, plot FROM episodes WHERE show_id = ? ORDER BY episode').all(s).map((e) => ({ ...e }));
  assert.deepEqual(eps, [{ title: 'Piloto', plot: 'Empieza' }, { title: 'Dos', plot: 'Sigue' }]);
  adoptar();
  const r = await ponerAlDiaUno({ id: s });
  assert.equal(r.ok, true, r.error);
  const t = readFileSync(nfo, 'utf8');
  assert.ok(t.includes('Empieza') && t.includes('<epbookmark>3</epbookmark>'));
});

test('lo que no se sabe de quien es no se toca: episodios dobles y dos videos para el mismo numero', async () => {
  const d = join(series, 'Dobles (2011)', 'Season 1');
  const nota = '<ratings><rating name="imdb" max="10" default="true"><value>8.1</value></rating><rating name="themoviedb" max="10"><value>7.5</value></rating></ratings>';
  const ep = (n, t) => `<episodedetails><title>${t}</title><showtitle>Dobles</showtitle><season>1</season><episode>${n}</episode>${nota}</episodedetails>\n`;
  const poner = (f, nfo) => { video(join(d, f + '.mkv')); writeFileSync(join(d, f + '.nfo'), nfo); };
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '..', 'tvshow.nfo'), '<tvshow><title>Dobles</title><year>2011</year></tvshow>');
  poner('Dobles - S01E01 S01E02 - Uno y dos', ep(1, 'Uno') + ep(2, 'Dos'));
  poner('Dobles - S01E03 - 7-37', ep(3, '7-37'));
  poner('Dobles - S01E04 - Cuatro', ep(4, 'Cuatro'));
  poner('Dobles - S01E04 - Otro cuatro', ep(4, 'Otro cuatro'));
  poner('Dobles - s01e05 - EL CINCO', ep(5, 'El cinco'));
  await escanear();
  const s = id('Dobles');
  assert.equal(db.prepare('SELECT title FROM episodes WHERE show_id = ? AND episode = 3').get(s).title, '7-37');
  const antes = readdirSync(d).map((f) => [f, f.endsWith('.nfo') ? readFileSync(join(d, f), 'utf8') : '']);
  adoptar();
  const r = await ponerAlDiaUno({ id: s });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.movidos, 0);
  assert.deepEqual(readdirSync(d).map((f) => [f, f.endsWith('.nfo') ? readFileSync(join(d, f), 'utf8') : '']), antes);
});

test('el formato mira tambien el alto: un 4:3 de 1440x1080 es 1080p', () => {
  assert.deepEqual([[1440, 1080], [2880, 2160], [1920, 800], [3840, 1600], [1280, 544]].map(([w, h]) => formatoDeVideo(w, h)), ['1080p', '2160p', '1080p', '2160p', '720p']);
});

test('si alguien esta viendo ESE titulo no se toca; otro si', async () => {
  const u = db.prepare("INSERT INTO users (name, created_at) VALUES ('p', '2026') RETURNING id").get().id;
  const a = id('Aliens');
  const ahora = new Date().toISOString();
  db.prepare('INSERT INTO playbacks (user_id, item_id, started_at, updated_at) VALUES (?,?,?,?)').run(u, a, ahora, ahora);
  medir(a, { w: 1280, h: 720 });
  medir(id('Al dia'), { w: 1280, h: 720 });
  assert.match((await ponerAlDiaUno({ id: a })).error, /viendo este título/);
  assert.equal((await ponerAlDiaUno({ id: id('Al dia') })).ok, true);
  db.prepare('DELETE FROM playbacks').run();
  medir(a, { w: 3840, h: 2160, v: 'hevc', audios: [['eac3', 'spa', 6], ['ac3', 'eng', 6]] });
  await ponerAlDiaUno({ id: a });
});

test('sustituir: avisa de lo que se pierde, aparta lo viejo y conserva ficha y progreso', async () => {
  const vieja = id('Aliens');
  const u = db.prepare('SELECT id FROM users').get().id;
  db.prepare("INSERT INTO progress (user_id, item_id, position, updated_at) VALUES (?, ?, 1234, '2026')").run(u, vieja);
  peli(entrada, 'aliens.nueva', 'aliens.nueva', null, 9);
  writeFileSync(join(entrada, 'aliens.nueva', 'aliens.nueva.es.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHola\n');
  await scanLibrary(config.fuentesScraper[0]);
  const nueva = db.prepare('SELECT i.id FROM items i JOIN libraries l ON l.id = i.library_id WHERE l.entrada = 1').get().id;
  db.prepare("UPDATE items SET tmdb_id = '679' WHERE id = ?").run(nueva);
  medir(nueva, { w: 1920, h: 1080, v: 'hevc', audios: [['dts', 'spa', 6]] });
  const plan = await planSustitucion(nueva);
  assert.ok(plan.avisos.some((a) => /inglés/.test(a)) && plan.avisos.some((a) => /resolución/.test(a)), plan.avisos.join());

  const r = await sustituir(nueva);
  assert.equal(r.aviso, null);
  assert.equal(r.itemId, vieja);
  const dir = join(pelis, 'Aliens (1986)');
  const v = readdirSync(dir);
  assert.ok(v.includes('Aliens (1986) 1080p DTS.mkv') && v.includes('Aliens (1986) 1080p DTS.es.srt') && v.includes('Aliens (1986) 1080p DTS.nfo'), v.join());
  assert.ok(!v.some((f) => /2160p|sustituyendo/.test(f)), v.join());
  assert.ok(readdirSync(r.apartado).some((f) => /2160p EAC3\.mkv$/.test(f)));
  assert.match(readFileSync(join(dir, 'Aliens (1986) 1080p DTS.nfo'), 'utf8'), /<tag>alien<\/tag>/, 'el .nfo conserva lo que no gestionamos');
  assert.ok(readdirSync(r.apartado).some((f) => f.endsWith('.nfo')));
  assert.equal(db.prepare('SELECT position FROM progress WHERE item_id = ?').get(vieja).position, 1234);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM media_files WHERE item_id = ?').get(vieja).n, 1);
  assert.equal(db.prepare('SELECT 1 FROM items WHERE id = ?').get(nueva), undefined);
  assert.equal(existsSync(join(entrada, 'aliens.nueva', 'aliens.nueva.mkv')), false);
  await escanear();
  assert.equal(id('Aliens'), vieja);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM media_files WHERE path LIKE '%_sustituidos%'").get().n, 0, 'lo apartado no vuelve a la biblioteca');
});
