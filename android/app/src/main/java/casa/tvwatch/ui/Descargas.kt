package casa.tvwatch.ui

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Descarga
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private fun tamanoFormateado(bytes: Long?): String {
  if (bytes == null || bytes <= 0) return ""
  if (bytes >= 1_000_000_000) return "%.2f GB".format(bytes / 1e9)
  return "%d MB".format(bytes / 1_000_000)
}

private val ETIQUETAS_PERFIL = mapOf(
  "baja" to "Muy ligera · 360p",
  "movil" to "Móvil · 480p",
  "tablet" to "HD · 720p",
  "fhd" to "Full HD · 1080p",
  "original" to "Fichero original"
)

private val PERFILES_DESCARGA = listOf("_baja", "_movil", "_tablet", "_fhd", "_original")

private fun limpiarNombreFichero(nombre: String): String {
  var limpio = nombre
  for (p in PERFILES_DESCARGA) if (limpio.endsWith(p, ignoreCase = true)) limpio = limpio.dropLast(p.length)
  return limpio.replace('_', ' ').replace(Regex("\\s+"), " ").trim()
}

fun mismoTitulo(t1: String, t2: String): Boolean {
  val n1 = t1.lowercase().replace(Regex("[^a-z0-9]"), "")
  val n2 = t2.lowercase().replace(Regex("[^a-z0-9]"), "")
  if (n1.isEmpty() || n2.isEmpty()) return false
  if (n1 == n2) return true
  // Iguales de verdad, sin contar el perfil del nombre del fichero. «Uno contiene al otro» confundía «Alien³» con «Aliens»
  // (134 películas de la biblioteca): no dejaba bajar una teniendo la otra y borraba su copia preparada en el servidor.
  val perfiles = listOf("baja", "movil", "tablet", "fhd", "original")
  var p1 = n1
  var p2 = n2
  for (perf in perfiles) {
    if (p1.endsWith(perf)) p1 = p1.removeSuffix(perf)
    if (p2.endsWith(perf)) p2 = p2.removeSuffix(perf)
  }
  return p1.isNotEmpty() && p1 == p2
}

/**
 * Manda una copia lista al gestor de descargas de Android. Devuelve el motivo si no se puede, o `null` si ya está en camino.
 * Fuera del hilo principal: puede tener que averiguar por dónde se llega al servidor.
 */
fun encolarDescarga(contexto: Context, d: Descarga, itemId: Int?): String? {
  return try {
    if (obtenerDescargasLocales(contexto).any { mismoTitulo(it.titulo, d.titulo) }) return "El vídeo ya está descargado en el teléfono"
    if (descargasEnCurso(contexto).any { mismoTitulo(it.titulo, d.titulo) }) return "Ya se está bajando"
    val fichero = "${d.titulo.replace(Regex("[^a-zA-Z0-9.-]"), "_")}_${d.perfil}" + if (d.perfil == "original") ".mkv" else ".mp4"
    val soloWifi = Ajustes.descargasSoloWifi
    val request = DownloadManager.Request(Uri.parse(Api.urlFicheroDescarga(d.id)))
      // En la cabecera y no en la dirección: ahí se quedaba escrita en los registros por los que pasa.
      .addRequestHeader("Authorization", "Bearer ${Ajustes.token ?: ""}")
      .setTitle(d.titulo)
      .setDescription("Media Watch - Ver sin conexión")
      .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fichero)
      .setAllowedOverMetered(!soloWifi)
      .setAllowedOverRoaming(!soloWifi)
    if (soloWifi) request.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI)
    (contexto.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
    if (itemId != null) Ajustes.guardarOrigenDescarga(fichero, casa.tvwatch.datos.OrigenDescarga(d.file_id, itemId, d.perfil, d.codec))
    null
  } catch (e: Exception) {
    "Error al iniciar descarga: ${e.message}"
  }
}

data class DescargaEnCurso(val id: Long, val titulo: String, val porciento: Int, val esperando: Boolean)

