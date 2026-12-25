package casa.tvwatch.tele

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.view.FrameMetrics
import android.view.Window
import androidx.profileinstaller.ProfileVerifier
import casa.tvwatch.datos.Registro
import java.util.concurrent.TimeUnit

/**
 * Cómo de fluida va en la tele de verdad: el emulador corre en un PC y no dice nada de un Chromecast. Cuenta los
 * fotogramas de cada pantalla y deja una línea en el registro técnico cada 1.500 dibujados y al salir de la app; quieta no
 * pinta y no apunta nada.
 */
object Fluidez {
  private const val CADA = 1500
  /** Con menos no se saca una cifra que diga algo. */
  private const val MINIMO = 60

  /** La pantalla que se está viendo (la ruta de NavegacionTele, sin parámetros). */
  @Volatile var pantalla = ""

  /** Milisegundos de cada fotograma, por pantalla. Solo se toca desde el hilo de `cola`. */
  private val ms = LinkedHashMap<String, IntArray>()
  private var van = 0
  private var cola: Handler? = null

  private fun estado() = try {
    ProfileVerifier.getCompilationStatusAsync().get(5, TimeUnit.SECONDS)
  } catch (e: Exception) { null }

  /** Solo si Android lo dice con seguridad. Espera hasta 5 s: fuera del hilo principal. */
  fun sinCompilar() = android.os.Build.VERSION.SDK_INT >= 31 && estado()?.isCompiledWithProfile == false

  fun vigilar(ventana: Window, contexto: Context) {
    val hilo = HandlerThread("fluidez", Process.THREAD_PRIORITY_BACKGROUND).apply { start() }
    val cola = Handler(hilo.looper).also { this.cola = it }
    cola.postDelayed({
      val m = ActivityManager.MemoryInfo().also { (contexto.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(it) }
      val estado = estado()
      Registro.i("fluidez", "compilada=${estado?.isCompiledWithProfile} (${estado?.profileInstallResultCode}) memoria=${m.totalMem / 1_000_000} MB libre=${m.availMem / 1_000_000} MB")
    }, 6_000)
    ventana.addOnFrameMetricsAvailableListener({ _, f, _ ->
      ms.getOrPut(pantalla) { IntArray(500) }[(f.getMetric(FrameMetrics.TOTAL_DURATION) / 1_000_000).toInt().coerceIn(0, 499)]++
      if (++van >= CADA) apuntar()
    }, cola)
  }

  /** Al salir de la app se manda lo que haya: antes, con una visita corta, se perdía o se quedaba en el aparato. */
  fun alSalir() {
    cola?.post { apuntar(); Registro.enviarAhora() }
  }

  private fun apuntar() {
    val linea = resumen(ms)
    ms.clear()
    van = 0
    if (linea.isNotEmpty()) Registro.i("fluidez", linea)
  }

  internal fun resumen(ms: Map<String, IntArray>): String = ms.filterValues { it.sum() >= MINIMO }.map { (nombre, v) ->
    val n = v.sum()
    fun percentil(p: Int): Int { var van = 0; for (i in v.indices) { van += v[i]; if (van * 100 >= n * p) return i }; return v.size }
    "$nombre $n fotogramas: p50=${percentil(50)} ms p90=${percentil(90)} ms p99=${percentil(99)} ms, de más de 33 ms ${v.drop(34).sum() * 100 / n} %"
  }.joinToString(" | ")
}
