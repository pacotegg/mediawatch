/** Copia a la base las cabeceras y créditos que Plex ya detectó. Proceso aparte: lee medio millón de diálogos y pararía el servidor. */
import { config } from '../config.ts';
import { importarMarcasPlex } from '../media/marcas-plex.ts';

if (config.plexDb) console.log(JSON.stringify(importarMarcasPlex(config.plexDb)));
process.exit(0);
