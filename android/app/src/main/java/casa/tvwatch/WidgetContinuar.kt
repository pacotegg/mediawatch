package casa.tvwatch

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Shader
import android.widget.RemoteViews
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Api
import casa.tvwatch.datos.Titulo

/** «Continuar viendo» en la pantalla de inicio: los cuatro últimos carteles, y cada uno abre su ficha. */
class WidgetContinuar : AppWidgetProvider() {
  override fun onUpdate(c: Context, gestor: AppWidgetManager, ids: IntArray) {
    Ajustes.iniciar(c)
    Tareas.widget(c)
    Tareas.programar(c)
  }

  companion object {
    private fun ids(c: Context): IntArray =
      AppWidgetManager.getInstance(c)?.getAppWidgetIds(ComponentName(c, WidgetContinuar::class.java)) ?: IntArray(0)

    fun hay(c: Context) = ids(c).isNotEmpty()

    /** Pide la fila y la pinta. Fuera del hilo principal. */
    fun pintar(c: Context) {
      val ids = ids(c)
      if (ids.isEmpty()) return
      val titulos = Api.portada().rows.firstOrNull { it.key == "continue" }?.items.orEmpty().take(4)
      val v = RemoteViews(c.packageName, R.layout.widget)
      v.removeAllViews(R.id.widget_fila)
      for (t in titulos) {
        val cartel = RemoteViews(c.packageName, R.layout.widget_cartel)
        Api.bitmap(t.id, "poster", 240)?.let { cartel.setImageViewBitmap(R.id.widget_cartel, conBarra(it, t)) }
        cartel.setContentDescription(R.id.widget_cartel, t.title)
        cartel.setOnClickPendingIntent(R.id.widget_cartel, abrirFicha(c, t.id))
        v.addView(R.id.widget_fila, cartel)
      }
      v.setTextViewText(R.id.widget_titulo, if (titulos.isEmpty()) "No tienes nada a medias" else c.getString(R.string.widget_nombre))
      v.setOnClickPendingIntent(android.R.id.background, abrirFicha(c, null))
      AppWidgetManager.getInstance(c).updateAppWidget(ids, v)
    }

    /** Esquinas redondeadas y la barra de lo visto, ya dentro de la imagen. */
    private fun conBarra(b: Bitmap, t: Titulo): Bitmap {
      val w = b.width.toFloat()
      val h = b.height.toFloat()
      val sal = Bitmap.createBitmap(b.width, b.height, Bitmap.Config.ARGB_8888)
      val lienzo = Canvas(sal)
      val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
      lienzo.drawRoundRect(0f, 0f, w, h, w / 14, w / 14, p)
      p.shader = null
      p.color = 0x99000000.toInt()
      lienzo.drawRoundRect(w * .08f, h * .93f, w * .92f, h * .95f, 4f, 4f, p)
      p.color = 0xFFE0A340.toInt()
      lienzo.drawRoundRect(w * .08f, h * .93f, w * (.08f + .84f * t.avance.coerceAtLeast(.03f)), h * .95f, 4f, 4f, p)
      return sal
    }
  }
}
