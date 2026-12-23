package casa.tvwatch

import android.Manifest
import android.app.Notification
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
import android.content.pm.PackageManager
import android.os.Build
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Capacidades
import casa.tvwatch.datos.Registro
import casa.tvwatch.datos.hayQueContarlo
import casa.tvwatch.datos.proximoEpisodio
import casa.tvwatch.datos.siguienteDe
import casa.tvwatch.ui.borrarDescargaLocal
import casa.tvwatch.ui.encolarDescarga
import casa.tvwatch.ui.obtenerDescargasLocales
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * Lo que la app hace sin estar abierta: contar lo visto sin conexión, bajar el episodio siguiente, avisar de los nuevos y
 * poner al día el widget. Con el programador de tareas de Android, que las agrupa con las de las demás apps; WorkManager
 * haría lo mismo con otra librería dentro del APK.
 */
class Tareas : JobService() {
  private val alcance = CoroutineScope(Dispatchers.IO)
  private val trabajos = java.util.concurrent.ConcurrentHashMap<Int, Job>()

  override fun onStartJob(p: JobParameters): Boolean {
    Ajustes.iniciar(this)
    Capacidades.iniciar(this)
    trabajos[p.jobId] = alcance.launch {
      var repetir = false
      try {
        if (Ajustes.token != null) when (p.jobId) {
          SIN_CONEXION -> repetir = !atenderSinConexion(applicationContext)
          PERIODICA -> {
            if (Ajustes.avisarEpisodios) avisarDeEpisodios(applicationContext)
            WidgetContinuar.pintar(applicationContext)
          }
          WIDGET -> WidgetContinuar.pintar(applicationContext)
        }
      } catch (e: Api.SinSesion) {
        // Hasta que no se vuelva a entrar no hay nada que hacer.
      } catch (e: Exception) {
        Registro.w("tareas", "la tarea ${p.jobId} no acabó: ${e.javaClass.simpleName}: ${e.message}")
        repetir = p.jobId == SIN_CONEXION
      }
      jobFinished(p, repetir)
    }
    return true
  }

  override fun onStopJob(p: JobParameters): Boolean {
    trabajos.remove(p.jobId)?.cancel()
    return p.jobId == SIN_CONEXION
  }

  companion object {
    private const val SIN_CONEXION = 1
    private const val PERIODICA = 2
    private const val WIDGET = 3

    private fun encargar(c: Context, id: Int, ajustar: JobInfo.Builder.() -> Unit = {}) {
      val b = JobInfo.Builder(id, ComponentName(c, Tareas::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      b.ajustar()
      c.getSystemService(JobScheduler::class.java).schedule(b.build())
    }

    /** Lo de cada seis horas. Si ya está encargado no se toca, o cada apertura lo retrasaría otras seis. */
    fun programar(c: Context) {
      val s = c.getSystemService(JobScheduler::class.java)
      if (!Ajustes.avisarEpisodios && !WidgetContinuar.hay(c)) s.cancel(PERIODICA)
      else if (s.getPendingJob(PERIODICA) == null) encargar(c, PERIODICA) { setPeriodic(6 * 3_600_000L).setPersisted(true) }
    }

    fun widget(c: Context) {
      if (WidgetContinuar.hay(c)) encargar(c, WIDGET)
    }

    fun sinConexion(c: Context) = encargar(c, SIN_CONEXION) {
      setPersisted(true).setBackoffCriteria(60_000, JobInfo.BACKOFF_POLICY_LINEAR)
    }
  }
}

/** Devuelve `false` si queda algo por hacer (el servidor sigue preparando la copia) y hay que volver. */
private fun atenderSinConexion(c: Context): Boolean {
  for (visto in Ajustes.vistosSinConexion) {
    val origen = Ajustes.origenDescarga(visto.fichero)
    if (origen == null) {
      Ajustes.olvidarVisto(visto.fichero)
      continue
    }
    var v = visto
    val ficha = Api.ficha(origen.itemId)
    val episodio = ficha.episodes.firstOrNull { it.ficheroId == origen.fileId }
    if (!v.contado) {
      if (hayQueContarlo(ficha.progress.firstOrNull { it.episodioId == episodio?.id }, v)) {
        Api.guardarProgreso(origen.itemId, episodio?.id, v.posicion, v.duracion, vista = v.acabado)
      }
      v = v.copy(contado = true)
      Ajustes.guardarVisto(v)
    }
    val siguiente = if (v.acabado && Ajustes.descargaSiguiente) siguienteDe(ficha, origen.fileId) else null
    if (siguiente == null) {
      Ajustes.olvidarVisto(v.fichero)
      continue
    }

    val pedida = v.copiaPedida
    val copia = if (pedida == null) Api.pedirDescarga(siguiente.ficheroId!!, origen.perfil, origen.codec)
      else Api.descargas().firstOrNull { it.id == pedida }
    when (copia?.estado) {
      "preparando" -> Ajustes.guardarVisto(v.copy(copiaPedida = copia.id))
      "lista" -> {
        val fallo = encolarDescarga(c, copia, origen.itemId)
        Registro.i("tareas", "siguiente episodio: ${fallo ?: "bajando"}")
        // Lo visto se quita solo cuando el siguiente ya está en camino.
        if (fallo == null) {
          obtenerDescargasLocales(c).firstOrNull { it.path?.endsWith("/" + v.fichero) == true }?.let { borrarDescargaLocal(c, it) }
        }
        Ajustes.olvidarVisto(v.fichero)
      }
      else -> Ajustes.olvidarVisto(v.fichero) // falló o la quitaron: no se insiste
    }
  }
  return Ajustes.vistosSinConexion.isEmpty()
}

/** Un aviso por serie que se esté siguiendo y tenga un episodio sin ver recién llegado. */
private fun avisarDeEpisodios(c: Context) {
  if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
  val avisados = Ajustes.episodiosAvisados
  val nuevos = Api.novedades().items.filter { it.kind == "show" && "${it.id}@${it.anadido}" !in avisados }
  if (nuevos.isEmpty()) return
  val gestor = c.getSystemService(NotificationManager::class.java)
  gestor.createNotificationChannel(NotificationChannel("episodios", "Episodios nuevos", NotificationManager.IMPORTANCE_DEFAULT))
  for (s in nuevos) {
    val f = Api.ficha(s.id)
    val ep = proximoEpisodio(f)
    val laSigue = f.progress.any { it.episodioId != null }
    if (!laSigue || ep == null || f.progress.any { it.episodioId == ep.id && it.watched == 1 }) continue
    gestor.notify(
      s.id,
      Notification.Builder(c, "episodios")
        .setSmallIcon(R.drawable.ic_aviso)
        .setColor(c.getColor(R.color.realce))
        .setContentTitle(f.title)
        .setContentText("Hay episodios nuevos. Te toca el ${ep.episode} de la temporada ${ep.season}.")
        .setLargeIcon(Api.bitmap(s.id, "poster", 240))
        .setContentIntent(abrirFicha(c, s.id))
        .setAutoCancel(true)
        .build(),
    )
  }
  Ajustes.episodiosAvisados = nuevos.map { "${it.id}@${it.anadido}" }.plus(avisados).take(60).toSet()
}

/** Abre la app en la ficha de un título: lo usan los avisos y el widget. */
fun abrirFicha(c: Context, id: Int?): PendingIntent = PendingIntent.getActivity(
  c,
  id ?: 0,
  Intent(c, Principal::class.java).setAction("ficha:$id").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    .apply { if (id != null) putExtra("ficha", id) },
  PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
)
