package com.example.docstudio.data

import android.content.Context
import android.graphics.Bitmap
import com.example.docstudio.engine.FrameRenderer
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

@Serializable
data class CloudHealthResponse(
    val ok: Boolean = false,
    val render: Boolean = false,
    val workers: Int? = null,
    val authMode: String? = null,
    val freesoundConfigured: Boolean = false
)

class CloudRenderClient(private val context: Context) {
    private val prefs = context.getSharedPreferences("docstudio_cloud_prefs", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private val cookieStore = ConcurrentHashMap<String, MutableList<Cookie>>()

    init {
        val savedCookie = prefs.getString("session_cookie_raw", null)
        val savedHost = prefs.getString("session_cookie_host", null)
        if (!savedCookie.isNullOrBlank() && !savedHost.isNullOrBlank()) {
            try {
                val url = HttpUrl.Builder().scheme("https").host(savedHost).build()
                Cookie.parse(url, savedCookie)?.let {
                    cookieStore[savedHost] = mutableListOf(it)
                }
            } catch (_: Throwable) {
            }
        }
    }

    private val cookieJar = object : CookieJar {
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val list = cookieStore.getOrPut(url.host) { mutableListOf() }
            for (c in cookies) {
                list.removeAll { it.name == c.name }
                if (c.expiresAt > System.currentTimeMillis()) {
                    list.add(c)
                    if (c.name.contains("session", ignoreCase = true) || c.name.contains("docstudio", ignoreCase = true)) {
                        prefs.edit()
                            .putString("session_cookie_raw", c.toString())
                            .putString("session_cookie_host", url.host)
                            .apply()
                    }
                }
            }
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val now = System.currentTimeMillis()
            val list = cookieStore[url.host] ?: return emptyList()
            return list.filter { it.expiresAt > now }
        }
    }

    private val client = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(180, TimeUnit.SECONDS)
        .build()

    fun getSavedServerUrl(): String =
        prefs.getString("server_url", null)?.takeIf { it.isNotBlank() }
            ?: "https://documentary-studio-render-server-production.up.railway.app"

    fun saveServerUrl(url: String) {
        prefs.edit().putString("server_url", url.trim().trimEnd('/')).apply()
    }

    fun getSavedToken(): String = prefs.getString("auth_token", "") ?: ""

    fun saveToken(token: String) {
        prefs.edit().putString("auth_token", token.trim()).apply()
    }

    private fun cleanUrl(baseUrl: String): String =
        baseUrl.trim().trimEnd('/').ifBlank { "https://documentary-studio-render-server-production.up.railway.app" }

    private fun buildReq(cleanBase: String, path: String, token: String): Request.Builder {
        val b = Request.Builder()
            .url("$cleanBase$path")
            .header("Origin", cleanBase)
            .header("Referer", "$cleanBase/")
        val trimmedToken = token.trim()
        if (trimmedToken.isNotBlank()) {
            b.header("X-Token", trimmedToken)
            b.header("Authorization", "Bearer $trimmedToken")
        }
        return b
    }

    private fun extractErrorMessage(body: String, fallback: String): String {
        val trimmed = body.trim()
        if (trimmed.isEmpty()) return fallback
        return runCatching {
            val obj = json.parseToJsonElement(trimmed).jsonObject
            obj["error"]?.jsonPrimitive?.contentOrNull
                ?: obj["message"]?.jsonPrimitive?.contentOrNull
                ?: fallback
        }.getOrElse { trimmed.take(200) }
    }

