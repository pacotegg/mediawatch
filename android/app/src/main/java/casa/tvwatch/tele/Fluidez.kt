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
 * fotogramas y deja una línea en el registro técnico cada 1.500 dibujados; quieta no pinta y no apunta nada.
 */
object Fluidez {
  private const val CADA = 1500

  private fun estado() = try {
    ProfileVerifier.getCompilationStatusAsync().get(5, TimeUnit.SECONDS)
  } catch (e: Exception) { null }

  /** Solo si Android lo dice con seguridad. Espera hasta 5 s: fuera del hilo principal. */
  fun sinCompilar() = android.os.Build.VERSION.SDK_INT >= 31 && estado()?.isCompiledWithProfile == false

  fun vigilar(ventana: Window, contexto: Context) {
    val hilo = HandlerThread("fluidez", Process.THREAD_PRIORITY_BACKGROUND).apply { start() }
    val cola = Handler(hilo.looper)
    cola.postDelayed({
      val m = ActivityManager.MemoryInfo().also { (contexto.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(it) }
      val estado = estado()
      Registro.i("fluidez", "compilada=${estado?.isCompiledWithProfile} (${estado?.profileInstallResultCode}) memoria=${m.totalMem / 1_000_000} MB libre=${m.availMem / 1_000_000} MB")
    }, 6_000)
    val ms = IntArray(500)
    var n = 0
    ventana.addOnFrameMetricsAvailableListener({ _, f, _ ->
      ms[(f.getMetric(FrameMetrics.TOTAL_DURATION) / 1_000_000).toInt().coerceIn(0, ms.size - 1)]++
      if (++n == CADA) {
        fun percentil(p: Int): Int { var van = 0; for (i in ms.indices) { van += ms[i]; if (van * 100 >= n * p) return i }; return ms.size }
        Registro.i("fluidez", "$n fotogramas: p50=${percentil(50)} ms p90=${percentil(90)} ms p99=${percentil(99)} ms, de más de 33 ms ${ms.drop(34).sum() * 100 / n} %")
        ms.fill(0)
        n = 0
      }
    }, cola)
  }
}
