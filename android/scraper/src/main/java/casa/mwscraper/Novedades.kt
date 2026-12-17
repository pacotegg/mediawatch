package casa.mwscraper

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import kotlin.concurrent.thread

/** Avisa cuando llega algo a las carpetas de entrada. Se mira cada cuarto de hora (lo mínimo que deja Android) y cada título se avisa una vez. */
class Novedades : JobService() {
  override fun onStartJob(p: JobParameters): Boolean {
    thread(name = "novedades") {
      try {
        // Con la app a la vista ya se está viendo la lista.
        if (Conexion.haySesion(this) && !Principal.visible) avisar(this, mirar(this, deFondo = true))
      } catch (_: IOException) {
        // Sin conexión o con la sesión cerrada: se vuelve a mirar en la siguiente.
      } catch (e: org.json.JSONException) {
        android.util.Log.w("MWScraper", "Respuesta inesperada", e)
      }
      jobFinished(p, false)
    }
    return true
  }

  override fun onStopJob(p: JobParameters) = false

  companion object {
    private const val TRABAJO = 1
    private const val CANAL = "nuevo"
    private const val AVISO = 3
    const val EXTRA = "nuevo"

    fun programar(c: Context) {
      val js = c.getSystemService(JobScheduler::class.java)
      if (js.getPendingJob(TRABAJO) != null) return
      js.schedule(
        JobInfo.Builder(TRABAJO, ComponentName(c, Novedades::class.java)).setPeriodic(15 * 60_000L)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build(),
      )
    }

    /** Lo que hay ahora y no se había visto, y lo deja apuntado. La primera vez solo apunta: lo que ya estaba no es nuevo. */
    @Synchronized
    fun mirar(c: Context, deFondo: Boolean): List<String> {
      val ruta = "/api/scraper/entrada"
      val lista = JSONObject(if (deFondo) Conexion.pedirDeFondo(c, ruta) else Conexion.pedir(c, ruta)).getJSONArray("esperando")
      val ahora = (0 until lista.length()).map { lista.getJSONObject(it) }.map { it.getString("fuente") to it.getString("carpeta") }
      val p = c.getSharedPreferences("novedades", Context.MODE_PRIVATE)
      val guardado = p.getString("vistos", null)
      val vistos = guardado?.let { JSONArray(it) }?.let { j -> (0 until j.length()).map { j.getString(it) } } ?: emptyList()
      val nuevos = sinVer(ahora, vistos)
      if (guardado == null || nuevos.isNotEmpty()) {
        // commit y no apply: si Android cierra la app justo después, el aviso no se repite.
        p.edit().putString("vistos", JSONArray((vistos + nuevos.map(::clave)).takeLast(1000)).toString()).commit()
      }
      return if (guardado == null) emptyList() else nuevos.map { it.second }
    }

    private fun clave(t: Pair<String, String>) = t.first + "|" + t.second
    fun sinVer(ahora: List<Pair<String, String>>, vistos: List<String>) = ahora.filter { clave(it) !in vistos.toSet() }

    private fun avisar(c: Context, nuevos: List<String>) {
      if (nuevos.isEmpty()) return
      val nm = c.getSystemService(NotificationManager::class.java)
      nm.createNotificationChannel(NotificationChannel(CANAL, "Títulos nuevos en la entrada", NotificationManager.IMPORTANCE_DEFAULT))
      fun poner(marca: String, titulo: String, texto: String, carpeta: String?) {
        val abrir = Intent(c, Principal::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { if (carpeta != null) putExtra(EXTRA, carpeta) }
        nm.notify(
          marca, AVISO,
          NotificationCompat.Builder(c, CANAL).setSmallIcon(R.drawable.ic_aviso).setContentTitle(titulo).setContentText(texto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(texto)).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, marca.hashCode(), abrir, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build(),
        )
      }
      // Uno por título, que al tocarlo lleva a él; si llega una tanda, uno solo para todos.
      if (nuevos.size <= 3) nuevos.forEach { poner(it, "Nuevo en la entrada", it, it) }
      else poner("varios", "${nuevos.size} títulos nuevos en la entrada", nuevos.joinToString("\n"), null)
    }
  }
}
