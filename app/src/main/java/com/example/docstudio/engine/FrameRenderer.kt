package com.example.docstudio.engine

import android.graphics.*
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import com.example.docstudio.model.*
import kotlin.math.*

object FrameRenderer {

    private fun parseColorSafe(hex: String, fallback: Int): Int = try {
        Color.parseColor(hex)
    } catch (_: Throwable) {
        fallback
    }

    fun buildPresetKeyframes(motion: String, clipIndex: Int): List<CameraKeyframe> {
        val m = if (motion == "alt") if (clipIndex % 2 == 0) "in" else "out" else motion
        return when (m) {
            "in" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.0f, 0.5f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.10f, 0.5f, 0.5f)
            )
            "out" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.10f, 0.5f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.0f, 0.5f, 0.5f)
            )
            "panLeft" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.12f, 0.64f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.12f, 0.36f, 0.5f)
            )
            "panRight" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.12f, 0.36f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.12f, 0.64f, 0.5f)
            )
            "panUp" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.12f, 0.5f, 0.64f),
                CameraKeyframe("kf_1", 1f, 1.12f, 0.5f, 0.36f)
            )
            "panDown" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.12f, 0.5f, 0.36f),
                CameraKeyframe("kf_1", 1f, 1.12f, 0.5f, 0.64f)
            )
            "kenBurns" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.04f, 0.42f, 0.44f),
                CameraKeyframe("kf_1", 1f, 1.18f, 0.58f, 0.56f)
            )
            "pushIn" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.0f, 0.5f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.24f, 0.5f, 0.46f)
            )
            "pullBack" -> listOf(
                CameraKeyframe("kf_0", 0f, 1.24f, 0.5f, 0.46f),
                CameraKeyframe("kf_1", 1f, 1.0f, 0.5f, 0.5f)
            )
            else -> listOf(
                CameraKeyframe("kf_0", 0f, 1.0f, 0.5f, 0.5f),
                CameraKeyframe("kf_1", 1f, 1.0f, 0.5f, 0.5f)
            )
        }
    }

    private fun evalCameraAt(clip: VideoClip, clipIndex: Int, defaultMotion: String, t: Float, timeMs: Long): Triple<Float, Float, Float> {
        val kfs = if (!clip.cameraKeyframes.isNullOrEmpty() && clip.cameraKeyframes.size >= 2) {
            clip.cameraKeyframes.sortedBy { it.t }
        } else {
            val mode = clip.cameraMode?.takeIf { it != "custom" } ?: defaultMotion
            buildPresetKeyframes(mode, clipIndex)
        }
        val u = t.coerceIn(0f, 1f)
        var zoom = 1f
        var fx = 0.5f
        var fy = 0.5f
        when {
            u <= kfs.first().t -> {
                zoom = kfs.first().zoom; fx = kfs.first().x; fy = kfs.first().y
            }
            u >= kfs.last().t -> {
                zoom = kfs.last().zoom; fx = kfs.last().x; fy = kfs.last().y
            }
            else -> {
                for (i in 0 until kfs.lastIndex) {
                    val a = kfs[i]; val b = kfs[i + 1]
                    if (u in a.t..b.t) {
                        val s = (u - a.t) / max(1e-4f, b.t - a.t)
                        val e = s * s * (3f - 2f * s)
                        zoom = a.zoom + (b.zoom - a.zoom) * e
                        fx = a.x + (b.x - a.x) * e
                        fy = a.y + (b.y - a.y) * e
                        break
                    }
                }
            }
        }
        val shakeAmt = when {
            clip.cameraShake > 0f -> clip.cameraShake
            (clip.cameraMode ?: defaultMotion) == "shake" -> 0.4f
            else -> 0f
        }
        if (shakeAmt > 0f) {
            val sec = timeMs / 1000f
            fx += sin(sec * 7.3f) * 0.008f * shakeAmt
            fy += cos(sec * 5.9f) * 0.008f * shakeAmt
            zoom += 0.02f * shakeAmt
        }
        return Triple(zoom, fx, fy)
    }

    fun drawCanvasFrame(
        canvas: Canvas,
        width: Float,
        height: Float,
        timeMs: Long,
        clips: List<VideoClip>,
        imagesById: Map<String, ImageAsset>,
        bitmapProvider: (ImageAsset) -> Bitmap?,
        motionClips: List<MotionGraphicClip>,
        cues: List<Cue>,
        defaultMotion: String,
        fillFrame: Boolean,
        showSubs: Boolean,
        subtitleStyle: SubtitleStyle
    ) {
        val bgPaint = Paint().apply { color = Color.parseColor("#080A0E") }
        canvas.drawRect(0f, 0f, width, height, bgPaint)

        val activeIdx = clips.indexOfFirst { timeMs >= it.startMs && timeMs < it.endMs }
        if (activeIdx >= 0) {
            val clip = clips[activeIdx]
            val prevClip = if (activeIdx > 0) clips[activeIdx - 1] else null
            val transMs = min(500L, max(120L, (clip.endMs - clip.startMs) / 3L))
            val intoMs = timeMs - clip.startMs
            val inProgress = if (intoMs < transMs && clip.`in` != "none") {
                (intoMs.toFloat() / transMs.toFloat()).coerceIn(0f, 1f)
            } else 1f

            if (inProgress < 1f && prevClip != null) {
                val prevT = ((prevClip.endMs - prevClip.startMs).coerceAtLeast(1L) - 1L).toFloat() / max(1L, prevClip.endMs - prevClip.startMs)
                drawSingleClip(
                    canvas, width, height, prevClip, activeIdx - 1, prevT, timeMs,
                    imagesById[prevClip.imgId], bitmapProvider, defaultMotion, fillFrame,
                    alpha = 1f, extraTx = 0f, extraTy = 0f, extraScale = 1f
                )
            }

            val clipSpan = max(1L, clip.endMs - clip.startMs)
            val clipT = (timeMs - clip.startMs).toFloat() / clipSpan.toFloat()
            drawClipWithTransition(
                canvas, width, height, clip, activeIdx, clipT, timeMs, inProgress,
                imagesById[clip.imgId], bitmapProvider, defaultMotion, fillFrame
            )
        }

        // Track 6: Motion graphics
        if (motionClips.isNotEmpty()) {
            MotionGraphicsRenderer.drawMotionGraphicsFrame(canvas, width, height, timeMs, motionClips)
        }

        // Track 2: Subtitles
        if (showSubs && cues.isNotEmpty()) {
            val activeCue = cues.find { timeMs >= it.startMs && timeMs < it.endMs }
            if (activeCue != null) {
                drawSubtitleOverlay(canvas, width, height, activeCue, timeMs, subtitleStyle)
            }
        }
    }

    private fun drawClipWithTransition(
        canvas: Canvas,
        w: Float,
        h: Float,
        clip: VideoClip,
        idx: Int,
        clipT: Float,
        timeMs: Long,
        progress: Float,
        img: ImageAsset?,
        bitmapProvider: (ImageAsset) -> Bitmap?,
        defaultMotion: String,
        fillFrame: Boolean
    ) {
        if (progress >= 1f || clip.`in` == "none") {
            drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, 0f, 1f)
            return
        }
        val ease = 1f - (1f - progress).pow(3f)
        when (clip.`in`) {
            "fade" -> {
                val blackP = Paint().apply { color = Color.argb((255 * (1f - ease)).toInt(), 0, 0, 0) }
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, ease, 0f, 0f, 1f)
                canvas.drawRect(0f, 0f, w, h, blackP)
            }
            "dissolveWarm" -> {
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, ease, 0f, 0f, 1f)
                val warmP = Paint().apply { color = Color.argb((85 * sin(PI * ease)).toInt(), 255, 178, 36) }
                canvas.drawRect(0f, 0f, w, h, warmP)
            }
            "wipeLeft" -> {
                canvas.save()
                canvas.clipRect(w * (1f - ease), 0f, w, h)
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, 0f, 1f)
                canvas.restore()
            }
            "wipeRight" -> {
                canvas.save()
                canvas.clipRect(0f, 0f, w * ease, h)
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, 0f, 1f)
                canvas.restore()
            }
            "wipeUp" -> {
                canvas.save()
                canvas.clipRect(0f, h * (1f - ease), w, h)
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, 0f, 1f)
                canvas.restore()
            }
            "iris" -> {
                canvas.save()
                val r = hypot(w, h) * 0.6f * ease
                val path = Path().apply { addCircle(w / 2f, h / 2f, r, Path.Direction.CW) }
                canvas.clipPath(path)
                drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, 0f, 1f)
                canvas.restore()
            }
            "zoomIn" -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, ease, 0f, 0f, 0.85f + 0.15f * ease)
            "zoomOut" -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, ease, 0f, 0f, 1.25f - 0.25f * ease)
            "left" -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, w * (1f - ease), 0f, 1f)
            "right" -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, -w * (1f - ease), 0f, 1f)
            "up" -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, 1f, 0f, h * (1f - ease), 1f)
            else -> drawSingleClip(canvas, w, h, clip, idx, clipT, timeMs, img, bitmapProvider, defaultMotion, fillFrame, ease, 0f, 0f, 1f)
        }
    }

    private fun drawSingleClip(
        canvas: Canvas,
        w: Float,
        h: Float,
        clip: VideoClip,
        idx: Int,
        clipT: Float,
        timeMs: Long,
        img: ImageAsset?,
        bitmapProvider: (ImageAsset) -> Bitmap?,
        defaultMotion: String,
        fillFrame: Boolean,
        alpha: Float,
        extraTx: Float,
        extraTy: Float,
        extraScale: Float
    ) {
        val adj = clip.adjustments
        val finalAlpha = (alpha * (adj?.opacity ?: 1f)).coerceIn(0f, 1f)
        if (finalAlpha <= 0.01f) return

        val (camZoom, focusX, focusY) = evalCameraAt(clip, idx, defaultMotion, clipT, timeMs)
        val totalScale = camZoom * (adj?.scale ?: 1f) * extraScale

        canvas.save()
        canvas.translate(extraTx, extraTy)

        val bmp = if (img != null && img.sampleIndex == null) bitmapProvider(img) else null
        if (bmp != null && !bmp.isRecycled) {
            val bw = bmp.width.toFloat()
            val bh = bmp.height.toFloat()
            val baseScale = if (fillFrame) max(w / bw, h / bh) else min(w / bw, h / bh)
            val drawW = bw * baseScale
            val drawH = bh * baseScale

            val pivotX = w * 0.5f + (focusX - 0.5f) * w * 0.45f
            val pivotY = h * 0.5f + (focusY - 0.5f) * h * 0.45f
            canvas.translate(w / 2f + (adj?.cropX ?: 0f) * w, h / 2f + (adj?.cropY ?: 0f) * h)
            if (adj != null && adj.rotationDeg != 0f) canvas.rotate(adj.rotationDeg)
            canvas.scale(totalScale, totalScale)
            canvas.translate(-pivotX, -pivotY)

            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
            paint.alpha = (finalAlpha * 255).toInt()
            if (adj != null && (adj.brightness != 100f || adj.contrast != 100f || adj.saturation != 100f || adj.temperature != 0f)) {
                val cm = ColorMatrix()
                cm.setSaturation((adj.saturation / 100f).coerceIn(0f, 2f))
                val c = (adj.contrast / 100f).coerceIn(0.4f, 2f)
                val b = ((adj.brightness - 100f) / 100f) * 255f
                val tOff = (1f - c) * 128f + b
                val tempR = (adj.temperature * 0.6f)
                val tempB = (-adj.temperature * 0.6f)
                val bcMat = ColorMatrix(
                    floatArrayOf(
                        c, 0f, 0f, 0f, tOff + tempR,
                        0f, c, 0f, 0f, tOff,
                        0f, 0f, c, 0f, tOff + tempB,
                        0f, 0f, 0f, 1f, 0f
                    )
                )
                cm.postConcat(bcMat)
                paint.colorFilter = ColorMatrixColorFilter(cm)
            }
            val dst = RectF((w - drawW) / 2f, (h - drawH) / 2f, (w + drawW) / 2f, (h + drawH) / 2f)
            canvas.drawBitmap(bmp, null, dst, paint)
        } else {
            // Sample slide card
            drawSampleSlideCard(canvas, w, h, img?.sampleIndex ?: (idx % 3), img?.name ?: "Sample", totalScale, finalAlpha)
        }

        canvas.restore()

        // Optional vignette
        if (adj != null && adj.vignette > 0f) {
            val vAlpha = ((adj.vignette / 100f) * 200).toInt().coerceIn(0, 220)
            val vig = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = RadialGradient(
                    w / 2f, h / 2f, max(w, h) * 0.72f,
                    intArrayOf(Color.TRANSPARENT, Color.argb(vAlpha, 0, 0, 0)),
                    floatArrayOf(0.45f, 1f),
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawRect(0f, 0f, w, h, vig)
        }
    }

    private fun drawSampleSlideCard(
        canvas: Canvas,
        w: Float,
        h: Float,
        sampleIdx: Int,
        title: String,
        scale: Float,
        alpha: Float
    ) {
        val palettes = listOf(
            Color.parseColor("#131C2E") to Color.parseColor("#FFB224"),
            Color.parseColor("#1B241E") to Color.parseColor("#58D6A0"),
            Color.parseColor("#251A2E") to Color.parseColor("#B794F6")
        )
        val (bgCol, accentCol) = palettes[sampleIdx % palettes.size]
        canvas.save()
        canvas.scale(scale, scale, w / 2f, h / 2f)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = LinearGradient(0f, 0f, w, h, bgCol, Color.parseColor("#0A0D14"), Shader.TileMode.CLAMP)
            this.alpha = (alpha * 255).toInt()
        }
        canvas.drawRect(0f, 0f, w, h, p)

        val ringP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accentCol
            style = Paint.Style.STROKE
            strokeWidth = max(3f, min(w, h) * 0.006f)
            this.alpha = (alpha * 110).toInt()
        }
        canvas.drawCircle(w * 0.5f, h * 0.44f, min(w, h) * 0.22f, ringP)

        val lblP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(24f, h * 0.06f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            this.alpha = (alpha * 240).toInt()
        }
        canvas.drawText(title.substringBeforeLast('.'), w / 2f, h * 0.46f, lblP)

        val subP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accentCol
            textSize = max(14f, h * 0.028f)
            textAlign = Paint.Align.CENTER
            this.alpha = (alpha * 220).toInt()
        }
        canvas.drawText("DOCUMENTARY STUDIO SAMPLE", w / 2f, h * 0.53f, subP)
        canvas.restore()
    }

    fun renderSampleSlideBitmap(sampleIdx: Int, title: String, width: Int, height: Int): Bitmap {
        val w = width.coerceIn(320, 1920)
        val h = height.coerceIn(240, 1920)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawSampleSlideCard(canvas, w.toFloat(), h.toFloat(), sampleIdx, title, scale = 1f, alpha = 1f)
        return bmp
    }

    fun renderSampleSlideBitmap(sampleIdx: Int, title: String, width: Int, height: Int): Bitmap {
        val w = width.coerceIn(320, 1920)
        val h = height.coerceIn(240, 1920)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawSampleSlideCard(canvas, w.toFloat(), h.toFloat(), sampleIdx, title, scale = 1f, alpha = 1f)
        return bmp
    }

    private fun drawSubtitleOverlay(
        canvas: Canvas,
        w: Float,
        h: Float,
        cue: Cue,
        timeMs: Long,
        style: SubtitleStyle
    ) {
        val text = cue.text.trim()
        if (text.isEmpty()) return

        val dur = max(1L, cue.endMs - cue.startMs)
        val local = max(0L, timeMs - cue.startMs)
        val fadeWindow = min(180f, dur * 0.25f)
        val enterU = if (fadeWindow > 0f) (local / fadeWindow).coerceIn(0f, 1f) else 1f
        val animAlpha = if (style.animation == "none") 1f else enterU
        val animScale = if (style.animation == "pop" && enterU < 1f) 0.9f + 0.1f * enterU else 1f
        val animDy = if (style.animation == "slideUp" && enterU < 1f) (1f - enterU) * h * 0.03f else 0f

        val fontPx = (h * (style.fontSizePct / 100f)).coerceIn(14f, h * 0.14f)
        val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = parseColorSafe(style.textColor, Color.WHITE)
            textSize = fontPx
            typeface = Typeface.create(Typeface.DEFAULT, if (style.fontWeight >= 600) Typeface.BOLD else Typeface.NORMAL)
            alpha = (animAlpha * 255).toInt()
        }
        val maxTextW = (w * 0.86f).toInt().coerceAtLeast(100)
        val layout = StaticLayout.Builder.obtain(text, 0, text.length, textPaint, maxTextW)
            .setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setLineSpacing(fontPx * 0.15f, 1f)
            .build()

        var maxLineW = 0f
        for (i in 0 until layout.lineCount) {
            maxLineW = max(maxLineW, layout.getLineWidth(i))
        }
        val boxW = maxLineW + fontPx * 0.9f
        val boxH = layout.height + fontPx * 0.45f
        val boxX = (w - boxW) / 2f
        val boxY = when (style.position) {
            "top" -> h * 0.07f
            "middle" -> (h - boxH) / 2f
            else -> h * 0.91f - boxH
        }

        canvas.save()
        canvas.translate(0f, animDy)
        if (animScale != 1f) {
            canvas.scale(animScale, animScale, w / 2f, boxY + boxH / 2f)
        }

        if (style.boxEnabled && style.boxOpacity > 0.01f) {
            val baseCol = parseColorSafe(style.boxColor, Color.BLACK)
            val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(
                    (style.boxOpacity * animAlpha * 255).toInt().coerceIn(0, 255),
                    Color.red(baseCol), Color.green(baseCol), Color.blue(baseCol)
                )
            }
            val r = style.boxRadius * (h / 720f)
            canvas.drawRoundRect(RectF(boxX, boxY, boxX + boxW, boxY + boxH), r, r, boxPaint)
        }

        canvas.save()
        canvas.translate((w - maxTextW) / 2f, boxY + fontPx * 0.22f)
        if (style.outlineWidth > 0f) {
            val strokePaint = TextPaint(textPaint).apply {
                this.style = Paint.Style.STROKE
                strokeWidth = style.outlineWidth * (h / 720f)
                strokeJoin = Paint.Join.ROUND
                color = parseColorSafe(style.outlineColor, Color.BLACK)
                alpha = (animAlpha * 255).toInt()
            }
            val strokeLayout = StaticLayout.Builder.obtain(text, 0, text.length, strokePaint, maxTextW)
                .setAlignment(Layout.Alignment.ALIGN_CENTER)
                .setLineSpacing(fontPx * 0.15f, 1f)
                .build()
            strokeLayout.draw(canvas)
        }
        layout.draw(canvas)
        canvas.restore()

        // Word-level highlight / karaoke pill indicator under active word
        if (style.wordHighlightMode != "none") {
            val words = text.split(Regex("""\s+""")).filter { it.isNotEmpty() }
            if (words.isNotEmpty()) {
                val u = (local.toFloat() / dur.toFloat()).coerceIn(0f, 0.999f)
                val activeWordIdx = (u * words.size).toInt().coerceIn(0, words.lastIndex)
                val pillColor = parseColorSafe(style.highlightColor, Color.parseColor("#FFB224"))
                val pillP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = pillColor
                    alpha = (animAlpha * 230).toInt()
                }
                val barW = boxW * (words.size.let { (activeWordIdx + 1).toFloat() / it.toFloat() })
                canvas.drawRoundRect(
                    RectF(boxX + 6f, boxY + boxH - 5f, boxX + max(16f, barW - 6f), boxY + boxH - 1f),
                    3f, 3f, pillP
                )
            }
        }
        canvas.restore()
    }
}
