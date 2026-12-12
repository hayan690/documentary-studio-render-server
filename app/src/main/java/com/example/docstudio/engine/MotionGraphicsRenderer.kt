package com.example.docstudio.engine

import android.graphics.*
import com.example.docstudio.model.*
import kotlin.math.*

object MotionGraphicsRenderer {

    private fun parseColorSafe(hex: String, fallback: Int = Color.WHITE): Int = try {
        Color.parseColor(hex)
    } catch (_: Throwable) {
        fallback
    }

    private fun easeOutCubic(x: Float): Float {
        val t = x.coerceIn(0f, 1f)
        return 1f - (1f - t).pow(3f)
    }

    fun drawMotionGraphicsFrame(
        canvas: Canvas,
        width: Float,
        height: Float,
        timeMs: Long,
        clips: List<MotionGraphicClip>
    ) {
        if (clips.isEmpty()) return
        val active = clips.filter { timeMs >= it.startMs && timeMs < it.endMs }
        for (clip in active) {
            val durMs = max(1L, clip.endMs - clip.startMs)
            val localMs = max(0L, timeMs - clip.startMs)
            val animDur = min(350f, durMs * 0.25f)
            val enterT = if (animDur > 0f) (localMs / animDur).coerceIn(0f, 1f) else 1f
            val exitT = if (animDur > 0f) ((clip.endMs - timeMs) / animDur).coerceIn(0f, 1f) else 1f

            val enterA = if (clip.enterAnim == "none") 1f else easeOutCubic(enterT)
            val exitA = if (clip.exitAnim == "none") 1f else easeOutCubic(exitT)
            val alpha = (clip.opacity.coerceIn(0f, 1f) * min(enterA, exitA))
            if (alpha <= 0.01f) continue

            var animScale = 1f
            var animDy = 0f
            if (clip.enterAnim == "pop" && enterT < 1f) {
                animScale = 0.85f + 0.15f * easeOutCubic(enterT)
            } else if (clip.enterAnim == "slideUp" && enterT < 1f) {
                animDy = (1f - easeOutCubic(enterT)) * height * 0.06f
            }

            val drawProgress = easeOutCubic((localMs / max(400f, durMs * 0.65f)).coerceIn(0f, 1f))

            canvas.save()
            val layerAlpha = (alpha * 255).toInt().coerceIn(0, 255)
            if (layerAlpha < 255) {
                canvas.saveLayerAlpha(0f, 0f, width, height, layerAlpha)
            }
            if (animScale != 1f || animDy != 0f) {
                canvas.translate(width / 2f, height / 2f + animDy)
                canvas.scale(animScale, animScale)
                canvas.translate(-width / 2f, -height / 2f)
            }

            when (clip.kind) {
                "stickman" -> clip.stickman?.let { sc ->
                    drawBackgroundLayer(canvas, width, height, sc.background)
                    val camProg = localMs.toFloat() / durMs.toFloat()
                    canvas.save()
                    when (sc.cameraMove) {
                        "zoomIn" -> {
                            val z = 1f + 0.12f * camProg
                            canvas.scale(z, z, width / 2f, height / 2f)
                        }
                        "zoomOut" -> {
                            val z = 1.12f - 0.12f * camProg
                            canvas.scale(z, z, width / 2f, height / 2f)
                        }
                        "panLeft" -> canvas.translate(width * (0.04f - 0.08f * camProg), 0f)
                        "panRight" -> canvas.translate(width * (-0.04f + 0.08f * camProg), 0f)
                    }
                    val tSec = localMs / 1000f
                    for (prop in sc.props) {
                        drawStickmanProp(canvas, width, height, prop, tSec, camProg, sc.background)
                    }
                    for (ch in sc.characters) {
                        drawStickmanCharacter(canvas, width, height, ch, tSec, sc.background)
                    }
                    canvas.restore()
                }
                "chart" -> clip.chart?.let { drawChartGraphic(canvas, width, height, it, drawProgress) }
                "counter" -> clip.counter?.let { drawCounterGraphic(canvas, width, height, it, drawProgress) }
                "mapRoute" -> clip.mapRoute?.let { drawMapRouteGraphic(canvas, width, height, it, drawProgress) }
                "timelineBar" -> clip.timelineBar?.let { drawTimelineBarGraphic(canvas, width, height, it, drawProgress) }
                "lowerThird" -> clip.lowerThird?.let { drawLowerThirdGraphic(canvas, width, height, it, easeOutCubic(enterT)) }
                "chapterTitle" -> clip.chapterTitle?.let { drawChapterTitleGraphic(canvas, width, height, it, drawProgress) }
                "arrowLabel" -> clip.arrowLabel?.let { drawArrowLabelGraphic(canvas, width, height, it, drawProgress) }
            }

            if (layerAlpha < 255) canvas.restore()
            canvas.restore()
        }
    }

