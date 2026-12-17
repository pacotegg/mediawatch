package casa.mwscraper

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.IOException
import kotlin.concurrent.thread

/** Un trabajo del servidor: enviar, sustituir, poner al día… */
data class Trabajo(
  val clave: String, val nombre: String, val corriendo: Boolean, val hechos: Int, val total: Int, val actual: String,
  val terminado: String, val bien: Int, val fallos: List<String>,
) {
  fun resumen(): String = when {
    fallos.isNotEmpty() -> "$nombre: " + fallos.joinToString("; ")
    clave == "sustitucion" -> "$nombre: $actual"
    else -> "$nombre: $bien " + if (bien == 1) "título" else "títulos"
  }
}

object Trabajos {
  fun pedir(c: Context): List<Trabajo> {
    val lista = JSONObject(Conexion.pedir(c, "/api/scraper/trabajos")).getJSONArray("trabajos")
    return (0 until lista.length()).map { i ->
      val t = lista.getJSONObject(i)
      val fallos = t.getJSONArray("fallos")
      Trabajo(
        t.getString("clave"), t.getString("nombre"), t.getBoolean("corriendo"), t.getInt("hechos"), t.getInt("total"), t.optString("actual"),
        if (t.isNull("terminado")) "" else t.getString("terminado"), t.getInt("bien"), (0 until fallos.length()).map { fallos.getString(it) },
      )
    }
  }

  /** Los que han acabado desde la última vez que se miró. Cada final se cuenta una sola vez, aunque se reinicie la app. */
  @Synchronized
  fun recienTerminados(c: Context, ahora: List<Trabajo>): List<Trabajo> {
    val p = c.getSharedPreferences("trabajos", Context.MODE_PRIVATE)
    val nuevos = ahora.filter { !it.corriendo && it.terminado.isNotEmpty() && p.getString(it.clave, "") != it.terminado }
    if (nuevos.isNotEmpty()) p.edit().apply { nuevos.forEach { putString(it.clave, it.terminado) } }.apply()
    return nuevos
  }
}

/**
 * Sigue el trabajo que hay en marcha en el servidor y avisa una vez cuando acaba todo. Enviar una película son tres trabajos seguidos (guardar,
 * renombrar, enviar): por eso espera a que lleve unos segundos sin nada antes de dar el aviso, y lo da de una vez.
 */
class Vigia : Service() {
  private var hilo: Thread? = null
  @Volatile private var parar = false
  private var despierto: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    canales(this)
    ServiceCompat.startForeground(this, AVISO_MARCHA, marcha("Conectando…", 0, 0), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    ultimoArranque = startId
    if (hilo?.isAlive != true) {
      // Con la pantalla apagada el móvil se duerme y el aviso llegaría al encenderlo. Con tope, por si algo se cuelga.
      despierto = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mwscraper:vigia").apply { acquire(5 * 60 * 60_000L) }
      hilo = thread(name = "vigia") { seguir() }
    }
    return START_NOT_STICKY
  }

  @Volatile private var ultimoArranque = 0

  private fun seguir() {
    val acabados = mutableListOf<Trabajo>()
    var enMarcha = setOf<String>()
    var quietos = 0
    var sinRespuesta = 0
    var arranque = ultimoArranque
    try {
      while (!parar) {
        // Han lanzado otro trabajo mientras se esperaba: se empieza a contar de nuevo.
        if (arranque != ultimoArranque) { arranque = ultimoArranque; quietos = 0 }
        try {
          val t = Trabajos.pedir(this)
          sinRespuesta = 0
          acabados += Trabajos.recienTerminados(this, t)
          val corriendo = t.filter { it.corriendo }
          // Estaba en marcha y ahora no consta que acabara: el servidor se ha reiniciado a mitad.
          t.filter { it.clave in enMarcha && !it.corriendo && it.terminado.isEmpty() }.forEach { acabados += it.copy(fallos = listOf("el servidor se reinició a mitad; revísalo")) }
          enMarcha = corriendo.map { it.clave }.toSet()
          quietos = if (corriendo.isEmpty()) quietos + 1 else 0
          corriendo.lastOrNull()?.let { poner(AVISO_MARCHA, marcha(it.nombre + if (it.actual.isNotEmpty()) " · ${it.actual}" else "", it.hechos, it.total)) }
          if (quietos >= 3) break
        } catch (_: Conexion.SinPermiso) {
          break
        } catch (_: IOException) {
          // Sin cobertura un rato no es un fallo del trabajo; diez minutos seguidos, sí se dice.
          if (++sinRespuesta >= 60) {
            if (!Principal.visible) resultado("Sin contacto con el servidor", "El trabajo puede seguir en marcha. Abre la app para comprobarlo.")
            return
          }
          Thread.sleep(6000)
        }
        Thread.sleep(4000)
      }
      if (acabados.isNotEmpty() && !Principal.visible) {
        val mal = acabados.any { it.fallos.isNotEmpty() }
        resultado(if (mal) "Ha terminado con fallos" else "Terminado", acabados.distinctBy { it.clave }.joinToString("\n") { it.resumen() })
      }
    } catch (_: InterruptedException) {
      // Se ha parado el servicio.
    } finally {
      // Con el número del último arranque: si ha llegado otro justo ahora, no se para.
      if (!stopSelfResult(arranque) && !parar) hilo = thread(name = "vigia") { seguir() }
    }
  }

  private fun poner(id: Int, aviso: Notification) = getSystemService(NotificationManager::class.java).notify(id, aviso)

  private fun abrir() = PendingIntent.getActivity(this, 0, Intent(this, Principal::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

  private fun marcha(texto: String, hechos: Int, total: Int) = NotificationCompat.Builder(this, CANAL_MARCHA)
    .setSmallIcon(R.drawable.ic_aviso).setContentTitle("Trabajando en el servidor").setContentText(texto)
    .setProgress(maxOf(total, 1), hechos, total <= 0).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(abrir())
    .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build()

  private fun resultado(titulo: String, texto: String) = poner(
    AVISO_RESULTADO,
    NotificationCompat.Builder(this, CANAL_RESULTADO).setSmallIcon(R.drawable.ic_aviso).setContentTitle(titulo).setContentText(texto)
      .setStyle(NotificationCompat.BigTextStyle().bigText(texto)).setAutoCancel(true).setContentIntent(abrir()).build(),
  )

  /** Android 15 limita a seis horas al día este tipo de servicio: se para solo en vez de que el sistema cierre la app. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() {
    parar = true
    hilo?.interrupt()
    despierto?.let { if (it.isHeld) it.release() }
    super.onDestroy()
  }

  companion object {
    private const val AVISO_MARCHA = 1
    private const val AVISO_RESULTADO = 2
    private const val CANAL_MARCHA = "marcha"
    private const val CANAL_RESULTADO = "resultado"

    fun canales(c: Context) = c.getSystemService(NotificationManager::class.java).createNotificationChannels(
      listOf(
        NotificationChannel(CANAL_MARCHA, "Trabajo en marcha", NotificationManager.IMPORTANCE_LOW),
        NotificationChannel(CANAL_RESULTADO, "Trabajo terminado", NotificationManager.IMPORTANCE_DEFAULT),
      ),
    )

    /** Solo con la app a la vista: Android no deja arrancarlo desde el fondo. */
    fun arrancar(c: Context) {
      try {
        ContextCompat.startForegroundService(c, Intent(c, Vigia::class.java))
      } catch (e: IllegalStateException) {
        android.util.Log.w("MWScraper", "No se pudo seguir el trabajo", e)
      }
    }
  }
}