/** Lo que Android está bajando ahora. Sin enseñarlo, un vídeo a medias no salía en ningún sitio y se pedía dos veces. */
fun descargasEnCurso(contexto: Context): List<DescargaEnCurso> = try {
  val m = contexto.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
  val q = DownloadManager.Query()
    .setFilterByStatus(DownloadManager.STATUS_PENDING or DownloadManager.STATUS_RUNNING or DownloadManager.STATUS_PAUSED)
  m.query(q).use { c ->
    buildList {
      while (c.moveToNext()) {
        val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
        val hecho = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
        add(
          DescargaEnCurso(
            c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)),
            c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)) ?: "",
            if (total > 0) (hecho * 100 / total).toInt() else 0,
            c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) != DownloadManager.STATUS_RUNNING,
          ),
        )
      }
    }
  }
} catch (e: Exception) {
  emptyList()
}

data class DescargaLocal(
  val idDownloadManager: Long?,
  val titulo: String,
  val uri: Uri,
  val bytes: Long,
  val path: String?,
)

fun obtenerDescargasLocales(contexto: Context): List<DescargaLocal> {
  val candidatos = mutableListOf<DescargaLocal>()
  val manager = contexto.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager

  if (manager != null) {
    try {
      val query = DownloadManager.Query()
      val cursor = manager.query(query)
      cursor?.use { c ->
        val idCol = c.getColumnIndex(DownloadManager.COLUMN_ID)
        val titleCol = c.getColumnIndex(DownloadManager.COLUMN_TITLE)
        val uriCol = c.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI)
        val bytesCol = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
        val statusCol = c.getColumnIndex(DownloadManager.COLUMN_STATUS)

        while (c.moveToNext()) {
          val status = if (statusCol >= 0) c.getInt(statusCol) else -1
          if (status == DownloadManager.STATUS_SUCCESSFUL) {
            val id = if (idCol >= 0) c.getLong(idCol) else null
            val title = if (titleCol >= 0) c.getString(titleCol) else "Vídeo descargado"
            val uriStr = if (uriCol >= 0) c.getString(uriCol) else null
            val bytes = if (bytesCol >= 0) c.getLong(bytesCol) else 0L
            if (uriStr != null) {
              val uri = Uri.parse(uriStr)
              candidatos.add(DescargaLocal(id, title, uri, bytes, uri.path))
            }
          }
        }
      }
    } catch (e: Exception) {
      // Ignorar fallo de DownloadManager y probar escaneo de carpeta
    }
  }

  try {
    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    if (dir != null && dir.exists() && dir.isDirectory) {
      val ficheros = dir.listFiles { f ->
        f.isFile && (f.name.endsWith(".mp4", ignoreCase = true) || f.name.endsWith(".mkv", ignoreCase = true))
      }
      ficheros?.forEach { f ->
        val yaExiste = candidatos.any { it.path == f.absolutePath || it.titulo == f.name }
        if (!yaExiste) {
          candidatos.add(
            DescargaLocal(
              null,
              limpiarNombreFichero(f.name.removeSuffix(".mp4").removeSuffix(".mkv")),
              Uri.fromFile(f),
              f.length(),
              f.absolutePath,
            ),
          )
        }
      }
    }
  } catch (e: Exception) { /* ignorar */ }

  // Deduplicar la lista por título normalizado para no mostrar repetidos en la UI
  val resultado = mutableListOf<DescargaLocal>()
  for (item in candidatos) {
    if (!resultado.any { mismoTitulo(it.titulo, item.titulo) }) {
      resultado.add(item)
    }
  }
  return resultado
}

