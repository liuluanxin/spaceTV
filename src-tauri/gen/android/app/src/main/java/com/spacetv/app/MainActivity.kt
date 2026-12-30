package com.spacetv.app

import android.content.ContentValues
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import java.io.File
import androidx.activity.OnBackPressedCallback

class MainActivity : TauriActivity() {
  private var playbackLandscape = false
  private var playbackPortrait = false
  private var handlingBack = false
  private var lightTheme = false
  private var castWebView: WebView? = null
  private val dlnaCast by lazy {
    DlnaCast(this) { payload ->
      runOnUiThread {
        val quoted = org.json.JSONObject.quote(payload)
        castWebView?.evaluateJavascript("window.onCastNative && window.onCastNative($quoted)", null)
      }
    }
  }
  private var pendingExport: String? = null
  private val exportLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
    val content = pendingExport
    pendingExport = null
    if (uri != null && content != null) {
      try {
        contentResolver.openOutputStream(uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
      } catch (_: Exception) {
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    castWebView = webView
    webView.addJavascriptInterface(NativeBridge(), "SpaceTVNative")
  }

  inner class NativeBridge {
    @JavascriptInterface
    fun openExternal(url: String): Boolean {
      val uri = Uri.parse(url)
      if (uri.scheme != "https" && uri.scheme != "http") return false
      return try {
        startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: Exception) {
        false
      }
    }

    @JavascriptInterface
    fun saveTextFile(fileName: String, content: String): String {
      val safeName = File(fileName).name.ifEmpty { "spacetv.json" }
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, safeName)
            put(MediaStore.Downloads.MIME_TYPE, "application/json")
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
          }
          val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return ""
          contentResolver.openOutputStream(uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) } ?: return ""
          "downloads"
        } else {
          runOnUiThread {
            pendingExport = content
            exportLauncher.launch(safeName)
          }
          "picker"
        }
      } catch (_: Exception) {
        ""
      }
    }

    @JavascriptInterface
    fun setLightTheme(light: Boolean) {
      runOnUiThread {
        lightTheme = light
        applySystemBarsForCurrentMode()
      }
    }

    @JavascriptInterface
    fun castAvailable(): Boolean = true

    @JavascriptInterface
    fun startCastDiscovery() {
      dlnaCast.startDiscovery()
    }

    @JavascriptInterface
    fun stopCastDiscovery() {
      dlnaCast.stopDiscovery()
    }

    @JavascriptInterface
    fun castPlay(deviceId: String, url: String, title: String, position: Int): Boolean {
      return dlnaCast.play(deviceId, url, title, position)
    }

    @JavascriptInterface
    fun castPause() {
      dlnaCast.pause()
    }

    @JavascriptInterface
    fun castResume() {
      dlnaCast.resume()
    }

    @JavascriptInterface
    fun castSeek(seconds: Int) {
      dlnaCast.seek(seconds)
    }

    @JavascriptInterface
    fun castStop() {
      dlnaCast.stop()
    }

    @JavascriptInterface
    fun castStatus(): String {
      return dlnaCast.statusJson()
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        dispatchAppBack()
      }
    })
    window.decorView.post {
      showSystemBars()
    }
  }

  override fun onResume() {
    super.onResume()
    window.decorView.post {
      applySystemBarsForCurrentMode()
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      window.decorView.post {
        applySystemBarsForCurrentMode()
      }
    }
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (keyCode == KeyEvent.KEYCODE_BACK) {
      dispatchAppBack()
      return true
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onDestroy() {
    dlnaCast.release()
    if (playbackLandscape || playbackPortrait) {
      playbackLandscape = false
      playbackPortrait = false
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
    super.onDestroy()
  }

  fun setPlaybackLandscape(landscape: Boolean) {
    runOnUiThread {
      playbackLandscape = landscape
      playbackPortrait = false
      requestedOrientation = if (landscape) {
        ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      } else {
        ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      }
      if (!landscape) {
        window.decorView.postDelayed({
          if (!playbackLandscape && !playbackPortrait) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
          }
        }, 600)
      }
      window.decorView.post {
        applySystemBarsForCurrentMode()
      }
    }
  }

  fun setPlaybackPortrait() {
    runOnUiThread {
      playbackLandscape = false
      playbackPortrait = true
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      window.decorView.post {
        applySystemBarsForCurrentMode()
      }
    }
  }

  private fun dispatchAppBack() {
    if (handlingBack) return
    handlingBack = true

    if (playbackLandscape || playbackPortrait) {
      exitLandscapePlayback()
      handlingBack = false
      return
    }

    val webView = findWebView(window.decorView)
    if (webView == null) {
      handlingBack = false
      finish()
      return
    }

    webView.evaluateJavascript(
      "(function(){try{return !!(window.handleAppBack&&window.handleAppBack());}catch(e){return false;}})()"
    ) { result ->
      val handledByPage = result == "true"
      if (!handledByPage) {
        if (webView.canGoBack()) {
          webView.goBack()
        } else {
          finish()
        }
      }
      handlingBack = false
    }
  }

  private fun exitLandscapePlayback() {
    setPlaybackLandscape(false)
    val webView = findWebView(window.decorView)
    webView?.evaluateJavascript(
      "window.exitPlaybackFullscreen && window.exitPlaybackFullscreen();",
      null
    )
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        val found = findWebView(view.getChildAt(index))
        if (found != null) return found
      }
    }
    return null
  }

  private fun applySystemBarsForCurrentMode() {
    if (playbackLandscape || playbackPortrait) {
      hideSystemBars()
    } else {
      showSystemBars()
    }
  }

  @Suppress("DEPRECATION")
  private fun applySystemBarColors() {
    val color = if (lightTheme) Color.rgb(239, 234, 227) else Color.rgb(18, 18, 20)
    window.statusBarColor = color
    window.navigationBarColor = if (lightTheme && Build.VERSION.SDK_INT < Build.VERSION_CODES.O) Color.BLACK else color
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      window.insetsController?.setSystemBarsAppearance(if (lightTheme) mask else 0, mask)
    } else if (lightTheme) {
      var flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) flags = flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
      window.decorView.systemUiVisibility = flags
    }
  }

  private fun showSystemBars() {
    window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.setDecorFitsSystemWindows(true)
      window.insetsController?.show(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
    }
    applySystemBarColors()
  }

  private fun hideSystemBars() {
    window.setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.setDecorFitsSystemWindows(false)
      window.insetsController?.let {
        it.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
        it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = (
        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
          or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
          or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          or View.SYSTEM_UI_FLAG_FULLSCREEN
        )
    }
  }
}
