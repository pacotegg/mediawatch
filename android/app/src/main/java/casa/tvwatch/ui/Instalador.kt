package casa.tvwatch.ui

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import casa.tvwatch.datos.Registro
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Instala la versión nueva entregándosela al sistema por una sesión, y no abriendo el APK como un fichero.
 *
 * Dos motivos: la sesión admite el perfil de compilación (`.dm`), con el que Android compila la app al instalarla en vez
 * de interpretarla las primeras veces (en un Chromecast es la diferencia entre ir fluida o a tirones); y desde Android 12
 * una app puede actualizarse a sí misma sin más preguntas. Al acabar, Android cierra la app: hay que volver a abrirla.
 */
object Instalador {
  /** Lo que ha dicho el sistema si no ha salido; null mientras no haya fallo. */
  var fallo by mutableStateOf<String?>(null)
    internal set
  /** Se le ha dicho que no en la ventana del sistema: no es un fallo. */
  var cancelada by mutableStateOf(false)
    internal set

  suspend fun entregar(contexto: Context, apk: File, perfil: File?) = withContext(Dispatchers.IO) {
    fallo = null
    cancelada = false
    val instalador = contexto.packageManager.packageInstaller
    // Las que se quedaron a medias, solo de esta app.
    instalador.mySessions.forEach { s -> runCatching { instalador.abandonSession(s.sessionId) } }
    val datos = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(contexto.packageName)
      if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val id = instalador.createSession(datos)
    instalador.openSession(id).use { sesion ->
      // El perfil tiene que llamarse como el APK, con .dm.
      for ((nombre, f) in listOfNotNull("base.apk" to apk, perfil?.let { "base.dm" to it })) {
        sesion.openWrite(nombre, 0, f.length()).use { salida ->
          f.inputStream().use { it.copyTo(salida) }
          sesion.fsync(salida)
        }
      }
      Registro.i("instalar", "${apk.name} entregado al sistema, perfil=${if (perfil != null) "sí" else "no"}")
      val aviso = PendingIntent.getBroadcast(
        contexto, id, Intent(contexto, ResultadoDeInstalar::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0,
      )
      sesion.commit(aviso.intentSender)
    }
  }
}

/** Lo que contesta el sistema: que falta el sí de la persona (se abre su ventana), o que no ha podido. */
class ResultadoDeInstalar : BroadcastReceiver() {
  override fun onReceive(contexto: Context, aviso: Intent) {
    val estado = aviso.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val texto = aviso.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
    when (estado) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val ventana = androidx.core.content.IntentCompat.getParcelableExtra(aviso, Intent.EXTRA_INTENT, Intent::class.java)
        try {
          contexto.startActivity(ventana!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
          Instalador.fallo = "no se pudo abrir la ventana del sistema"
          Registro.e("instalar", "no se abre la ventana del sistema", e)
        }
      }
      PackageInstaller.STATUS_SUCCESS -> Registro.i("instalar", "instalada")
      PackageInstaller.STATUS_FAILURE_ABORTED -> { Instalador.cancelada = true; Registro.i("instalar", "cancelada: $texto") }
      else -> { Instalador.fallo = texto.ifEmpty { "error $estado" }; Registro.w("instalar", "no se instaló ($estado): $texto") }
    }
  }
}