    private fun drawBackgroundLayer(canvas: Canvas, w: Float, h: Float, bg: String) {
        if (bg == "transparent") return
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        when (bg) {
            "darkSlate" -> {
                paint.shader = LinearGradient(0f, 0f, 0f, h, Color.parseColor("#111622"), Color.parseColor("#0A0D14"), Shader.TileMode.CLAMP)
                canvas.drawRect(0f, 0f, w, h, paint)
            }
            "midnightGradient" -> {
                paint.shader = RadialGradient(w * 0.5f, h * 0.42f, max(w, h) * 0.7f, Color.parseColor("#1D2A44"), Color.parseColor("#090C12"), Shader.TileMode.CLAMP)
                canvas.drawRect(0f, 0f, w, h, paint)
            }
            "warmPaper" -> {
                paint.color = Color.parseColor("#F5EFE2")
                canvas.drawRect(0f, 0f, w, h, paint)
            }
            "chalkboard" -> {
                paint.color = Color.parseColor("#1A2B24")
                canvas.drawRect(0f, 0f, w, h, paint)
            }
            "blueprintGrid" -> {
                paint.color = Color.parseColor("#0B1A30")
                canvas.drawRect(0f, 0f, w, h, paint)
                val grid = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.argb(42, 90, 175, 255)
                    strokeWidth = max(1f, min(w, h) * 0.0018f)
                }
                val step = min(w, h) * 0.08f
                var x = step
                while (x < w) {
                    canvas.drawLine(x, 0f, x, h, grid)
                    x += step
                }
                var y = step
                while (y < h) {
                    canvas.drawLine(0f, y, w, y, grid)
                    y += step
                }
            }
            else -> {
                paint.color = Color.parseColor("#10141D")
                canvas.drawRect(0f, 0f, w, h, paint)
            }
        }
    }

    private fun drawStickmanCharacter(
        canvas: Canvas,
        w: Float,
        h: Float,
        ch: StickmanCharacter,
        tSec: Float,
        bg: String
    ) {
        val unit = min(w, h) * 0.24f * ch.scale
        val cx = ch.x * w
        val groundY = ch.y * h
        val isPaper = bg == "warmPaper"
        val strokeColor = parseColorSafe(ch.color, if (isPaper) Color.parseColor("#1A1F29") else Color.WHITE)
        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = strokeColor
            style = Paint.Style.STROKE
            strokeWidth = max(4f, unit * 0.075f)
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = strokeColor
            style = Paint.Style.FILL
        }

        val dir = if (ch.facing == "left") -1f else 1f
        val bob = when (ch.pose) {
            "running" -> abs(sin(tSec * 9f)) * unit * 0.08f
            "walking" -> abs(sin(tSec * 5f)) * unit * 0.04f
            else -> sin(tSec * 2.5f) * unit * 0.02f
        }

        val hipY = groundY - unit * 0.42f - bob
        val neckY = hipY - unit * 0.46f
        val headR = unit * 0.16f
        val headY = neckY - headR * 1.15f
        val lean = when (ch.pose) {
            "worried", "stressed" -> -dir * unit * 0.06f
            "running" -> dir * unit * 0.09f
            else -> 0f
        }

        // Legs
        val legSwing = when (ch.pose) {
            "walking" -> sin(tSec * 5f) * unit * 0.18f
            "running" -> sin(tSec * 9f) * unit * 0.28f
            else -> unit * 0.12f
        }
        if (ch.pose == "sitting" || ch.pose == "typing") {
            canvas.drawLine(cx, hipY, cx + dir * unit * 0.24f, hipY + unit * 0.05f, linePaint)
            canvas.drawLine(cx + dir * unit * 0.24f, hipY + unit * 0.05f, cx + dir * unit * 0.24f, groundY, linePaint)
            canvas.drawLine(cx, hipY, cx - dir * unit * 0.12f, hipY + unit * 0.18f, linePaint)
            canvas.drawLine(cx - dir * unit * 0.12f, hipY + unit * 0.18f, cx - dir * unit * 0.12f, groundY, linePaint)
        } else {
            canvas.drawLine(cx, hipY, cx - legSwing, groundY, linePaint)
            canvas.drawLine(cx, hipY, cx + legSwing, groundY, linePaint)
        }

        // Torso
        canvas.drawLine(cx, hipY, cx + lean, neckY, linePaint)

        // Tie
        if (ch.hasTie) {
            val tiePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#E53935")
                style = Paint.Style.FILL
            }
            val path = Path().apply {
                moveTo(cx + lean, neckY + unit * 0.03f)
                lineTo(cx + lean - unit * 0.05f, neckY + unit * 0.24f)
                lineTo(cx + lean, neckY + unit * 0.34f)
                lineTo(cx + lean + unit * 0.05f, neckY + unit * 0.24f)
                close()
            }
            canvas.drawPath(path, tiePaint)
        }

        // Arms
        val shX = cx + lean
        val shY = neckY + unit * 0.07f
        when (ch.pose) {
            "celebrating" -> {
                val wave = sin(tSec * 6f) * unit * 0.08f
                canvas.drawLine(shX, shY, shX - unit * 0.24f, shY - unit * 0.28f + wave, linePaint)
                canvas.drawLine(shX, shY, shX + unit * 0.24f, shY - unit * 0.28f - wave, linePaint)
            }
            "pointing", "presenting" -> {
                val lift = sin(tSec * 3.5f) * unit * 0.04f
                canvas.drawLine(shX, shY, shX + dir * unit * 0.36f, shY - unit * 0.06f + lift, linePaint)
                canvas.drawLine(shX, shY, shX - dir * unit * 0.16f, shY + unit * 0.22f, linePaint)
            }
            "stressed" -> {
                canvas.drawLine(shX, shY, shX - unit * 0.16f, headY - headR * 0.3f, linePaint)
                canvas.drawLine(shX, shY, shX + unit * 0.16f, headY - headR * 0.3f, linePaint)
            }
            "holdingWallet", "worried" -> {
                canvas.drawLine(shX, shY, shX + dir * unit * 0.26f, shY + unit * 0.10f, linePaint)
                canvas.drawLine(shX, shY, shX + dir * unit * 0.18f, shY + unit * 0.22f, linePaint)
            }
            "shrug" -> {
                canvas.drawLine(shX, shY, shX - unit * 0.26f, shY - unit * 0.06f, linePaint)
                canvas.drawLine(shX, shY, shX + unit * 0.26f, shY - unit * 0.06f, linePaint)
            }
            else -> {
                val swing = if (ch.pose == "running" || ch.pose == "walking") legSwing * 0.7f else unit * 0.14f
                canvas.drawLine(shX, shY, shX - swing, shY + unit * 0.24f, linePaint)
                canvas.drawLine(shX, shY, shX + swing, shY + unit * 0.24f, linePaint)
            }
        }

        // Head
        val headFill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isPaper) Color.parseColor("#FFFDF7") else Color.parseColor("#141922")
            style = Paint.Style.FILL
        }
        val hx = cx + lean
        canvas.drawCircle(hx, headY, headR, headFill)
        canvas.drawCircle(hx, headY, headR, linePaint)

        // Hat
        if (ch.hasHat) {
            val hatPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#2B3340")
                style = Paint.Style.FILL
            }
            canvas.drawRect(hx - headR * 1.25f, headY - headR * 1.05f, hx + headR * 1.25f, headY - headR * 0.85f, hatPaint)
            canvas.drawRect(hx - headR * 0.78f, headY - headR * 1.65f, hx + headR * 0.78f, headY - headR * 1.02f, hatPaint)
        }

        // Eyes & Mouth expression
        val eyeY = headY - headR * 0.15f
        val eyeOffX = headR * 0.34f
        canvas.drawCircle(hx - eyeOffX + dir * headR * 0.1f, eyeY, max(2f, headR * 0.12f), fillPaint)
        canvas.drawCircle(hx + eyeOffX + dir * headR * 0.1f, eyeY, max(2f, headR * 0.12f), fillPaint)

        val exprPaint = Paint(linePaint).apply { strokeWidth = max(2f, headR * 0.12f) }
        val mouthY = headY + headR * 0.38f
        when (ch.expression) {
            "happy" -> canvas.drawArc(hx - headR * 0.4f, mouthY - headR * 0.25f, hx + headR * 0.4f, mouthY + headR * 0.28f, 15f, 150f, false, exprPaint)
            "worried", "angry" -> canvas.drawArc(hx - headR * 0.35f, mouthY - headR * 0.05f, hx + headR * 0.35f, mouthY + headR * 0.42f, 200f, 140f, false, exprPaint)
            "shocked" -> canvas.drawCircle(hx + dir * headR * 0.1f, mouthY + headR * 0.05f, headR * 0.20f, exprPaint)
            else -> canvas.drawLine(hx - headR * 0.28f, mouthY, hx + headR * 0.28f, mouthY, exprPaint)
        }

        // Speech bubble
        if (ch.speechText.isNotBlank()) {
            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#111622")
                textSize = max(22f, min(w, h) * 0.032f)
                typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            }
            val tw = textPaint.measureText(ch.speechText)
            val bw = tw + textPaint.textSize * 1.3f
            val bh = textPaint.textSize * 1.85f
            val bx = (hx + dir * headR * 1.3f).coerceIn(16f, w - bw - 16f)
            val by = (headY - headR * 1.6f - bh).coerceAtLeast(14f)
            val bubblePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
            val rect = RectF(bx, by, bx + bw, by + bh)
            canvas.drawRoundRect(rect, 14f, 14f, bubblePaint)
            canvas.drawText(ch.speechText, bx + (bw - tw) / 2f, by + bh * 0.65f, textPaint)
        }
    }

    private fun drawStickmanProp(
        canvas: Canvas,
        w: Float,
        h: Float,
        prop: StickmanProp,
        tSec: Float,
        prog: Float,
        bg: String
    ) {
        val cx = prop.x * w
        val cy = prop.y * h
        val sz = min(w, h) * 0.11f * prop.scale
        val fill = Paint(Paint.ANTI_ALIAS_FLAG)
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = max(2.5f, sz * 0.06f)
            strokeCap = Paint.Cap.ROUND
        }

        when (prop.type) {
            "wallet" -> {
                fill.color = Color.parseColor("#6D4C41")
                canvas.drawRoundRect(RectF(cx - sz * 0.7f, cy - sz * 0.45f, cx + sz * 0.7f, cy + sz * 0.45f), 8f, 8f, fill)
                stroke.color = Color.parseColor("#D7CCC8")
                canvas.drawLine(cx - sz * 0.55f, cy - sz * 0.1f, cx + sz * 0.55f, cy - sz * 0.1f, stroke)
            }
            "dollarFly" -> {
                val textP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.parseColor("#4ADE80")
                    textSize = sz * 0.58f
                    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
                }
                for (k in 0..2) {
                    val driftY = -((tSec * 0.7f + k * 0.35f) % 1.2f) * sz * 1.4f
                    val driftX = sin(tSec * 3f + k * 2f) * sz * 0.35f
                    canvas.drawText("$", cx + driftX + (k - 1) * sz * 0.45f, cy + driftY, textP)
                }
            }
            "coinStack" -> {
                fill.color = Color.parseColor("#FFB224")
                for (k in 0..3) {
                    val y = cy + sz * 0.4f - k * sz * 0.22f
                    canvas.drawOval(RectF(cx - sz * 0.45f, y - sz * 0.14f, cx + sz * 0.45f, y + sz * 0.14f), fill)
                }
            }
            "chartUp", "chartDown" -> {
                val rising = prop.type == "chartUp"
                fill.color = Color.argb(190, 17, 22, 32)
                canvas.drawRoundRect(RectF(cx - sz, cy - sz * 0.75f, cx + sz, cy + sz * 0.75f), 10f, 10f, fill)
                stroke.color = if (rising) Color.parseColor("#34D399") else Color.parseColor("#FF6B6B")
                stroke.strokeWidth = max(3f, sz * 0.08f)
                val p = Path()
                if (rising) {
                    p.moveTo(cx - sz * 0.72f, cy + sz * 0.42f)
                    p.lineTo(cx - sz * 0.2f, cy + sz * 0.08f)
                    p.lineTo(cx + sz * 0.22f, cy + sz * 0.18f)
                    p.lineTo(cx + sz * 0.74f, cy - sz * 0.42f)
                } else {
                    p.moveTo(cx - sz * 0.72f, cy - sz * 0.42f)
                    p.lineTo(cx - sz * 0.15f, cy - sz * 0.05f)
                    p.lineTo(cx + sz * 0.2f, cy - sz * 0.18f)
                    p.lineTo(cx + sz * 0.74f, cy + sz * 0.45f)
                }
                canvas.drawPath(p, stroke)
            }
            "lightbulb" -> {
                val glow = 0.65f + 0.35f * sin(tSec * 4f)
                fill.color = Color.argb((80 * glow).toInt(), 255, 198, 60)
                canvas.drawCircle(cx, cy - sz * 0.1f, sz * 0.78f, fill)
                fill.color = Color.parseColor("#FFD54F")
                canvas.drawCircle(cx, cy - sz * 0.1f, sz * 0.42f, fill)
                fill.color = Color.parseColor("#94A3B8")
                canvas.drawRect(cx - sz * 0.18f, cy + sz * 0.28f, cx + sz * 0.18f, cy + sz * 0.52f, fill)
            }
            "warningSign" -> {
                fill.color = Color.parseColor("#FFB224")
                val tri = Path().apply {
                    moveTo(cx, cy - sz * 0.65f)
                    lineTo(cx - sz * 0.62f, cy + sz * 0.52f)
                    lineTo(cx + sz * 0.62f, cy + sz * 0.52f)
                    close()
                }
                canvas.drawPath(tri, fill)
                val exc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.parseColor("#1A1200")
                    textSize = sz * 0.7f
                    textAlign = Paint.Align.CENTER
                    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
                }
                canvas.drawText("!", cx, cy + sz * 0.38f, exc)
            }
            else -> {
                fill.color = if (bg == "warmPaper") Color.parseColor("#1E293B") else Color.parseColor("#FFB224")
                canvas.drawCircle(cx, cy, sz * 0.38f, fill)
            }
        }
    }

    private fun drawChartGraphic(canvas: Canvas, w: Float, h: Float, cfg: ChartGraphicConfig, prog: Float) {
        drawBackgroundLayer(canvas, w, h, cfg.background)
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val padX = w * 0.12f
        val padTop = h * 0.22f
        val chartW = w * 0.76f
        val chartH = h * 0.58f
        val baseY = padTop + chartH

        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (cfg.background == "warmPaper") Color.parseColor("#111622") else Color.WHITE
            textSize = max(24f, h * 0.052f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.heading, padX, h * 0.13f, titlePaint)

        val axisPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(90, 180, 195, 220)
            strokeWidth = max(2f, h * 0.004f)
        }
        canvas.drawLine(padX, baseY, padX + chartW, baseY, axisPaint)

        val items = cfg.items.ifEmpty { return }
        val maxVal = max(1f, items.maxOf { it.value })
        val slotW = chartW / items.size
        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(210, 220, 228, 240)
            textSize = max(18f, h * 0.032f)
            textAlign = Paint.Align.CENTER
        }

        if (cfg.variant == "line") {
            val lineP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = accent
                style = Paint.Style.STROKE
                strokeWidth = max(4f, h * 0.01f)
                strokeCap = Paint.Cap.ROUND
            }
            val path = Path()
            val pts = items.mapIndexed { idx, item ->
                val x = padX + slotW * (idx + 0.5f)
                val y = baseY - (item.value / maxVal) * chartH * 0.85f * prog
                x to y
            }
            pts.forEachIndexed { idx, (x, y) ->
                if (idx == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            canvas.drawPath(path, lineP)
            val dotP = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
            pts.forEachIndexed { idx, (x, y) ->
                canvas.drawCircle(x, y, max(6f, h * 0.014f), dotP)
                canvas.drawText(items[idx].label, x, baseY + h * 0.06f, labelPaint)
                val vStr = "${(items[idx].value * prog).toInt()}${cfg.unit}"
                canvas.drawText(vStr, x, y - h * 0.028f, labelPaint)
            }
        } else {
            val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
            val barW = slotW * 0.54f
            items.forEachIndexed { idx, item ->
                val cx = padX + slotW * (idx + 0.5f)
                val bh = (item.value / maxVal) * chartH * 0.85f * prog
                val top = baseY - bh
                canvas.drawRoundRect(RectF(cx - barW / 2f, top, cx + barW / 2f, baseY), 8f, 8f, barPaint)
                canvas.drawText(item.label, cx, baseY + h * 0.06f, labelPaint)
                val vStr = "${(item.value * prog).toInt()}${cfg.unit}"
                canvas.drawText(vStr, cx, top - h * 0.025f, labelPaint)
            }
        }
    }

    private fun drawCounterGraphic(canvas: Canvas, w: Float, h: Float, cfg: CounterGraphicConfig, prog: Float) {
        drawBackgroundLayer(canvas, w, h, cfg.background)
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val headPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#A5B1C2")
            textSize = max(20f, h * 0.045f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.heading.uppercase(), w / 2f, h * 0.34f, headPaint)

        val currentVal = cfg.startValue + (cfg.endValue - cfg.startValue) * prog
        val numText = if (cfg.decimals > 0) {
            String.format("%s%.${cfg.decimals}f%s", cfg.prefix, currentVal, cfg.suffix)
        } else {
            String.format("%s%,d%s", cfg.prefix, currentVal.roundToInt(), cfg.suffix)
        }
        val numPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accent
            textSize = max(44f, h * 0.16f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(numText, w / 2f, h * 0.56f, numPaint)

        if (cfg.subtext.isNotBlank()) {
            val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#8D98A8")
                textSize = max(16f, h * 0.032f)
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText(cfg.subtext, w / 2f, h * 0.69f, subPaint)
        }
    }

    private fun drawMapRouteGraphic(canvas: Canvas, w: Float, h: Float, cfg: MapRouteGraphicConfig, prog: Float) {
        drawBackgroundLayer(canvas, w, h, cfg.background)
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val headP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(22f, h * 0.045f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.heading, w * 0.08f, h * 0.13f, headP)

        val wps = cfg.waypoints
        if (wps.size >= 2) {
            val routePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = accent
                style = Paint.Style.STROKE
                strokeWidth = max(4f, min(w, h) * 0.009f)
                pathEffect = DashPathEffect(floatArrayOf(18f, 12f), 0f)
            }
            val totalSeg = wps.size - 1
            val reached = prog * totalSeg
            val fullSegs = floor(reached).toInt()
            val p = Path().apply { moveTo(wps[0].x * w, wps[0].y * h) }
            for (i in 0 until min(fullSegs, totalSeg)) {
                p.lineTo(wps[i + 1].x * w, wps[i + 1].y * h)
            }
            if (fullSegs < totalSeg) {
                val frac = reached - fullSegs
                val a = wps[fullSegs]
                val b = wps[fullSegs + 1]
                p.lineTo((a.x + (b.x - a.x) * frac) * w, (a.y + (b.y - a.y) * frac) * h)
            }
            canvas.drawPath(p, routePaint)

            val dotP = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
            val lblP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = max(18f, h * 0.032f)
                textAlign = Paint.Align.CENTER
                typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            }
            wps.forEachIndexed { idx, wp ->
                if (idx <= reached + 0.05f) {
                    canvas.drawCircle(wp.x * w, wp.y * h, max(8f, min(w, h) * 0.018f), dotP)
                    canvas.drawText(wp.label, wp.x * w, wp.y * h - h * 0.04f, lblP)
                }
            }
        }
        if (cfg.note.isNotBlank()) {
            val noteP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#8D98A8")
                textSize = max(14f, h * 0.025f)
            }
            canvas.drawText(cfg.note, w * 0.08f, h * 0.92f, noteP)
        }
    }

    private fun drawTimelineBarGraphic(canvas: Canvas, w: Float, h: Float, cfg: TimelineBarGraphicConfig, prog: Float) {
        drawBackgroundLayer(canvas, w, h, cfg.background)
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val headP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(22f, h * 0.048f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.heading, w / 2f, h * 0.22f, headP)

        val x0 = w * 0.14f
        val x1 = w * 0.86f
        val cy = h * 0.54f
        val trackP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(90, 141, 152, 168)
            strokeWidth = max(5f, h * 0.01f)
            strokeCap = Paint.Cap.ROUND
        }
        canvas.drawLine(x0, cy, x1, cy, trackP)
        val activeP = Paint(trackP).apply { color = accent }
        canvas.drawLine(x0, cy, x0 + (x1 - x0) * prog, cy, activeP)

        val evs = cfg.events.ifEmpty { return }
        val dateP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accent
            textSize = max(18f, h * 0.036f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val descP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(16f, h * 0.030f)
            textAlign = Paint.Align.CENTER
        }
        val dotP = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
        evs.forEachIndexed { idx, ev ->
            val t = if (evs.size == 1) 0.5f else idx.toFloat() / evs.lastIndex.toFloat()
            val px = x0 + (x1 - x0) * t
            if (prog >= t * 0.9f) {
                canvas.drawCircle(px, cy, max(9f, h * 0.02f), dotP)
                canvas.drawText(ev.dateLabel, px, cy - h * 0.065f, dateP)
                canvas.drawText(ev.label, px, cy + h * 0.095f, descP)
            }
        }
    }

    private fun drawLowerThirdGraphic(canvas: Canvas, w: Float, h: Float, cfg: LowerThirdGraphicConfig, enterProg: Float) {
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val boxW = min(w * 0.68f, max(w * 0.36f, h * 0.85f))
        val boxH = h * 0.15f
        val marginX = w * 0.055f
        val x = if (cfg.align == "right") w - marginX - boxW else marginX
        val y = h * 0.76f
        val slideOffset = (1f - enterProg) * (if (cfg.align == "right") 60f else -60f)

        canvas.save()
        canvas.translate(slideOffset, 0f)
        val bgP = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(228, 17, 22, 31) }
        canvas.drawRoundRect(RectF(x, y, x + boxW, y + boxH), 10f, 10f, bgP)
        val barP = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
        canvas.drawRect(x, y, x + max(8f, boxW * 0.018f), y + boxH, barP)

        val h1 = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(20f, boxH * 0.34f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val h2 = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#CBD5E1")
            textSize = max(16f, boxH * 0.24f)
        }
        canvas.drawText(cfg.headline, x + boxW * 0.055f, y + boxH * 0.45f, h1)
        canvas.drawText(cfg.subheadline, x + boxW * 0.055f, y + boxH * 0.77f, h2)
        canvas.restore()
    }

    private fun drawChapterTitleGraphic(canvas: Canvas, w: Float, h: Float, cfg: ChapterTitleGraphicConfig, prog: Float) {
        drawBackgroundLayer(canvas, w, h, cfg.background)
        val accent = parseColorSafe(cfg.accentColor, Color.parseColor("#FFB224"))
        val kickerP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accent
            textSize = max(16f, h * 0.036f)
            textAlign = Paint.Align.CENTER
            letterSpacing = 0.18f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.kicker, w / 2f, h * 0.36f, kickerP)

        val headP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = max(30f, h * 0.088f)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        canvas.drawText(cfg.heading, w / 2f, h * 0.50f, headP)

        val barP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accent
            strokeWidth = max(4f, h * 0.008f)
            strokeCap = Paint.Cap.ROUND
        }
        val barHalf = w * 0.14f * prog
        canvas.drawLine(w / 2f - barHalf, h * 0.56f, w / 2f + barHalf, h * 0.56f, barP)

        if (cfg.subtitle.isNotBlank()) {
            val subP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#B6C2D2")
                textSize = max(18f, h * 0.038f)
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText(cfg.subtitle, w / 2f, h * 0.65f, subP)
        }
    }

    private fun drawArrowLabelGraphic(canvas: Canvas, w: Float, h: Float, cfg: ArrowLabelGraphicConfig, prog: Float) {
        val color = parseColorSafe(cfg.color, Color.parseColor("#FFB224"))
        val x1 = cfg.fromX * w
        val y1 = cfg.fromY * h
        val x2 = cfg.toX * w
        val y2 = cfg.toY * h
        val cx = (x1 + x2) / 2f + (y1 - y2) * 0.18f
        val cy = (y1 + y2) / 2f + (x2 - x1) * 0.18f

        val strokeP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            strokeWidth = cfg.strokeWidth * max(1f, min(w, h) / 720f)
            strokeCap = Paint.Cap.ROUND
        }
        val t = prog.coerceIn(0f, 1f)
        val curX = (1f - t) * (1f - t) * x1 + 2f * (1f - t) * t * cx + t * t * x2
        val curY = (1f - t) * (1f - t) * y1 + 2f * (1f - t) * t * cy + t * t * y2

        val path = Path().apply {
            moveTo(x1, y1)
            quadTo(x1 + (cx - x1) * t, y1 + (cy - y1) * t, curX, curY)
        }
        canvas.drawPath(path, strokeP)

        if (t > 0.25f) {
            val ang = atan2(curY - cy, curX - cx)
            val headLen = max(14f, min(w, h) * 0.032f)
            val fillP = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }
            val tri = Path().apply {
                moveTo(curX, curY)
                lineTo(curX - headLen * cos(ang - PI.toFloat() / 6f), curY - headLen * sin(ang - PI.toFloat() / 6f))
                lineTo(curX - headLen * cos(ang + PI.toFloat() / 6f), curY - headLen * sin(ang + PI.toFloat() / 6f))
                close()
            }
            canvas.drawPath(tri, fillP)
        }

        if (cfg.label.isNotBlank()) {
            val tp = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                this.color = Color.WHITE
                textSize = max(18f, h * 0.036f)
                textAlign = Paint.Align.CENTER
                typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            }
            val tw = tp.measureText(cfg.label)
            val bw = tw + tp.textSize * 1.1f
            val bh = tp.textSize * 1.75f
            val bx = (x1 - bw / 2f).coerceIn(10f, w - bw - 10f)
            val by = (y1 - bh - 10f).coerceAtLeast(10f)
            val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = Color.argb(224, 13, 15, 19) }
            val border = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                this.color = color
                style = Paint.Style.STROKE
                strokeWidth = 2.5f
            }
            val rect = RectF(bx, by, bx + bw, by + bh)
            canvas.drawRoundRect(rect, 10f, 10f, bg)
            canvas.drawRoundRect(rect, 10f, 10f, border)
            canvas.drawText(cfg.label, bx + bw / 2f, by + bh * 0.65f, tp)
        }
    }
}
