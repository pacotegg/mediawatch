package casa.tvwatch

import casa.tvwatch.datos.Calidad
import casa.tvwatch.datos.InfoReproduccion
import casa.tvwatch.datos.PistaAudio
import casa.tvwatch.datos.Video
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DlnaTest {
  @Test fun rangos() {
    assertEquals(0L..99L, leerRango("bytes=0-", 100))
    assertEquals(10L..19L, leerRango("bytes=10-19", 100))
    assertEquals(90L..99L, leerRango("bytes=-10", 100))
    assertEquals(50L..99L, leerRango("bytes=50-5000", 100))
    for (malo in listOf("bytes=100-", "bytes=-", "bytes=20-10", "bytes=a-b", "bytes=0-1,5-6", "bytes=99999999999999999999-")) assertNull(malo, leerRango(malo, 100))
  }

  @Test fun horas() {
    assertEquals(3723.5, segundosDe("1:02:03.500")!!, 0.001)
    assertEquals(3723.0, segundosDe("01:02:03")!!, 0.001)
    assertNull(segundosDe("NOT_IMPLEMENTED"))
    assertNull(segundosDe(null))
    assertEquals("1:02:03", horaDe(3723.9))
    assertEquals("0:00:00", horaDe(-4.0))
  }

  @Test fun fichaDelAparato() {
    val xml = """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
      <friendlyName>Salón &amp; cocina</friendlyName><modelName>WHD93</modelName><serviceList>
      <service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>
      <service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>avt/control</controlURL></service></serviceList></device></root>"""
    val a = leerAparato(xml, "http://192.168.1.20:8000/dev/desc.xml")!!
    assertEquals("Salón & cocina", a.nombre)
    assertEquals("http://192.168.1.20:8000/dev/avt/control", a.avt)
    assertEquals("http://192.168.1.20:8000/rc", a.volumen)
    assertNull(a.conexiones)
    assertNull("un router no es un reproductor", leerAparato("<root><device><friendlyName>Router</friendlyName></device></root>", "http://192.168.1.1/d.xml"))
  }

  @Test fun tituloConSimbolosNoRompeLaFicha() {
    val f = Didl.de("Tom & Jerry <\"1\">", "http://x/a.mkv", "video/x-matroska", Didl.ORIGINAL, 10, 60.0)
    assertTrue(f.contains("Tom &amp; Jerry &lt;&quot;1&quot;&gt;"))
    assertEquals(f, leerXml(escaparXml(f)))
  }

  @Test fun relojDelAparato() {
    assertFalse(esRelojDelVideo(2.0, 600.0))
    assertTrue(esRelojDelVideo(601.0, 600.0))
    assertFalse("desde el principio da igual", esRelojDelVideo(2.0, 0.0))
  }

  @Test fun listas() {
    val m = "#EXTM3U\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9,BANDWIDTH=1200000,RESOLUTION=854x480\nbaja.m3u8?audio=2\n#EXT-X-STREAM-INF:BANDWIDTH=6000000\nalta.m3u8?audio=2\n"
    assertEquals("alta.m3u8?audio=2", mejorVariante(m))
    assertEquals("/api/play/5/hls/alta.m3u8?audio=2", resolver("/api/play/5/hls/master.m3u8", "alta.m3u8?audio=2"))
    assertEquals("/api/play/5/hls/alta/0.ts?audio=2", resolver("/api/play/5/hls/alta.m3u8", "/api/play/5/hls/alta/0.ts?audio=2"))
    assertEquals(listOf("a/0.ts" to 4.004, "a/1.ts" to 2.5), leerLista("#EXTM3U\n#EXTINF:4.004,\na/0.ts\n#EXTINF:2.5,\na/1.ts\n#EXT-X-ENDLIST"))
  }

  @Test fun trozosDeTamanoFijo() {
    val t = ByteArray(188 * 3) { 7 }
    val b = rellenar(t, 188 * 5)
    assertEquals(188 * 5, b.size)
    assertTrue(b.copyOf(t.size).contentEquals(t))
    assertEquals(0x47, b[188 * 3].toInt()); assertEquals(0x1F, b[188 * 4 + 1].toInt()); assertEquals(-1, b[188 * 5 - 1].toInt())
    assertEquals(188 * 2, rellenar(t, 188 * 2).size)
    val m = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080\nalta.m3u8?audio=2\n"
    val h = huecoPara(m, "alta.m3u8?audio=2", 2.5)
    assertEquals(0, h % 188)
    assertTrue("$h", h in 4_000_000..4_250_000)
  }

  @Test fun cuandoVaElOriginal() {
    val esp = PistaAudio(1, "eac3", "spa"); val ing = PistaAudio(2, "ac3", "eng")
    val i = InfoReproduccion(1, container = "matroska,webm", size = 9, video = Video("hevc", 1920, 1036), audio = listOf(esp, ing))
    assertTrue(convieneOriginal(i, esp, Calidad.ORIGINAL))
    assertFalse("otro idioma no se puede pedir por DLNA", convieneOriginal(i, ing, Calidad.ORIGINAL))
    assertFalse("HDR en una tele que no lo sabe sale gris", convieneOriginal(i.copy(video = Video("hevc", 3840, 2160, hdr = "HDR10")), esp, Calidad.ORIGINAL))
    assertFalse(convieneOriginal(i.copy(video = Video("av1", 1920, 1080)), esp, Calidad.ORIGINAL))
    assertFalse(convieneOriginal(i, esp, Calidad.MEDIA))
    assertFalse("pesa más de lo elegido", convieneOriginal(i.copy(bitrate = 9_000_000), esp, Calidad.HD_BAJA))
    assertFalse(convieneOriginal(i.copy(audio = listOf(PistaAudio(1, "dts"))), PistaAudio(1, "dts"), Calidad.ORIGINAL))
  }

  @Test fun `solo se ofrecen las calidades que cambian algo en ese video`() {
    assertEquals(listOf(Calidad.ORIGINAL, Calidad.K4_BAJA, Calidad.HD_ALTA), Calidad.utiles(2160, 3840, 18_000_000).take(3))
    assertEquals(listOf(Calidad.ORIGINAL, Calidad.HD_BAJA, Calidad.MEDIA), Calidad.utiles(800, 1920, 7_000_000).take(3))
    assertEquals(listOf(Calidad.ORIGINAL), Calidad.utiles(576, 720, 900_000))
    assertEquals("sin saber lo que pesa, todas las que caben", 7, Calidad.utiles(1080, 1920, 0).size - 1)
  }

  @Test fun `la calidad elegida en la ficha vale para ese titulo y para ningun otro`() {
    Calidad.elegirPara(5, Calidad.MEDIA)
    assertEquals(Calidad.MEDIA, Calidad.elegidaPara(5))
    assertEquals(null, Calidad.elegidaPara(6))
    Calidad.elegirPara(5, null)
    assertEquals(null, Calidad.elegidaPara(5))
  }
}