    suspend fun ensureSession(baseUrl: String, token: String, forceRefresh: Boolean = false): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val clean = cleanUrl(baseUrl)
                if (forceRefresh) {
                    val host = runCatching { HttpUrl.Builder().scheme("https").host(clean.substringAfter("://").substringBefore("/").substringBefore(":")).build().host }.getOrNull()
                    if (host != null) cookieStore.remove(host)
                    prefs.edit().remove("session_cookie_raw").remove("session_cookie_host").apply()
                }
                val req = buildReq(clean, "/api/session", token).get().build()
                var status = 0
                var errMsg = ""
                client.newCall(req).execute().use { resp ->
                    status = resp.code
                    if (!resp.isSuccessful) {
                        errMsg = extractErrorMessage(resp.body?.string().orEmpty(), "Session HTTP ${resp.code}")
                    }
                }
                if (status == 404) {
                    val postReq = buildReq(clean, "/api/session", token)
                        .post("{}".toRequestBody("application/json".toMediaType()))
                        .build()
                    client.newCall(postReq).execute().use { postResp ->
                        if (!postResp.isSuccessful && postResp.code != 404) {
                            throw IllegalStateException(
                                extractErrorMessage(postResp.body?.string().orEmpty(), "Session HTTP ${postResp.code}")
                            )
                        }
                    }
                } else if (status !in 200..299) {
                    throw IllegalStateException(errMsg.ifBlank { "Session HTTP $status" })
                }
            }
        }

    private suspend fun <T> executeWithSessionRetry(
        cleanBase: String,
        token: String,
        buildRequest: () -> Request,
        handleResponse: (Response) -> T
    ): T {
        val firstReq = buildRequest()
        client.newCall(firstReq).execute().use { resp ->
            if (resp.code != 401) {
                return handleResponse(resp)
            }
        }
        ensureSession(cleanBase, token, forceRefresh = true).getOrThrow()
        val retryReq = buildRequest()
        client.newCall(retryReq).execute().use { retryResp ->
            return handleResponse(retryResp)
        }
    }

    suspend fun checkHealth(baseUrl: String, token: String): Result<CloudHealthResponse> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = { buildReq(clean, "/api/health", token).get().build() }
            ) { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException(extractErrorMessage(body, "Health check HTTP ${resp.code}"))
                }
                val health = json.decodeFromString<CloudHealthResponse>(body)
                if (!health.render) {
                    throw IllegalStateException("Server is online but render workers are disabled.")
                }
                health
            }
        }
    }

    suspend fun listJobs(baseUrl: String, token: String): Result<List<CloudJobSummary>> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = { buildReq(clean, "/api/render/jobs", token).get().build() }
            ) { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException(extractErrorMessage(body, "List jobs HTTP ${resp.code}"))
                }
                val el = json.parseToJsonElement(body)
                val arr = when {
                    el is JsonArray -> el
                    el is JsonObject && el["jobs"] is JsonArray -> el["jobs"]!!.jsonArray
                    else -> JsonArray(emptyList())
                }
                arr.map { item -> parseJobSummary(item.jsonObject, "") }
            }
        }
    }

    suspend fun pollJob(baseUrl: String, token: String, jobId: String): Result<CloudJobSummary> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = { buildReq(clean, "/api/render/jobs/$jobId", token).get().build() }
            ) { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException(extractErrorMessage(body, "Poll HTTP ${resp.code}"))
                }
                parseJobSummary(json.parseToJsonElement(body).jsonObject, jobId)
            }
        }
    }

    private fun parseJobSummary(obj: JsonObject, fallbackId: String): CloudJobSummary {
        val rawState = obj["state"]?.jsonPrimitive?.contentOrNull
            ?: obj["status"]?.jsonPrimitive?.contentOrNull
            ?: "queued"
        val status = normalizeStatus(rawState)
        val rawProgress = obj["progress"]?.jsonPrimitive?.doubleOrNull ?: 0.0
        val progressPct = if (rawProgress <= 1.0) {
            (rawProgress * 100.0).roundToInt()
        } else {
            rawProgress.roundToInt()
        }
        return CloudJobSummary(
            id = obj["id"]?.jsonPrimitive?.contentOrNull ?: fallbackId,
            status = status,
            progress = clampProgress(status, progressPct),
            message = obj["message"]?.jsonPrimitive?.contentOrNull
                ?: obj["error"]?.jsonPrimitive?.contentOrNull ?: "",
            projectTitle = obj["title"]?.jsonPrimitive?.contentOrNull
                ?: obj["projectTitle"]?.jsonPrimitive?.contentOrNull ?: "Documentary",
            width = obj["width"]?.jsonPrimitive?.intOrNull ?: 1280,
            height = obj["height"]?.jsonPrimitive?.intOrNull ?: 720,
            fps = obj["fps"]?.jsonPrimitive?.intOrNull ?: 30,
            durationMs = obj["durationMs"]?.jsonPrimitive?.longOrNull ?: 0L,
            size = obj["size"]?.jsonPrimitive?.longOrNull ?: 0L,
            createdAt = obj["createdAt"]?.jsonPrimitive?.longOrNull ?: 0L,
            completedAt = obj["completedAt"]?.jsonPrimitive?.longOrNull ?: 0L,
            etaSeconds = obj["etaSeconds"]?.jsonPrimitive?.doubleOrNull?.roundToInt()
        )
    }

    suspend fun retryJob(baseUrl: String, token: String, jobId: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = {
                    buildReq(clean, "/api/render/jobs/$jobId/retry", token)
                        .post("{}".toRequestBody("application/json".toMediaType()))
                        .build()
                }
            ) { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException(extractErrorMessage(body, "Retry HTTP ${resp.code}"))
                }
            }
        }
    }

    suspend fun deleteJob(baseUrl: String, token: String, jobId: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = { buildReq(clean, "/api/render/jobs/$jobId", token).delete().build() }
            ) { resp ->
                if (!resp.isSuccessful && resp.code != 404) {
                    val body = resp.body?.string().orEmpty()
                    throw IllegalStateException(extractErrorMessage(body, "Delete HTTP ${resp.code}"))
                }
            }
        }
    }

    suspend fun downloadResultMp4(
        baseUrl: String,
        token: String,
        jobId: String,
        destFile: File,
        onProgress: (Int) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            ensureSession(clean, token).getOrThrow()
            executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = { buildReq(clean, "/api/render/jobs/$jobId/result", token).get().build() }
            ) { resp ->
                if (!resp.isSuccessful) {
                    val err = resp.body?.string().orEmpty()
                    throw IllegalStateException(extractErrorMessage(err, "Download HTTP ${resp.code}"))
                }
                val body = resp.body ?: throw IllegalStateException("Empty video stream")
                val total = body.contentLength()
                var readTotal = 0L
                body.byteStream().use { input ->
                    FileOutputStream(destFile).use { out ->
                        val buf = ByteArray(16384)
                        while (true) {
                            val r = input.read(buf)
                            if (r <= 0) break
                            out.write(buf, 0, r)
                            readTotal += r
                            if (total > 0L) {
                                onProgress(((readTotal * 100L) / total).toInt().coerceIn(0, 100))
                            }
                        }
                    }
                }
            }
            destFile
        }
    }

    suspend fun submitCloudRenderJob(
        baseUrl: String,
        token: String,
        projectTitle: String,
        width: Int,
        height: Int,
        fps: Int,
        masterClockMs: Long,
        style: ProjectStyle,
        snapshot: TimelineSnapshot,
        images: List<ImageAsset>,
        voiceAsset: AudioAsset?,
        musicAsset: AudioAsset?,
        sfxFiles: Map<String, File>,
        bitmapProvider: (ImageAsset) -> Bitmap? = { null },
        onUploadProgress: (Int, String) -> Unit
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val clean = cleanUrl(baseUrl)
            onUploadProgress(2, "Establishing server session...")
            ensureSession(clean, token).getOrThrow()

            val imagesById = images.associateBy { it.id }
            val assetRefs = linkedMapOf<String, String>() // server asset name -> sha256
            val filesToUpload = linkedMapOf<String, File>() // sha256 -> File
            val sampleCacheDir = File(context.cacheDir, "cloud_sample_slides").apply { mkdirs() }

            // Collect and rasterize (if sample/missing) all image assets used on video timeline
            val distinctClipImages = snapshot.videoClips.map { it.imgId }.distinct()
            distinctClipImages.forEachIndexed { idx, imgId ->
                val img = imagesById[imgId]
                    ?: throw IllegalStateException("Timeline references missing image ($imgId).")
                val file = resolveImageFile(img, idx, width, height, sampleCacheDir, bitmapProvider)
                    ?: throw IllegalStateException("Image file unavailable for \"${img.name}\".")
                val hash = sha256(file)
                assetRefs["img_$imgId"] = hash
                filesToUpload[hash] = file
            }

            // Voice asset
            val validVoiceFile = voiceAsset?.filePath?.takeIf { it.isNotBlank() }?.let { File(it) }?.takeIf { it.exists() }
            if (validVoiceFile != null) {
                val h = sha256(validVoiceFile)
                assetRefs["voice"] = h
                filesToUpload[h] = validVoiceFile
            }

            // Music asset
            val validMusicFile = musicAsset?.filePath?.takeIf { it.isNotBlank() }?.let { File(it) }?.takeIf { it.exists() }
            if (validMusicFile != null) {
                val h = sha256(validMusicFile)
                assetRefs["music"] = h
                filesToUpload[h] = validMusicFile
            }

            // SFX assets
            val sfxFileKeys = linkedMapOf<String, String>() // sfxName -> "sfx_0"
            val usedSfxNames = snapshot.sfxClips.map { it.sfxName }.distinct()
            var sfxCounter = 0
            for (name in usedSfxNames) {
                val f = sfxFiles[name]
                if (f != null && f.exists()) {
                    val key = "sfx_${sfxCounter++}"
                    val h = sha256(f)
                    sfxFileKeys[name] = key
                    assetRefs[key] = h
                    filesToUpload[h] = f
                }
            }

            onUploadProgress(12, "Checking cached assets on server...")
            val existingHashes = lookupExistingAssets(clean, token, filesToUpload.keys.toList())
            val missing = filesToUpload.entries.filter { it.key !in existingHashes }

            missing.forEachIndexed { idx, (hash, file) ->
                val pct = 15 + ((idx * 65) / maxOf(1, missing.size))
                onUploadProgress(pct, "Uploading media ${idx + 1}/${missing.size} (${file.name})...")
                uploadAssetWithRetry(clean, token, hash, file)
            }

            onUploadProgress(84, "Creating server render job...")
            val jobId = executeWithSessionRetry(
                cleanBase = clean,
                token = token,
                buildRequest = {
                    buildReq(clean, "/api/render/jobs", token)
                        .post("{}".toRequestBody("application/json".toMediaType()))
                        .build()
                }
            ) { resp ->
                val body = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException(extractErrorMessage(body, "Create job HTTP ${resp.code}"))
                }
                json.parseToJsonElement(body).jsonObject["id"]?.jsonPrimitive?.contentOrNull
                    ?: throw IllegalStateException("Server did not return job id")
            }

            try {
                val frameCount = SrtParser.computeFrameCount(masterClockMs, fps)
                val subStyle = style.subtitleStyle
                val subFontPx = (height * (subStyle.fontSizePct / 100f)).roundToInt().coerceIn(14, (height * 0.14f).roundToInt())

                val specObj = buildJsonObject {
                    put("width", width)
                    put("height", height)
                    put("fps", fps)
                    put("masterClockMs", masterClockMs)
                    put("frameCount", frameCount)
                    put("projectTitle", projectTitle.ifBlank { "Untitled Documentary" })
                    put("motion", style.motion)
                    put("fill", style.fill)
                    put("showSubs", style.subs && !snapshot.mutes.subtitles)
                    putJsonObject("subtitleStyle") {
                        put("fontFamily", subStyle.fontFamily)
                        put("fontSize", subFontPx)
                        put("fontWeight", subStyle.fontWeight.toString())
                        put("color", subStyle.textColor)
                        put("highlightColor", subStyle.highlightColor)
                        put("outlineColor", subStyle.outlineColor)
                        put("outlineWidth", subStyle.outlineWidth)
                        put("shadowColor", "#000000")
                        put("shadowBlur", subStyle.shadowBlur)
                        put("shadowOffsetY", 2)
                        put("backgroundColor", subStyle.boxColor)
                        put("backgroundOpacity", if (subStyle.boxEnabled) subStyle.boxOpacity else 0f)
                        put("backgroundRadius", subStyle.boxRadius)
                        put("position", subStyle.position)
                        put("marginY", 10)
                        put("animation", subStyle.animation)
                        put("wordHighlight", subStyle.wordHighlightMode)
                    }
                    put("mutes", json.encodeToJsonElement(snapshot.mutes))
                    put("ducking", json.encodeToJsonElement(style.ducking))
                    put("cues", json.encodeToJsonElement(snapshot.cues))
                    if (validVoiceFile != null && voiceAsset != null) {
                        putJsonObject("voice") {
                            put("file", "voice")
                            put("name", voiceAsset.name)
                        }
                    } else {
                        put("voice", JsonNull)
                    }
                    if (validMusicFile != null && musicAsset != null) {
                        putJsonObject("music") {
                            put("file", "music")
                            put("name", musicAsset.name)
                        }
                    } else {
                        put("music", JsonNull)
                    }
                    putJsonObject("sfxFiles") {
                        for ((sfxName, key) in sfxFileKeys) put(sfxName, key)
                    }
                    put("voiceClips", json.encodeToJsonElement(snapshot.voiceClips))
                    put("musicClips", json.encodeToJsonElement(snapshot.musicClips))
                    put("sfxClips", json.encodeToJsonElement(snapshot.sfxClips))
                    put(
                        "motionClips",
                        json.encodeToJsonElement(
                            if (snapshot.mutes.graphics) emptyList<MotionGraphicClip>() else snapshot.motionClips
                        )
                    )
                    putJsonArray("clips") {
                        for (vc in snapshot.videoClips) {
                            addJsonObject {
                                put("id", vc.id)
                                put("tMs", vc.startMs)
                                put("endMs", vc.endMs)
                                put("imgFile", "img_${vc.imgId}")
                                put("in", vc.`in`)
                                put("out", vc.out)
                                vc.cameraMode?.let { put("cameraMode", it) }
                                vc.cameraKeyframes?.let { put("cameraKeyframes", json.encodeToJsonElement(it)) }
                                put("cameraShake", vc.cameraShake)
                                vc.adjustments?.let { put("adjustments", json.encodeToJsonElement(it)) }
                            }
                        }
                    }
                    putJsonObject("assetRefs") {
                        for ((name, hash) in assetRefs) put(name, hash)
                    }
                }

                onUploadProgress(92, "Uploading render specification...")
                val specJson = json.encodeToString(specObj)
                uploadSpecWithRetry(clean, token, jobId, specJson)

                onUploadProgress(98, "Starting cloud render worker...")
                executeWithSessionRetry(
                    cleanBase = clean,
                    token = token,
                    buildRequest = {
                        buildReq(clean, "/api/render/jobs/$jobId/start", token)
                            .post("{}".toRequestBody("application/json".toMediaType()))
                            .build()
                    }
                ) { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        throw IllegalStateException(extractErrorMessage(body, "Start render HTTP ${resp.code}"))
                    }
                }

                jobId
            } catch (err: Throwable) {
                runCatching {
                    val delReq = buildReq(clean, "/api/render/jobs/$jobId", token).delete().build()
                    client.newCall(delReq).execute().close()
                }
                throw err
            }
        }
    }

    private fun resolveImageFile(
        img: ImageAsset,
        idx: Int,
        width: Int,
        height: Int,
        cacheDir: File,
        bitmapProvider: (ImageAsset) -> Bitmap?
    ): File? {
        val existing = img.filePath.takeIf { it.isNotBlank() }?.let { File(it) }?.takeIf { it.exists() }
        if (existing != null) return existing

        val bmp = if (img.sampleIndex != null) {
            FrameRenderer.renderSampleSlideBitmap(img.sampleIndex, img.name, width, height)
        } else {
            bitmapProvider(img) ?: FrameRenderer.renderSampleSlideBitmap(idx, img.name, width, height)
        }
        val outFile = File(cacheDir, "${img.id.replace(Regex("[^\\w\\-]"), "_")}_${width}x${height}.png")
        FileOutputStream(outFile).use { fos ->
            bmp.compress(Bitmap.CompressFormat.PNG, 95, fos)
        }
        return outFile
    }

    private suspend fun lookupExistingAssets(cleanUrl: String, token: String, hashes: List<String>): Set<String> {
        if (hashes.isEmpty()) return emptySet()
        return try {
            val payload = buildJsonObject {
                putJsonArray("hashes") { hashes.forEach { add(it) } }
            }
            val payloadStr = json.encodeToString(payload)
            executeWithSessionRetry(
                cleanBase = cleanUrl,
                token = token,
                buildRequest = {
                    buildReq(cleanUrl, "/api/assets/lookup", token)
                        .post(payloadStr.toRequestBody("application/json".toMediaType()))
                        .build()
                }
            ) { resp ->
                if (!resp.isSuccessful) emptySet()
                else {
                    val obj = json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    obj["existing"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }?.toSet() ?: emptySet()
                }
            }
        } catch (_: Throwable) {
            emptySet()
        }
    }

    private suspend fun uploadAssetWithRetry(cleanUrl: String, token: String, hash: String, file: File) {
        var lastErr: Throwable? = null
        for (attempt in 0 until 3) {
            try {
                executeWithSessionRetry(
                    cleanBase = cleanUrl,
                    token = token,
                    buildRequest = {
                        buildReq(cleanUrl, "/api/assets/$hash", token)
                            .put(file.asRequestBody("application/octet-stream".toMediaType()))
                            .build()
                    }
                ) { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        throw IllegalStateException(
                            extractErrorMessage(body, "Upload ${file.name} HTTP ${resp.code}")
                        )
                    }
                }
                return
            } catch (t: Throwable) {
                lastErr = t
                if (attempt < 2) delay(700L * (attempt + 1))
            }
        }
        throw lastErr ?: IllegalStateException("Upload failed for ${file.name}")
    }

    private suspend fun uploadSpecWithRetry(cleanUrl: String, token: String, jobId: String, specJson: String) {
        var lastErr: Throwable? = null
        for (attempt in 0 until 3) {
            try {
                executeWithSessionRetry(
                    cleanBase = cleanUrl,
                    token = token,
                    buildRequest = {
                        buildReq(cleanUrl, "/api/render/jobs/$jobId/spec", token)
                            .put(specJson.toRequestBody("application/json".toMediaType()))
                            .build()
                    }
                ) { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        throw IllegalStateException(
                            extractErrorMessage(body, "Upload spec HTTP ${resp.code}")
                        )
                    }
                }
                return
            } catch (t: Throwable) {
                lastErr = t
                if (attempt < 2) delay(700L * (attempt + 1))
            }
        }
        throw lastErr ?: IllegalStateException("Failed to upload render specification.")
    }

    private fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(16384)
            while (true) {
                val r = input.read(buf)
                if (r <= 0) break
                md.update(buf, 0, r)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun normalizeStatus(raw: String): String = when (raw.lowercase()) {
        "uploading" -> "uploading"
        "processing", "rendering" -> "rendering"
        "completed", "done" -> "done"
        "failed", "error" -> "failed"
        "cancelled", "canceled" -> "cancelled"
        else -> "queued"
    }

    private fun clampProgress(status: String, raw: Int): Int = when (status) {
        "done" -> 100
        "rendering", "queued" -> raw.coerceIn(1, 99)
        else -> raw.coerceIn(0, 100)
    }
}
