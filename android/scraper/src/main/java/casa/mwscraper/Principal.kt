package casa.mwscraper

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.concurrent.thread

/** La única pantalla: el Scraper de la web, y por encima lo que solo puede hacer la app (conectar, avisar, actualizarse). */
class Principal : ComponentActivity() {
  private lateinit var raiz: FrameLayout
  private lateinit var web: WebView
  private lateinit var aviso: LinearLayout
  private var elegirFichero: ValueCallback<Array<Uri>>? = null
  private var huboError = false
  private var cargada = false
  private val actualizador by lazy { Actualizador(this) }

  private val permisoAvisos = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
  private val fichero = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
    elegirFichero?.onReceiveValue(if (uri == null) null else arrayOf(uri))
    elegirFichero = null
  }

  override fun onCreate(estado: Bundle?) {
    super.onCreate(estado)
    raiz = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.fondo)) }
    web = crearWeb()
    aviso = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(getColor(R.color.fondo))
      setPadding(dp(28), dp(28), dp(28), dp(28))
      // Que un toque en la pantalla de aviso no llegue a la web que hay debajo.
      isClickable = true
    }
    raiz.addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    raiz.addView(aviso, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    setContentView(raiz)
    // Android 15 pinta bajo las barras del sistema: se deja su hueco, y el del teclado cuando está abierto.
    ViewCompat.setOnApplyWindowInsetsListener(raiz) { v, i ->
      val b = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      v.setPadding(b.left, b.top, b.right, b.bottom)
      WindowInsetsCompat.CONSUMED
    }
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (aviso.visibility == View.VISIBLE) { moveTaskToBack(true); return }
        web.evaluateJavascript(ATRAS) { if (it != "true") moveTaskToBack(true) }
      }
    })
    if (Conexion.casa(this).isEmpty() && Conexion.fuera(this).isEmpty()) pedirDireccion() else conectar()
  }

  /* ---------------------------------------------------------------- conexión */

  private fun conectar() {
    esperando("Conectando con tu servidor…")
    thread {
      val sitio = Conexion.elegir(this)
      runOnUiThread {
        if (isDestroyed) return@runOnUiThread
        if (sitio == null) sinConexion() else abrirScraper()
      }
    }
  }

  private fun abrirScraper() {
    cargada = false
    Conexion.ponerSesion(this)
    web.loadUrl("${Conexion.base}/scraper")
  }

  private fun sinConexion() = mostrar("No se llega al servidor", "Comprueba que tienes conexión. Si el servidor se está reiniciando, espera un momento.") {
    boton("Reintentar") { conectar() }
    boton("Cambiar la dirección") { pedirDireccion() }
  }

  private fun pedirDireccion() = mostrar("MWScraper", "Escribe la dirección de tu servidor de MediaWatch. Si lo haces desde casa, la de fuera se aprende sola.") {
    val casa = campo("En casa (por ejemplo 192.168.1.10)", Conexion.casa(this@Principal))
    val fuera = campo("Fuera de casa (opcional)", Conexion.fuera(this@Principal))
    boton("Conectar") {
      var c = Conexion.normalizar(casa.text.toString())
      var f = Conexion.normalizar(fuera.text.toString())
      // Un dominio escrito en el primer campo es la dirección de fuera.
      if (c.startsWith("https://") && f.isEmpty()) { f = c; c = "" }
      if (c.isEmpty() && f.isEmpty()) {
        casa.error = "No parece una dirección"
      } else {
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(casa.windowToken, 0)
        Conexion.guardar(this@Principal, c, f)
        conectar()
      }
    }
    if (cargada) boton("Cancelar") { aviso.visibility = View.GONE }
  }

  /* --------------------------------------------------------------------- web */

  @SuppressLint("SetJavaScriptEnabled")
  private fun crearWeb(): WebView = WebView(this).apply {
    setBackgroundColor(getColor(R.color.fondo))
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = true
    settings.allowFileAccess = false
    settings.allowContentAccess = true // la imagen que se elige para subir llega como content://
    settings.userAgentString += " MWScraper/${BuildConfig.VERSION_NAME}"
    CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
    addJavascriptInterface(Puente(), "MWApp")
    webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
        val destino = r.url
        if (destino.toString().startsWith(Conexion.base + "/")) return false
        // TMDb, IMDb… se abren en el navegador. El puente con la app no se enseña a nadie más.
        if (destino.scheme == "https" || destino.scheme == "http") {
          try { startActivity(Intent(Intent.ACTION_VIEW, destino)) } catch (_: ActivityNotFoundException) { }
        }
        return true
      }

      override fun onPageStarted(v: WebView, url: String, icono: Bitmap?) { huboError = false }

      override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) { if (r.isForMainFrame) huboError = true }

      override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, e: WebResourceResponse) { if (r.isForMainFrame && e.statusCode >= 500) huboError = true }

      override fun onPageFinished(v: WebView, url: String) {
        if (huboError) { sinConexion(); return }
        val primera = !cargada
        cargada = true
        aviso.visibility = View.GONE
        Conexion.recordarSesion(this@Principal)
        if (primera) { actualizador.mirar(aMano = false); ponerseAlCorriente() }
      }

      override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean {
        // Android ha cerrado el navegador interno por memoria: sin esto se cerraría la app entera.
        raiz.removeView(v)
        v.destroy()
        web = crearWeb()
        raiz.addView(web, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        conectar()
        return true
      }
    }
    webChromeClient = object : WebChromeClient() {
      override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
        elegirFichero?.onReceiveValue(null)
        elegirFichero = cb
        return try {
          fichero.launch("image/*")
          true
        } catch (_: ActivityNotFoundException) {
          elegirFichero = null
          false
        }
      }
    }
  }

  /** Lo que la web puede pedirle a la app. Llega por un hilo que no es el de la pantalla. */
  private inner class Puente {
    @JavascriptInterface
    fun trabajo() = runOnUiThread {
      Conexion.recordarSesion(this@Principal)
      if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        permisoAvisos.launch(Manifest.permission.POST_NOTIFICATIONS)
      }
      Vigia.arrancar(this@Principal)
    }

    /** Se acaba de entrar o de cerrar la sesión. */
    @JavascriptInterface
    fun sesion() = runOnUiThread { Conexion.recordarSesion(this@Principal) }

    @JavascriptInterface
    fun opciones() = runOnUiThread { abrirOpciones() }
  }

  private fun abrirOpciones() {
    val donde = if (Conexion.base == Conexion.fuera(this)) "desde fuera" else "en casa"
    AlertDialog.Builder(this).setTitle("MWScraper ${BuildConfig.VERSION_NAME} · $donde")
      .setItems(arrayOf("Recargar", "Buscar actualización", "Cambiar la dirección del servidor")) { _, i ->
        when (i) {
          0 -> conectar()
          1 -> actualizador.mirar(aMano = true)
          else -> pedirDireccion()
        }
      }.setNegativeButton("Cerrar", null).show()
  }

  /** Al abrir: lo que ya acabó no se avisa (se ve en pantalla) y lo que siga en marcha, lanzado desde otro sitio, se sigue. */
  private fun ponerseAlCorriente() {
    if (!Conexion.haySesion(this)) return
    thread {
      val t = try { Trabajos.pedir(this) } catch (_: Exception) { return@thread }
      Trabajos.recienTerminados(this, t)
      if (t.any { it.corriendo }) runOnUiThread { if (visible) Vigia.arrancar(this) }
    }
  }

  override fun onStart() {
    super.onStart()
    visible = true
    if (!cargada) return
    // Se ha vuelto a la app, quizá desde otra red. La de fuera también contesta estando en casa: por eso se mira primero si ya se llega por la de casa.
    thread {
      val casa = Conexion.casa(this)
      val yaEnCasa = Conexion.base != casa && Conexion.probar(this, casa)
      val vale = !yaEnCasa && Conexion.probar(this, Conexion.base, 4000)
      runOnUiThread { if (!isDestroyed) { if (vale) ponerseAlCorriente() else conectar() } }
    }
  }

  override fun onStop() {
    if (cargada) Conexion.recordarSesion(this)
    visible = false
    super.onStop()
  }

  override fun onDestroy() {
    raiz.removeView(web)
    web.destroy()
    super.onDestroy()
  }

  /* ---------------------------------------------------------------- pantallas */

  private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

  private fun mostrar(titulo: String, texto: String, resto: LinearLayout.() -> Unit) {
    aviso.removeAllViews()
    if (titulo.isNotEmpty()) {
      aviso.addView(TextView(this).apply { text = titulo; textSize = 24f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setTypeface(typeface, Typeface.BOLD) })
    }
    aviso.addView(TextView(this).apply { text = texto; textSize = 15f; setTextColor(0xFF9A9FB2.toInt()); gravity = Gravity.CENTER; setPadding(0, dp(10), 0, dp(18)) })
    aviso.resto()
    aviso.visibility = View.VISIBLE
  }

  private fun esperando(texto: String) = mostrar("", texto) { addView(ProgressBar(context)) }

  private fun LinearLayout.boton(texto: String, alPulsar: () -> Unit) = addView(
    Button(context).apply { text = texto; isAllCaps = false; textSize = 16f; setOnClickListener { alPulsar() } },
    LinearLayout.LayoutParams(MATCH_PARENT, dp(54)).apply { topMargin = dp(8) },
  )

  private fun LinearLayout.campo(pista: String, valor: String) = EditText(context).apply {
    hint = pista
    setText(valor)
    setSingleLine()
    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
  }.also { addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = dp(6) }) }

  companion object {
    @Volatile
    var visible = false
      private set

    /** Atrás: si se está pidiendo el PIN, lo cierra; si no, que decida la web. */
    private const val ATRAS =
      "(function(){if(document.getElementById('pedir-pin')){window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return true}return !!(window.mwAtras&&window.mwAtras())})()"
  }
}
