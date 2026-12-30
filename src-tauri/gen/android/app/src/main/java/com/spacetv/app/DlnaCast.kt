package com.spacetv.app

import android.content.Context
import android.net.wifi.WifiManager
import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.StringReader
import java.net.DatagramPacket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.URI
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class DlnaCast(
  private val context: Context,
  private val emit: (String) -> Unit
) {
  private data class Renderer(
    val id: String,
    val name: String,
    val controlUrl: String
  )

  private val devices = ConcurrentHashMap<String, Renderer>()
  private val seenLocations = ConcurrentHashMap.newKeySet<String>()
  private val worker = Executors.newSingleThreadExecutor()
  private val discovering = AtomicBoolean(false)
  private var multicastLock: WifiManager.MulticastLock? = null
  private var active: Renderer? = null
  private var pollThread: Thread? = null
  @Volatile private var lastState = "idle"
  @Volatile private var lastPosition = 0
  @Volatile private var lastDuration = 0

  fun startDiscovery() {
    if (!discovering.compareAndSet(false, true)) return
    devices.clear()
    seenLocations.clear()
    publishDevices()
    worker.execute {
      acquireMulticast()
      try {
        searchRenderers()
      } finally {
        releaseMulticast()
        discovering.set(false)
        emit(JSONObject().put("type", "discoveryDone").toString())
      }
    }
  }

  fun stopDiscovery() {
    discovering.set(false)
  }

  fun play(deviceId: String, mediaUrl: String, title: String, position: Int): Boolean {
    val renderer = devices[deviceId] ?: return false
    if (!isHttpUrl(mediaUrl)) return false
    worker.execute {
      try {
        val safeTitle = title.ifBlank { "宇宙" }.take(80)
        val started = setUri(renderer, mediaUrl, safeTitle) || setUri(renderer, mediaUrl, "")
        if (!started) {
          emitError("电视没有接受这个播放地址")
          return@execute
        }
        if (!soap(renderer, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>")) {
          emitError("电视没有开始播放")
          return@execute
        }
        active = renderer
        lastState = "playing"
        if (position > 2) {
          Thread.sleep(800)
          seekInternal(position)
        }
        startPolling()
        emitStatus()
      } catch (_: Exception) {
        emitError("投屏失败")
      }
    }
    return true
  }

  fun pause() {
    val renderer = active ?: return
    worker.execute {
      if (soap(renderer, "Pause", "<InstanceID>0</InstanceID>")) {
        lastState = "paused"
        emitStatus()
      } else {
        emitError("暂停失败")
      }
    }
  }

  fun resume() {
    val renderer = active ?: return
    worker.execute {
      if (soap(renderer, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>")) {
        lastState = "playing"
        emitStatus()
      } else {
        emitError("继续播放失败")
      }
    }
  }

  fun seek(seconds: Int) {
    if (active == null) return
    worker.execute { seekInternal(seconds.coerceAtLeast(0)) }
  }

  fun stop() {
    val renderer = active
    active = null
    lastState = "idle"
    pollThread?.interrupt()
    pollThread = null
    if (renderer != null) {
      worker.execute {
        soap(renderer, "Stop", "<InstanceID>0</InstanceID>")
        emitStatus()
      }
    } else {
      emitStatus()
    }
  }

  fun statusJson(): String {
    return JSONObject()
      .put("type", "cast")
      .put("state", lastState)
      .put("position", lastPosition)
      .put("duration", lastDuration)
      .put("device", active?.name ?: "")
      .put("deviceId", active?.id ?: "")
      .toString()
  }

  fun release() {
    stopDiscovery()
    stop()
    worker.shutdownNow()
  }

  private fun seekInternal(seconds: Int) {
    val renderer = active ?: return
    val target = formatTime(seconds)
    if (soap(renderer, "Seek", "<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>$target</Target>")) {
      lastPosition = seconds
      emitStatus()
    }
  }

  private fun startPolling() {
    pollThread?.interrupt()
    pollThread = Thread {
      while (active != null && !Thread.currentThread().isInterrupted) {
        try {
          refreshPosition()
          Thread.sleep(2000)
        } catch (_: InterruptedException) {
          break
        } catch (_: Exception) {
        }
      }
    }.also { it.start() }
  }

  private fun refreshPosition() {
    val renderer = active ?: return
    val body = soapBody(renderer, "GetPositionInfo", "<InstanceID>0</InstanceID>") ?: return
    lastPosition = parseTime(tagValue(body, "RelTime"))
    lastDuration = parseTime(tagValue(body, "TrackDuration"))
    val transport = soapBody(renderer, "GetTransportInfo", "<InstanceID>0</InstanceID>")
    val state = tagValue(transport ?: "", "CurrentTransportState")
    lastState = when (state) {
      "PLAYING" -> "playing"
      "PAUSED_PLAYBACK" -> "paused"
      "STOPPED", "NO_MEDIA_PRESENT" -> "stopped"
      else -> lastState
    }
    emitStatus()
  }

  private fun searchRenderers() {
    val socket = MulticastSocket(null)
    try {
      socket.reuseAddress = true
      socket.bind(InetSocketAddress(0))
      socket.soTimeout = 400
      val group = InetAddress.getByName("239.255.255.250")
      val targets = listOf(
        "urn:schemas-upnp-org:device:MediaRenderer:1",
        "ssdp:all"
      )
      repeat(2) {
        for (target in targets) {
          val payload = (
            "M-SEARCH * HTTP/1.1\r\n" +
              "HOST: 239.255.255.250:1900\r\n" +
              "MAN: \"ssdp:discover\"\r\n" +
              "MX: 2\r\n" +
              "ST: $target\r\n\r\n"
            ).toByteArray(Charsets.UTF_8)
          socket.send(DatagramPacket(payload, payload.size, group, 1900))
        }
        val deadline = System.currentTimeMillis() + 2200
        val buffer = ByteArray(2048)
        while (discovering.get() && System.currentTimeMillis() < deadline) {
          try {
            val packet = DatagramPacket(buffer, buffer.size)
            socket.receive(packet)
            val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
            val location = headerValue(text, "LOCATION") ?: continue
            rememberRenderer(location)
          } catch (_: Exception) {
          }
        }
      }
    } catch (_: Exception) {
      emitError("无法搜索局域网设备")
    } finally {
      socket.close()
    }
  }

  private fun rememberRenderer(location: String) {
    if (!isHttpUrl(location) || !seenLocations.add(location)) return
    val xml = httpGet(location) ?: return
    if (!xml.contains("AVTransport", ignoreCase = true)) return
    val control = findControlUrl(xml, location) ?: return
    val name = tagValue(xml, "friendlyName").ifBlank { "局域网设备" }
    val id = tagValue(xml, "UDN").ifBlank { location }
    if (devices.putIfAbsent(id, Renderer(id, name, control)) == null) {
      publishDevices()
    }
  }

  private fun findControlUrl(xml: String, location: String): String? {
    val factory = XmlPullParserFactory.newInstance()
    val parser = factory.newPullParser()
    parser.setInput(StringReader(xml))
    var urlBase = ""
    var inService = false
    var serviceType = ""
    var controlUrl = ""
    var event = parser.eventType
    while (event != XmlPullParser.END_DOCUMENT) {
      when (event) {
        XmlPullParser.START_TAG -> when (parser.name) {
          "URLBase" -> urlBase = parser.nextText().trim()
          "service" -> {
            inService = true
            serviceType = ""
            controlUrl = ""
          }
          "serviceType" -> if (inService) serviceType = parser.nextText().trim()
          "controlURL" -> if (inService) controlUrl = parser.nextText().trim()
        }
        XmlPullParser.END_TAG -> if (parser.name == "service" && inService) {
          if (serviceType.contains("AVTransport", ignoreCase = true) && controlUrl.isNotBlank()) {
            return resolveUrl(urlBase.ifBlank { location }, controlUrl)
          }
          inService = false
        }
      }
      event = parser.next()
    }
    return null
  }

  private fun setUri(renderer: Renderer, mediaUrl: String, title: String): Boolean {
    val metadata = if (title.isBlank()) "" else didl(mediaUrl, title)
    val args = "<InstanceID>0</InstanceID><CurrentURI>${xmlEscape(mediaUrl)}</CurrentURI><CurrentURIMetaData>${xmlEscape(metadata)}</CurrentURIMetaData>"
    return soap(renderer, "SetAVTransportURI", args)
  }

  private fun soap(renderer: Renderer, action: String, inner: String): Boolean {
    return soapBody(renderer, action, inner) != null
  }

  private fun soapBody(renderer: Renderer, action: String, inner: String): String? {
    val envelope = """<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:$action xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">$inner</u:$action></s:Body>
</s:Envelope>"""
    return try {
      val connection = URL(renderer.controlUrl).openConnection() as HttpURLConnection
      connection.connectTimeout = 4000
      connection.readTimeout = 4000
      connection.requestMethod = "POST"
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
      connection.setRequestProperty("SOAPACTION", "\"urn:schemas-upnp-org:service:AVTransport:1#$action\"")
      connection.outputStream.use { it.write(envelope.toByteArray(Charsets.UTF_8)) }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
      connection.disconnect()
      if (code in 200..299) body else null
    } catch (_: Exception) {
      null
    }
  }

  private fun httpGet(url: String): String? {
    return try {
      val connection = URL(url).openConnection() as HttpURLConnection
      connection.connectTimeout = 3000
      connection.readTimeout = 3000
      connection.instanceFollowRedirects = false
      val code = connection.responseCode
      if (code !in 200..299) {
        connection.disconnect()
        return null
      }
      val text = connection.inputStream.bufferedReader().use { reader ->
        val buffer = CharArray(8192)
        val out = StringBuilder()
        while (out.length < 200_000) {
          val read = reader.read(buffer)
          if (read <= 0) break
          out.append(buffer, 0, read)
        }
        out.toString()
      }
      connection.disconnect()
      text
    } catch (_: Exception) {
      null
    }
  }

  private fun publishDevices() {
    val list = JSONArray()
    devices.values.sortedBy { it.name }.forEach { device ->
      list.put(JSONObject().put("id", device.id).put("name", device.name))
    }
    emit(JSONObject().put("type", "devices").put("devices", list).toString())
  }

  private fun emitStatus() {
    emit(statusJson())
  }

  private fun emitError(message: String) {
    emit(JSONObject().put("type", "error").put("message", message).toString())
  }

  private fun acquireMulticast() {
    try {
      val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      multicastLock = wifi.createMulticastLock("spacetv-dlna").apply {
        setReferenceCounted(false)
        acquire()
      }
    } catch (_: Exception) {
    }
  }

  private fun releaseMulticast() {
    try {
      if (multicastLock?.isHeld == true) multicastLock?.release()
    } catch (_: Exception) {
    }
    multicastLock = null
  }

  private fun headerValue(response: String, name: String): String? {
    return response.lineSequence()
      .map { it.trim() }
      .firstOrNull { it.startsWith("$name:", ignoreCase = true) }
      ?.substringAfter(':')
      ?.trim()
      ?.takeIf { it.isNotEmpty() }
  }

  private fun tagValue(xml: String, tag: String): String {
    val pattern = Regex("<$tag[^>]*>([\\s\\S]*?)</$tag>", RegexOption.IGNORE_CASE)
    return pattern.find(xml)?.groupValues?.getOrNull(1)?.trim().orEmpty()
  }

  private fun resolveUrl(base: String, path: String): String? {
    return try {
      val resolved = URI(base).resolve(path).toString()
      if (isHttpUrl(resolved)) resolved else null
    } catch (_: Exception) {
      null
    }
  }

  private fun isHttpUrl(value: String): Boolean {
    return value.startsWith("http://") || value.startsWith("https://")
  }

  private fun didl(mediaUrl: String, title: String): String {
    return """<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${xmlEscape(title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:application/vnd.apple.mpegurl:*">${xmlEscape(mediaUrl)}</res></item></DIDL-Lite>"""
  }

  private fun xmlEscape(value: String): String {
    return value
      .replace("&", "&amp;")
      .replace("<", "&lt;")
      .replace(">", "&gt;")
      .replace("\"", "&quot;")
      .replace("'", "&apos;")
  }

  private fun formatTime(seconds: Int): String {
    val total = seconds.coerceAtLeast(0)
    val hour = total / 3600
    val minute = (total % 3600) / 60
    val second = total % 60
    return "%02d:%02d:%02d".format(hour, minute, second)
  }

  private fun parseTime(value: String): Int {
    val parts = value.split(':')
    if (parts.size != 3) return 0
    val hour = parts[0].toIntOrNull() ?: return 0
    val minute = parts[1].toIntOrNull() ?: return 0
    val second = parts[2].substringBefore('.').toIntOrNull() ?: return 0
    return hour * 3600 + minute * 60 + second
  }
}
