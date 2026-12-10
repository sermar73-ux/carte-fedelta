package it.sergio.carte

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Base64
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * L'app è la pagina della cartella web/ (la stessa del sito per iPhone) dentro una WebView,
 * con in più: lettore di codici ML Kit, posizione, luminosità al massimo sulla carta, condivisione.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var pageReady = false

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var fileImages = false
    private var cameraUri: Uri? = null
    private var pendingWebCamera: PermissionRequest? = null
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null

    private val scanner by lazy { BarcodeScanning.getClient() }
    private val lettoreTesto by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    // Attivazione degli avvisi all'arrivo: posizione, poi notifiche, poi «Consenti sempre»
    private var avvisiId: String? = null
    private var chiestoNotifiche = false
    private var chiestoSempre = false

    // La pagina arriva da un indirizzo https interno all'app: per la WebView è un sito sicuro,
    // così fotocamera, posizione e archivio funzionano come su Chrome
    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)

        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.databaseEnabled = true
        web.settings.setGeolocationEnabled(true)
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.addJavascriptInterface(Bridge(), "AndroidApp")

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (!request.isForMainFrame || url.host == HOST) return false
                if (url.host == SITE) { cardFragment(url).takeIf { it.isNotEmpty() }?.let { openFragment(it) }; return true }
                // Gli altri link (per esempio quello dell'APK) si aprono nel browser
                return try { startActivity(Intent(Intent.ACTION_VIEW, url)); true } catch (e: ActivityNotFoundException) { true }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                pageReady = true
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            // Fotocamera dal vivo per il lettore dei codici a barre
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE !in request.resources) { request.deny(); return@runOnUiThread }
                    if (has(Manifest.permission.CAMERA)) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    else {
                        pendingWebCamera?.deny()
                        pendingWebCamera = request
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), PERM_CAMERA_WEB)
                    }
                }
            }

            // Posizione per proporre la carta del negozio dove sei
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (hasLocation()) { callback.invoke(origin, true, false); return }
                pendingGeo?.let { it.second.invoke(it.first, false, false) }
                pendingGeo = origin to callback
                requestPermissions(
                    arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                    PERM_LOCATION
                )
            }

            // Foto della carta (fotocamera o galleria) e file della copia da ripristinare
            override fun onShowFileChooser(view: WebView?, callback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                fileImages = params?.acceptTypes?.any { it.startsWith("image") } == true
                return if (!fileImages) launch(pickIntent("*/*"))
                else if (has(Manifest.permission.CAMERA)) launch(photoChooser(true))
                else { requestPermissions(arrayOf(Manifest.permission.CAMERA), PERM_CAMERA_PHOTO); true }
            }
        }

        Promemoria.programma(this)

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl(HOME + cardFragment(intent?.data))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val frag = cardFragment(intent.data)
        if (frag.isNotEmpty()) openFragment(frag)
    }

    /**
     * Una carta condivisa arriva come …/carte-fedelta/#carta=… (o #mostra=… dai link di Comandi);
     * notifiche e scorciatoie usano carte://apri?id=…&b=… per aprire subito una carta o un buono.
     */
    private fun cardFragment(url: Uri?): String = when {
        url == null -> ""
        url.scheme == "carte" && url.host == "apri" -> url.getQueryParameter("id")?.let { id ->
            "#apri=" + id + (url.getQueryParameter("b")?.let { "&b=$it" } ?: "")
        } ?: ""
        url.host == SITE -> url.encodedFragment?.takeIf { it.startsWith("carta=") || it.startsWith("mostra=") }?.let { "#$it" } ?: ""
        else -> ""
    }

    private fun openFragment(frag: String) {
        if (pageReady) web.evaluateJavascript("location.hash = " + JSONObject.quote(frag), null)
        else web.loadUrl(HOME + frag)
    }

    /** Indietro chiude prima la carta o il modulo aperto; altrimenti esce come sempre. */
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!pageReady) { defaultBack(); return }
        web.evaluateJavascript("(window.__indietro && window.__indietro()) ? 'y' : 'n'") { r ->
            if (r != "\"y\"") defaultBack()
        }
    }

    private fun defaultBack() {
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        web.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    private fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun hasLocation() = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun launch(intent: Intent): Boolean = try {
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQ_FILE)
        true
    } catch (e: Exception) {
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        false
    }

    private fun pickIntent(type: String): Intent =
        Intent(Intent.ACTION_GET_CONTENT).apply {
            this.type = type
            addCategory(Intent.CATEGORY_OPENABLE)
        }

    /** Scelta tra scattare una foto e prenderla dalla galleria. */
    private fun photoChooser(withCamera: Boolean): Intent {
        val chooser = Intent.createChooser(pickIntent("image/*"), "Foto della carta")
        if (withCamera) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf<android.os.Parcelable>(cameraIntent()))
        else cameraUri = null
        return chooser
    }

    private fun cameraIntent(): Intent {
        val dir = File(cacheDir, "foto").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val file = File(dir, "foto_${System.currentTimeMillis()}.jpg")
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        cameraUri = uri
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_SCAN) { fineScansione(resultCode, data); return }
        if (requestCode != REQ_FILE) {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val cb = fileCallback ?: return
        fileCallback = null
        val picked = data?.data
        val photo = cameraUri
        cameraUri = null
        val result: Array<Uri>? = when {
            resultCode != RESULT_OK -> null
            picked != null -> arrayOf(picked)
            photo != null && fileImages -> arrayOf(photo)
            else -> null
        }
        cb.onReceiveValue(result)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        val ok = grantResults.any { it == PackageManager.PERMISSION_GRANTED }
        when (requestCode) {
            PERM_CAMERA_WEB -> {
                val req = pendingWebCamera ?: return
                pendingWebCamera = null
                if (ok) req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else req.deny()
            }
            // Senza permesso della fotocamera si sceglie una foto dalla galleria
            PERM_CAMERA_PHOTO -> if (fileCallback != null) launch(photoChooser(ok))
            PERM_LOCATION -> {
                val (origin, cb) = pendingGeo ?: return
                pendingGeo = null
                cb.invoke(origin, ok, false)
            }
            PERM_AVVISI_POS -> if (!ok) fineAvvisi() else passoAvvisi()
            PERM_AVVISI_NOTIF, PERM_AVVISI_SEMPRE -> passoAvvisi()
        }
    }

    private fun passoAvvisi() {
        when {
            !Arrivo.posizione(this) -> requestPermissions(
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), PERM_AVVISI_POS)
            Build.VERSION.SDK_INT >= 33 && !chiestoNotifiche && !Notifiche.permesse(this) -> {
                chiestoNotifiche = true
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), PERM_AVVISI_NOTIF)
            }
            // Da Android 11 il telefono apre direttamente la pagina dove scegliere «Consenti sempre»
            Build.VERSION.SDK_INT >= 29 && !chiestoSempre && !Arrivo.sempre(this) -> {
                chiestoSempre = true
                requestPermissions(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION), PERM_AVVISI_SEMPRE)
            }
            else -> fineAvvisi()
        }
    }

    private fun fineAvvisi() {
        val id = avvisiId ?: return
        avvisiId = null
        done(id, null, when {
            !Arrivo.posizione(this) -> "no"
            !Arrivo.sempre(this) -> "parziale"
            else -> "ok"
        })
    }

    // ——— Scanner del telefono (ML Kit): trova i bordi della tessera, la raddrizza e la schiarisce ———
    private var scanId: String? = null

    private fun avviaScansione(id: String) {
        val opzioni = GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setPageLimit(1)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build()
        GmsDocumentScanning.getClient(opzioni).getStartScanIntent(this)
            .addOnSuccessListener { sender ->
                scanId = id
                try {
                    @Suppress("DEPRECATION")
                    startIntentSenderForResult(sender, REQ_SCAN, null, 0, 0, 0)
                } catch (e: Exception) {
                    scanId = null
                    done(id, "Scanner non disponibile", null)
                }
            }
            .addOnFailureListener { done(id, "Scanner non disponibile", null) }
    }

    private fun fineScansione(resultCode: Int, data: Intent?) {
        val id = scanId ?: return
        scanId = null
        if (resultCode != RESULT_OK) { done(id, null, ""); return }   // annullato
        val uri = GmsDocumentScanningResult.fromActivityResultIntent(data)?.pages?.firstOrNull()?.imageUri
        if (uri == null) { done(id, null, ""); return }
        Thread {
            try {
                val bmp = contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
                    ?: throw IllegalStateException("Foto non leggibile")
                val k = minOf(1f, 1600f / maxOf(bmp.width, bmp.height))
                val ridotta = if (k < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * k).toInt(), (bmp.height * k).toInt(), true) else bmp
                val out = java.io.ByteArrayOutputStream()
                ridotta.compress(Bitmap.CompressFormat.JPEG, 88, out)
                done(id, null, "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
            } catch (e: Exception) {
                done(id, "Scanner non disponibile", null)
            }
        }.start()
    }

    private fun done(id: String, err: String?, value: String?) {
        val js = "window.__androidDone && window.__androidDone(" +
            listOf(id, err, value).joinToString(",") { if (it == null) "null" else JSONObject.quote(it) } + ")"
        runOnUiThread { web.evaluateJavascript(js, null) }
    }

    private fun formatName(f: Int) = when (f) {
        Barcode.FORMAT_EAN_13 -> "ean_13"
        Barcode.FORMAT_EAN_8 -> "ean_8"
        Barcode.FORMAT_UPC_A -> "upc_a"
        Barcode.FORMAT_UPC_E -> "upc_e"
        Barcode.FORMAT_CODE_128 -> "code_128"
        Barcode.FORMAT_CODE_39 -> "code_39"
        Barcode.FORMAT_CODE_93 -> "code_93"
        Barcode.FORMAT_CODABAR -> "codabar"
        Barcode.FORMAT_ITF -> "itf"
        Barcode.FORMAT_QR_CODE -> "qr_code"
        Barcode.FORMAT_DATA_MATRIX -> "data_matrix"
        Barcode.FORMAT_PDF417 -> "pdf417"
        Barcode.FORMAT_AZTEC -> "aztec"
        else -> "unknown"
    }

    inner class Bridge {
        @JavascriptInterface
        fun leggiCodice(dataUrl: String, id: String) {
            val bmp = try {
                Base64.decode(dataUrl.substringAfter(","), Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            } catch (e: Exception) { null }
            if (bmp == null) { done(id, "Immagine non valida", null); return }
            scanner.process(InputImage.fromBitmap(bmp, 0))
                .addOnSuccessListener { list ->
                    val out = JSONArray()
                    for (b in list) {
                        val v = b.rawValue ?: continue
                        out.put(JSONObject().put("v", v).put("f", formatName(b.format)))
                    }
                    done(id, null, out.toString())
                }
                .addOnFailureListener { e -> done(id, e.message ?: "Errore di lettura", null) }
        }

        /** Carta sullo schermo: luminosità al massimo e schermo sempre acceso, poi tutto come prima. */
        @JavascriptInterface
        fun schermo(on: Boolean) {
            runOnUiThread {
                val lp = window.attributes
                lp.screenBrightness = if (on) 1f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                window.attributes = lp
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        @JavascriptInterface
        fun posizioneConcessa(): Boolean = hasLocation()

        /** Carte, negozi ricordati e buoni: servono ad avvisi, scorciatoie e promemoria ad app chiusa. */
        @JavascriptInterface
        fun salvaDati(json: String) {
            Dati.salva(this@MainActivity, json)
            Arrivo.aggiorna(this@MainActivity)
            Scorciatoie.aggiorna(this@MainActivity)
        }

        @JavascriptInterface
        fun statoAvvisi(): String = when {
            !Arrivo.posizione(this@MainActivity) -> "spenti"
            !Arrivo.sempre(this@MainActivity) -> "manca-sempre"
            else -> "ok"
        }

        @JavascriptInterface
        fun attivaAvvisi(id: String) {
            runOnUiThread {
                avvisiId?.let { done(it, null, "no") }
                avvisiId = id
                chiestoNotifiche = false
                chiestoSempre = false
                passoAvvisi()
            }
        }

        /** Foto della tessera o del logo con lo scanner del telefono: ritagliata, raddrizzata e schiarita. */
        @JavascriptInterface
        fun scansiona(id: String) { runOnUiThread { avviaScansione(id) } }

        /** Il testo stampato sulla tessera, per riconoscere il negozio dalla foto. */
        @JavascriptInterface
        fun leggiTesto(dataUrl: String, id: String) {
            val bmp = try {
                Base64.decode(dataUrl.substringAfter(","), Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            } catch (e: Exception) { null }
            if (bmp == null) { done(id, "Immagine non valida", null); return }
            lettoreTesto.process(InputImage.fromBitmap(bmp, 0))
                .addOnSuccessListener { t -> done(id, null, t.text) }
                .addOnFailureListener { e -> done(id, e.message ?: "Errore di lettura", null) }
        }

        @JavascriptInterface
        fun scadenzeInstallata(): Boolean = packageManager.getLaunchIntentForPackage(SCADENZE) != null

        /** Apre «Scadenze alimenti» direttamente sulla lista della spesa. */
        @JavascriptInterface
        fun apriSpesa() {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("scadenze://lista")).setPackage(SCADENZE))
                } catch (e: ActivityNotFoundException) {
                    packageManager.getLaunchIntentForPackage(SCADENZE)?.let { startActivity(it) }
                }
            }
        }

        @JavascriptInterface
        fun condividiTesto(text: String, title: String) {
            runOnUiThread {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TEXT, text)
                }
                startActivity(Intent.createChooser(send, title.ifBlank { "Condividi" }))
            }
        }

        /** La copia delle carte: si salva su Drive, in File o si manda a sé stessi. */
        @JavascriptInterface
        fun condividiFile(name: String, mime: String, base64: String, title: String) {
            val dir = File(cacheDir, "copie").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, name.replace(Regex("[^A-Za-z0-9._-]"), "_"))
            file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
            val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", file)
            runOnUiThread {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = mime
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startActivity(Intent.createChooser(send, title.ifBlank { "Salva la copia" }))
            }
        }
    }

    companion object {
        private const val HOST = "appassets.androidplatform.net"
        private const val HOME = "https://$HOST/assets/index.html"
        private const val SITE = "sermar73-ux.github.io"
        private const val REQ_FILE = 42
        private const val REQ_SCAN = 43
        private const val PERM_CAMERA_WEB = 1
        private const val PERM_CAMERA_PHOTO = 2
        private const val PERM_LOCATION = 3
        private const val PERM_AVVISI_POS = 4
        private const val PERM_AVVISI_NOTIF = 5
        private const val PERM_AVVISI_SEMPRE = 6
        private const val SCADENZE = "it.sergio.scadenze"
    }
}