fun borrarDescargaLocal(contexto: Context, descarga: DescargaLocal) {
  try {
    val todasLocales = obtenerDescargasLocales(contexto)
    val coincidentes = todasLocales.filter { mismoTitulo(it.titulo, descarga.titulo) }
    val manager = contexto.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
    for (loc in coincidentes) {
      if (loc.idDownloadManager != null) {
        manager?.remove(loc.idDownloadManager)
      }
      if (loc.path != null) {
        val f = java.io.File(loc.path)
        if (f.exists()) f.delete()
        Ajustes.guardarPosicionDescarga(f.name, 0.0)
        Ajustes.guardarOrigenDescarga(f.name, null)
      }
    }
  } catch (e: Exception) {
    Toast.makeText(contexto, "Error al borrar: ${e.message}", Toast.LENGTH_SHORT).show()
  }
}

@Composable
fun PantallaDescargas(
  alPerderSesion: () -> Unit,
  alReproducirLocal: (Uri, String) -> Unit,
) {
  val contexto = LocalContext.current
  val ambito = rememberCoroutineScope()
  var descargasServidor by remember { mutableStateOf<List<Descarga>>(emptyList()) }
  var descargasLocales by remember { mutableStateOf<List<DescargaLocal>>(emptyList()) }
  var enCurso by remember { mutableStateOf<List<DescargaEnCurso>>(emptyList()) }
  var cargando by remember { mutableStateOf(true) }
  var falloServidor by remember { mutableStateOf("") }

  fun refrescarLocales() {
    descargasLocales = obtenerDescargasLocales(contexto)
    enCurso = descargasEnCurso(contexto)
  }

  fun cargar() {
    refrescarLocales()
    ambito.launch {
      try {
        val lista = withContext(Dispatchers.IO) { Api.descargas() }

        // Borrar automáticamente del servidor copias de las que ya hay fichero descargado en el teléfono
        val paraBorrar = lista.filter { d ->
          descargasLocales.any { dl -> mismoTitulo(dl.titulo, d.titulo) }
        }
        for (d in paraBorrar) {
          launch(Dispatchers.IO) {
            try { Api.borrarDescarga(d.id) } catch (_: Exception) {}
          }
        }

        // Ocultar de la sección de servidor las películas que ya están descargadas en el teléfono
        descargasServidor = lista.filter { d ->
          !descargasLocales.any { dl -> mismoTitulo(dl.titulo, d.titulo) }
        }
        falloServidor = ""
      } catch (e: Api.SinSesion) {
        alPerderSesion()
      } catch (e: Exception) {
        falloServidor = "Servidor no disponible (${e.message ?: "sin conexión"})"
      } finally {
        cargando = false
      }
    }
  }

  LaunchedEffect(Unit) {
    cargar()
    while (true) {
      delay(3000)
      if (descargasServidor.any { it.estado == "preparando" }) {
        cargar()
      } else {
        refrescarLocales()
      }
    }
  }

  LazyColumn(
    Modifier
      .fillMaxSize()
      .background(Fondo)
      .padding(horizontal = Aire.borde, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item {
      Text("Descargas", color = Texto, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
      Spacer(Modifier.height(4.dp))
      Text("Vídeos disponibles para ver sin conexión a internet.", color = TextoTenue, fontSize = 13.sp)
    }

    if (descargasLocales.isNotEmpty()) {
      item {
        Spacer(Modifier.height(6.dp))
        Text("En este móvil (sin conexión)", color = Realce, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
      }
      items(descargasLocales, key = { it.uri.toString() }) { dl ->
        Column(
          Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Esquinas.tarjeta))
            .background(FondoTarjeta)
            .padding(14.dp),
        ) {
          Text(dl.titulo, color = Texto, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
          Spacer(Modifier.height(4.dp))
          Text(tamanoFormateado(dl.bytes) + " · Guardado en el móvil", color = TextoTenue, fontSize = 12.sp)

          Spacer(Modifier.height(10.dp))
          Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { alReproducirLocal(dl.uri, dl.titulo) }) {
              Text("Reproducir", fontSize = 13.sp)
            }
            OutlinedButton(
              onClick = {
                borrarDescargaLocal(contexto, dl)
                refrescarLocales()
              },
            ) {
              Text("Borrar", fontSize = 13.sp)
            }
          }
        }
      }
    }

    if (enCurso.isNotEmpty()) {
      item {
        Spacer(Modifier.height(6.dp))
        Text("Bajando ahora", color = Realce, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
      }
      items(enCurso, key = { "curso" + it.id }) { d ->
        Column(
          Modifier.fillMaxWidth().clip(RoundedCornerShape(Esquinas.tarjeta)).background(FondoTarjeta).padding(14.dp),
        ) {
          Text(d.titulo, color = Texto, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
          Spacer(Modifier.height(4.dp))
          Text(
            if (d.esperando) "Esperando" + (if (Ajustes.descargasSoloWifi) " a tener Wi-Fi" else " a tener red") + " · ${d.porciento} %" else "${d.porciento} %",
            color = TextoTenue,
            fontSize = 12.sp,
          )
          Spacer(Modifier.height(8.dp))
          Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(FondoAlto)) {
            Box(Modifier.fillMaxWidth(d.porciento / 100f).height(4.dp).background(Realce))
          }
          Spacer(Modifier.height(10.dp))
          OutlinedButton(onClick = {
            (contexto.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).remove(d.id)
            refrescarLocales()
          }) { Text("Cancelar", fontSize = 13.sp) }
        }
      }
    }

    item {
      Spacer(Modifier.height(6.dp))
      Text("En el servidor", color = TextoSuave, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    }

    if (falloServidor.isNotBlank()) {
      item {
        Box(
          Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Esquinas.panel))
            .background(FondoTarjeta)
            .padding(14.dp),
        ) {
          Text(falloServidor, color = TextoTenue, fontSize = 13.sp)
        }
      }
    } else if (cargando && descargasServidor.isEmpty()) {
      item {
        Text("Comprobando servidor...", color = TextoSuave, fontSize = 14.sp)
      }
    } else if (descargasServidor.isEmpty()) {
      item {
        Box(
          Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Esquinas.panel))
            .background(FondoTarjeta)
            .padding(16.dp),
        ) {
          Text(
            "No hay copias preparadas en el servidor. Se piden desde la ficha de cada película o episodio.",
            color = TextoSuave,
            fontSize = 13.sp,
          )
        }
      }
    } else {
      items(descargasServidor, key = { it.id }) { d ->
        Column(
          Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Esquinas.tarjeta))
            .background(FondoTarjeta)
            .padding(14.dp),
        ) {
          Text(d.titulo, color = Texto, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
          Spacer(Modifier.height(4.dp))
          val etiqueta = ETIQUETAS_PERFIL[d.perfil] ?: d.perfil
          val tamaño = tamanoFormateado(d.bytes)
          val estadoTexto = when (d.estado) {
            "preparando" -> "Preparando en servidor (${d.progreso}%)"
            "lista" -> "Lista para descargar al móvil"
            "error" -> "Error: ${d.error ?: "desconocido"}"
            else -> d.estado
          }
          Text("$etiqueta ${if (tamaño.isNotBlank()) "· $tamaño" else ""} · $estadoTexto", color = TextoTenue, fontSize = 12.sp)

          Spacer(Modifier.height(10.dp))
          Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (d.estado == "lista") {
              Button(
                onClick = {
                  ambito.launch {
                    val fallo = withContext(Dispatchers.IO) { encolarDescarga(contexto, d, Ajustes.tituloDeFichero(d.file_id)) }
                    Toast.makeText(contexto, fallo ?: "Descarga iniciada en el teléfono", Toast.LENGTH_SHORT).show()
                    refrescarLocales()
                  }
                },
              ) {
                Text("Bajar al móvil", fontSize = 13.sp)
              }
            }
            OutlinedButton(
              onClick = {
                ambito.launch {
                  try {
                    withContext(Dispatchers.IO) { Api.borrarDescarga(d.id) }
                    cargar()
                  } catch (e: Exception) {
                    Toast.makeText(contexto, "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                  }
                }
              },
            ) {
              Text("Quitar", fontSize = 13.sp)
            }
          }
        }
      }
    }
  }
}
