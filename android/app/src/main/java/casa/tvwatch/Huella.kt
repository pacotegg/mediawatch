package casa.tvwatch

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.annotation.RequiresApi
import casa.tvwatch.datos.Ajustes
import casa.tvwatch.datos.Registro
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Entrar con la huella en vez de teclear el PIN. Solo si la persona lo pide al entrar.
 *
 * El PIN se guarda cifrado con una clave que vive en el almacén de claves de Android y que solo se abre con la huella o la
 * cara: ni la propia app puede leerlo sin ella. Si se añade otra huella al móvil, la clave deja de valer y se vuelve a pedir
 * el PIN. Desde Android 11, que es cuando el sistema trae todo esto sin librerías.
 */
object Huella {
  private const val LLAVERO = "AndroidKeyStore"
  private const val CIFRADO = "AES/GCM/NoPadding"

  fun disponible(a: Activity): Boolean {
    if (Build.VERSION.SDK_INT < 30) return false
    return a.getSystemService(BiometricManager::class.java)
      ?.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
  }

  fun guardada(perfil: Int) = Ajustes.pinCifrado(perfil) != null

  fun olvidar(perfil: Int) {
    Ajustes.guardarPinCifrado(perfil, null)
    runCatching { KeyStore.getInstance(LLAVERO).apply { load(null) }.deleteEntry("pin$perfil") }
  }

  @RequiresApi(30)
  fun guardar(a: Activity, perfil: Int, pin: String, alAcabar: () -> Unit) {
    try {
      val clave = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, LLAVERO).run {
        init(
          KeyGenParameterSpec.Builder("pin$perfil", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build(),
        )
        generateKey()
      }
      val c = Cipher.getInstance(CIFRADO).apply { init(Cipher.ENCRYPT_MODE, clave) }
      preguntar(a, "Usar la huella para entrar", c, alFallar = alAcabar) {
        val sal = it.iv + it.doFinal(pin.toByteArray())
        Ajustes.guardarPinCifrado(perfil, Base64.encodeToString(sal, Base64.NO_WRAP))
        alAcabar()
      }
    } catch (e: Exception) {
      Registro.w("huella", "no se pudo guardar: ${e.javaClass.simpleName}")
      alAcabar()
    }
  }

  @RequiresApi(30)
  fun leer(a: Activity, perfil: Int, nombre: String, alTener: (String) -> Unit) {
    try {
      val datos = Base64.decode(Ajustes.pinCifrado(perfil) ?: return, Base64.NO_WRAP)
      val clave = KeyStore.getInstance(LLAVERO).apply { load(null) }.getKey("pin$perfil", null) as SecretKey
      // Los 12 primeros bytes son el arranque de GCM, que `guardar` deja delante.
      val c = Cipher.getInstance(CIFRADO).apply { init(Cipher.DECRYPT_MODE, clave, GCMParameterSpec(128, datos, 0, 12)) }
      preguntar(a, "Entrar como $nombre", c, alFallar = {}) { alTener(String(it.doFinal(datos, 12, datos.size - 12))) }
    } catch (e: Exception) {
      // Han cambiado las huellas del móvil: se olvida y se teclea el PIN.
      Registro.w("huella", "la guardada ya no vale: ${e.javaClass.simpleName}")
      olvidar(perfil)
    }
  }

  @RequiresApi(30)
  private fun preguntar(a: Activity, titulo: String, c: Cipher, alFallar: () -> Unit, alValer: (Cipher) -> Unit) {
    BiometricPrompt.Builder(a)
      .setTitle(titulo)
      .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
      .setNegativeButton("Con el PIN", a.mainExecutor) { _, _ -> alFallar() }
      .build()
      .authenticate(
        BiometricPrompt.CryptoObject(c), CancellationSignal(), a.mainExecutor,
        object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
            val listo = r.cryptoObject?.cipher
            if (listo == null) alFallar() else runCatching { alValer(listo) }.onFailure { alFallar() }
          }
          override fun onAuthenticationError(codigo: Int, texto: CharSequence?) = alFallar()
        },
      )
  }
}
