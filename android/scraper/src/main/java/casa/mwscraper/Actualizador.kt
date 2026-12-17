package casa.mwscraper

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

/** Avisa de que hay versión nueva, la baja del propio servidor y abre el instalador. Android exige que lleve la misma firma. */
class Actualizador(private val actividad: Activity) {
  private val prefs = actividad.getSharedPreferences("mwscraper", Context.MODE_PRIVATE)

  fun mirar(aMano: Boolean) = thread {
    val v = try {
      JSONObject(Conexion.pedir(actividad, "/api/app/version?app=mwscraper"))
    } catch (e: IOException) {
      if (aMano) decir("No se pudo comprobar: ${e.message}")
      return@thread
    }
    val remota = if (v.isNull("version")) "" else v.getString("version")
    if (!esMasNueva(remota, BuildConfig.VERSION_NAME)) {
      if (aMano) decir("Tienes la última versión (${BuildConfig.VERSION_NAME})")
      return@thread
    }
    if (!aMano && prefs.getString("descartada", "") == remota) return@thread
    val n = v.getJSONArray("novedades")
    val texto = (0 until n.length()).joinToString("\n") { "• ${n.getString(it)}" }
    enPantalla {
      AlertDialog.Builder(actividad).setTitle("MWScraper $remota").setMessage(texto.ifEmpty { "Hay una versión nueva." })
        .setPositiveButton("Instalar") { _, _ -> bajar(remota) }
        .setNegativeButton("Más tarde") { _, _ -> prefs.edit().putString("descartada", remota).apply() }
        .show()
    }
  }

  private fun bajar(version: String) {
    val dialogo = AlertDialog.Builder(actividad).setTitle("Descargando MWScraper $version").setMessage("Un momento…").setCancelable(false).show()
    thread {
      try {
        val carpeta = File(actividad.cacheDir, "apk").apply { mkdirs() }
        val destino = File(carpeta, "MWScraper-$version.apk")
        if (destino.length() == 0L) {
          carpeta.listFiles()?.forEach { it.delete() }
          val parcial = File(carpeta, "MWScraper.part")
          val con = Conexion.abrir("${Conexion.base}/MWScraper-$version.apk", 15_000).apply { readTimeout = 30_000 }
          try {
            if (con.responseCode != 200) throw IOException("El servidor respondió ${con.responseCode}")
            val total = con.contentLengthLong
            val leidos = con.inputStream.use { de -> parcial.outputStream().use { a -> de.copyTo(a, 64 * 1024) } }
            // Un APK cortado nunca llega al instalador.
            if (leidos == 0L || (total > 0 && leidos != total)) throw IOException("Descarga incompleta")
          } finally {
            con.disconnect()
          }
          if (!parcial.renameTo(destino)) throw IOException("No se pudo guardar")
        }
        enPantalla { dialogo.dismiss(); instalar(destino, version) }
      } catch (e: IOException) {
        enPantalla { dialogo.dismiss() }
        decir("No se pudo descargar: ${e.message}")
      }
    }
  }

  private fun instalar(apk: File, version: String) {
    if (!actividad.packageManager.canRequestPackageInstalls()) {
      AlertDialog.Builder(actividad).setTitle("Falta un permiso").setMessage("Activa «Permitir de esta fuente» para MWScraper, vuelve atrás y pulsa Instalar.")
        .setPositiveButton("Dar permiso") { _, _ ->
          actividad.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${actividad.packageName}")))
          AlertDialog.Builder(actividad).setTitle("MWScraper $version").setPositiveButton("Instalar") { _, _ -> instalar(apk, version) }.setNegativeButton("Cancelar", null).show()
        }.setNegativeButton("Cancelar", null).show()
      return
    }
    val uri = FileProvider.getUriForFile(actividad, "${actividad.packageName}.archivos", apk)
    actividad.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
  }

  private fun enPantalla(que: () -> Unit) = actividad.runOnUiThread { if (!actividad.isFinishing && !actividad.isDestroyed) que() }
  private fun decir(texto: String) = enPantalla { Toast.makeText(actividad, texto, Toast.LENGTH_LONG).show() }

  companion object {
    /** «1.10» es más nueva que «1.9»: se comparan números, no texto. */
    fun esMasNueva(remota: String, local: String): Boolean {
      val r = remota.split('.').map { it.toIntOrNull() ?: 0 }
      val l = local.split('.').map { it.toIntOrNull() ?: 0 }
      for (i in 0 until maxOf(r.size, l.size)) {
        val d = r.getOrElse(i) { 0 } - l.getOrElse(i) { 0 }
        if (d != 0) return d > 0
      }
      return false
    }
  }
}
