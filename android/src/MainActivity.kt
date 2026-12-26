@file:Suppress("DEPRECATION")
package io.github.overblue026.stagelyrics

import android.app.Activity
import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.view.Display
import android.view.View
import android.view.Window
import android.view.WindowManager
import android.webkit.*
import org.json.JSONObject

class MainActivity : Activity() {
    private val home = "https://stage.invalid/index.html"
    private lateinit var control: WebView
    private lateinit var files: Files
    private val library by lazy { Library(this) }
    private val search = java.util.concurrent.Executors.newFixedThreadPool(2)
    private val thread = HandlerThread("StageEncoder")
    private lateinit var worker: Handler
    private var folder = -1
    private var picker: ValueCallback<Array<Uri>>? = null
    private var stage: Presentation? = null
    private var capture: Presentation? = null
    private var virtual: VirtualDisplay? = null
    private var renderer: Renderer? = null
    private val displays get() = getSystemService(DisplayManager::class.java)

    private fun immersive(w: Window) {
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED)
        w.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
    }
    override fun onWindowFocusChanged(focus: Boolean) {
        super.onWindowFocusChanged(focus)
        if (focus) immersive(window)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        immersive(window)
        files = Files(this)
        files.cleanVideo()
        thread.start()
        worker = Handler(thread.looper)
        control = view(this)
        control.addJavascriptInterface(Bridge(),"StageAndroid")
        control.webChromeClient = object: WebChromeClient() {
            override fun onShowFileChooser(webView: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                picker?.onReceiveValue(null)
                picker = callback
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    type = "*/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                try { startActivityForResult(intent, 2) }
                catch (_: Exception) { picker=null; callback.onReceiveValue(null) }
                return true
            }
        }
        setContentView(control)
        control.loadUrl(home)
    }
    private fun view(ctx: Context): WebView = WebView(ctx).apply {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = 100
        }
        setBackgroundColor(0xff16151e.toInt())
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val u = request.url
                return if (u.scheme == "https" && u.host == "stage.invalid" && u.path == "/index.html")
                    WebResourceResponse("text/html","UTF-8",assets.open("index.html"))
                else WebResourceResponse("text/plain","UTF-8",403,"Offline", emptyMap(),null)
            }
        }
    }
    private fun present(display: Display, key: String, external: Boolean): Presentation {
        require(key.matches(Regex("[-a-f0-9]{36}")))
        val p = Presentation(this, display, R.style.Stage)
        val web = view(p.context)
        p.setOnDismissListener {
            web.destroy()
            if (stage === p) {
                stage = null
                if (!isDestroyed) control.evaluateJavascript("window.dispatchEvent(new Event('stage-disconnected'))", null)
            }
        }
        p.setContentView(web)
        p.setCancelable(false)
        immersive(p.window!!)
        p.show()
        p.window!!.setLayout(-1,-1)
        web.loadUrl(home+"?surface="+key+(if(external)"&external=1" else ""))
        return p
    }
    private fun reply(id: Int, value: Any? = null, error: Throwable? = null) {
        val payload = when {
            error != null -> JSONObject.quote(error.message ?: error.javaClass.simpleName)
            value is String -> JSONObject.quote(value)
            else -> value?.toString() ?: "null"
        }
        runOnUiThread {
            if (!isDestroyed) control.evaluateJavascript("window.__stageReply?.($id,"+(error==null)+",$payload)",null)
        }
    }
    private fun ui(id: Int, block: () -> Unit) {
        runOnUiThread {
            if (!isDestroyed) try { block() } catch(e: Throwable) { reply(id,error=e) }
        }
    }
    private fun dismissCapture() {
        capture?.dismiss()
        capture = null
        virtual?.release()
        virtual = null
    }
    private inner class Bridge {
        @JavascriptInterface fun request(id: Int, op: String, body: String) {
            if(op=="lookup"){
                search.execute {
                    try { reply(id, library.lookup(JSONObject(body).getString("url"))) }
                    catch(e:Throwable){reply(id,error=e)}
                }
                return
            }
            worker.post {
                try {
                    val d = JSONObject(body)
                    when (op) {
                        "library" -> reply(id,library.run(d))
                        "folder" -> ui(id) {
                            require(folder == -1)
                            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), 1)
                            folder = id
                        }
                        "mirror" -> ui(id) {
                            val display = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)
                                .firstOrNull { it.displayId != virtual?.display?.displayId }
                                ?: error("请先连接支持独立显示的外接屏幕")
                            stage?.dismiss()
                            stage = present(display,d.getString("key"),true)
                            reply(id)
                        }
                        "unmirror" -> ui(id) { stage?.dismiss(); stage=null; reply(id) }
                        "capable" -> reply(id,Encoder.capable(d))
                        "openSurface" -> {
                            require(renderer == null)
                            val enc = Encoder(d,files)
                            val r = Renderer(enc,worker) { index,err -> reply(index,error=err) }
                            renderer = r
                            val surface = r.open()
                            ui(id) {
                                val flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
                                    DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION
                                val display = displays.createVirtualDisplay("Stage Lyrics",enc.width,enc.height+4,160,surface,flags)
                                    ?: error("无法创建离屏舞台")
                                virtual = display
                                capture = present(display.display,d.getString("key"),false)
                                reply(id,"OpenGL · MediaCodec")
                            }
                        }
                        "expect" -> renderer!!.expect(id,d.getInt("index"))
                        "closeSurface" -> ui(id) {
                            dismissCapture()
                            worker.post {
                                try { renderer?.close(); reply(id) } catch(e: Throwable) { reply(id,error=e) }
                                finally { renderer = null }
                            }
                        }
                        else -> {
                            if (op == "commit" && d.optString("output")=="video") renderer!!.finish()
                            reply(id,files.handle(op,d))
                        }
                    }
                } catch(e: Throwable) { reply(id,error=e) }
            }
        }
    }
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode,resultCode,data)
        val uri = if(resultCode == RESULT_OK) data?.data else null
        if (requestCode == 1) {
            val id = folder
            folder = -1
            worker.post {
                try { reply(id,uri?.let { files.add(it) }) }
                catch (e: Throwable) { reply(id,error=e) }
            }
        }
        if (requestCode == 2) {
            val clip = data?.clipData
            picker?.onReceiveValue(when {
                resultCode != RESULT_OK -> null
                clip != null -> Array(clip.itemCount) { clip.getItemAt(it).uri }
                uri != null -> arrayOf(uri)
                else -> null
            })
            picker = null
        }
    }
    override fun onBackPressed() { control.evaluateJavascript("window.__stageBack?.()",null) }
    override fun onDestroy() {
        dismissCapture()
        stage?.dismiss()
        picker?.onReceiveValue(null)
        control.destroy()
        worker.post { renderer?.close(); files.close(); thread.quitSafely() }
        search.shutdownNow()
        super.onDestroy()
    }
}
