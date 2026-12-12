package com.example.docstudio.engine

import com.example.docstudio.model.Cue
import com.example.docstudio.model.ImageAsset
import com.example.docstudio.model.PromptItem
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToLong

object SrtParser {
    private val TIME_REGEX =
        Regex("""(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})""")

    fun naturalCompare(a: String, b: String): Int {
        var ia = 0
        var ib = 0
        while (ia < a.length && ib < b.length) {
            val ca = a[ia]
            val cb = b[ib]
            if (ca.isDigit() && cb.isDigit()) {
                var na = 0L
                while (ia < a.length && a[ia].isDigit()) {
                    na = na * 10 + (a[ia] - '0')
                    ia++
                }
                var nb = 0L
                while (ib < b.length && b[ib].isDigit()) {
                    nb = nb * 10 + (b[ib] - '0')
                    ib++
                }
                if (na != nb) return na.compareTo(nb)
            } else {
                val cmp = ca.lowercaseChar().compareTo(cb.lowercaseChar())
                if (cmp != 0) return cmp
                ia++
                ib++
            }
        }
        return a.length.compareTo(b.length)
    }

    fun parseSrt(rawText: String): List<Cue> {
        val text = rawText.replace("\r\n", "\n").replace('\r', '\n').trim()
        if (text.isEmpty()) return emptyList()
        val blocks = text.split(Regex("""\n{2,}"""))
        val out = mutableListOf<Cue>()
        var idx = 0
        for (block in blocks) {
            val lines = block.lines().map { it.trimEnd() }.filter { it.isNotBlank() }
            if (lines.isEmpty()) continue
            val timeLineIdx = lines.indexOfFirst { TIME_REGEX.containsMatchIn(it) }
            if (timeLineIdx < 0) continue
            val match = TIME_REGEX.find(lines[timeLineIdx]) ?: continue
            val (h1, m1, s1, ms1, h2, m2, s2, ms2) = match.destructured
            val startMs = toMs(h1, m1, s1, ms1)
            val endMs = max(startMs + 200L, toMs(h2, m2, s2, ms2))
            val body = lines.drop(timeLineIdx + 1).joinToString("\n").trim()
            idx++
            out.add(
                Cue(
                    id = "cue_${idx}_${startMs}",
                    startMs = startMs,
                    endMs = endMs,
                    text = body
                )
            )
        }
        return out.sortedBy { it.startMs }
    }

    private fun toMs(h: String, m: String, s: String, ms: String): Long {
        val msPadded = ms.padEnd(3, '0').take(3).toLongOrNull() ?: 0L
        return (h.toLongOrNull() ?: 0L) * 3_600_000L +
            (m.toLongOrNull() ?: 0L) * 60_000L +
            (s.toLongOrNull() ?: 0L) * 1_000L +
            msPadded
    }

    fun exportSrt(cues: List<Cue>): String {
        return cues.sortedBy { it.startMs }.mapIndexed { idx, c ->
            "${idx + 1}\n${formatSrtStamp(c.startMs)} --> ${formatSrtStamp(c.endMs)}\n${c.text.trim()}"
        }.joinToString("\n\n") + "\n"
    }

    fun formatSrtStamp(ms: Long): String {
        val safe = max(0L, ms)
        val hours = safe / 3_600_000L
        val mins = (safe % 3_600_000L) / 60_000L
        val secs = (safe % 60_000L) / 1_000L
        val remMs = safe % 1_000L
        return String.format(Locale.US, "%02d:%02d:%02d,%03d", hours, mins, secs, remMs)
    }

    fun formatTime(ms: Long): String {
        val safe = max(0L, ms)
        val totalSec = safe / 1000L
        val mins = totalSec / 60L
        val secs = totalSec % 60L
        val tenths = (safe % 1000L) / 100L
        return String.format(Locale.US, "%02d:%02d.%d", mins, secs, tenths)
    }

    fun formatTimeShort(ms: Long): String {
        val safe = max(0L, ms)
        val totalSec = safe / 1000L
        val mins = totalSec / 60L
        val secs = totalSec % 60L
        return String.format(Locale.US, "%02d:%02d", mins, secs)
    }

    fun formatSecDisplay(ms: Long): String =
        String.format(Locale.US, "%.2f", max(0L, ms) / 1000.0)

    fun parsePrompts(rawText: String): List<PromptItem> {
        val lines = rawText.replace("\r\n", "\n").lines()
        val items = mutableListOf<PromptItem>()
        val numberedRe = Regex("""^\s*(?:Prompt\s*#?|Scene\s*#?|Image\s*#?|P|#)?\s*(\d+)\s*[:.\-\)]\s*(.+)$""", RegexOption.IGNORE_CASE)
        var fallbackIndex = 1
        for (line in lines) {
            val trimmed = line.trim()
            if (trimmed.isEmpty()) continue
            val m = numberedRe.find(trimmed)
            if (m != null) {
                val n = m.groupValues[1].toIntOrNull() ?: fallbackIndex
                val text = m.groupValues[2].trim()
                if (text.isNotEmpty()) {
                    items.add(PromptItem(n = n, text = text))
                    fallbackIndex = n + 1
                }
            } else {
                items.add(PromptItem(n = fallbackIndex, text = trimmed))
                fallbackIndex++
            }
        }
        return items
    }

    fun extractNumberFromFilename(name: String): Int? {
        val stem = name.substringBeforeLast('.')
        val matches = Regex("""\d+""").findAll(stem).toList()
        if (matches.isEmpty()) return null
        return matches.first().value.toIntOrNull()
    }

    fun autoMatchImages(
        images: List<ImageAsset>,
        prompts: List<PromptItem>,
        cues: List<Cue>
    ): List<ImageAsset> {
        if (images.isEmpty()) return emptyList()
        val promptNums = prompts.map { it.n }.toSet()
        return images.mapIndexed { idx, img ->
            val fileNum = extractNumberFromFilename(img.name)
            val matchedPrompt = when {
                fileNum != null && (prompts.isEmpty() || fileNum in promptNums) -> fileNum
                idx < prompts.size -> prompts[idx].n
                else -> null
            }
            val matchedCue = when {
                matchedPrompt != null && matchedPrompt in 1..cues.size -> matchedPrompt
                cues.isNotEmpty() && idx < cues.size -> idx + 1
                else -> null
            }
            val conf = when {
                fileNum != null && matchedPrompt == fileNum -> 0.96f
                matchedPrompt != null -> 0.72f
                else -> 0.25f
            }
            val reason = when {
                fileNum != null && matchedPrompt == fileNum -> "Matched number #$fileNum in filename"
                matchedPrompt != null -> "Matched sequentially to prompt #$matchedPrompt"
                else -> "No number found; manual check recommended"
            }
            val by = if (matchedPrompt != null) "number" else "none"
            img.copy(
                prompt = matchedPrompt,
                cue = matchedCue,
                conf = conf,
                reason = reason,
                by = by
            )
        }
    }

    fun computeRenamedFilename(
        img: ImageAsset,
        indexZeroBased: Int,
        cues: List<Cue>
    ): String {
        val ext = img.name.substringAfterLast('.', "png").lowercase(Locale.US)
        val seq = String.format(Locale.US, "%03d", indexZeroBased + 1)
        val pNum = img.prompt?.let { String.format(Locale.US, "P%03d", it) } ?: "P000"
        val cueIdx = (img.cue ?: (indexZeroBased + 1)) - 1
        val cue = cues.getOrNull(cueIdx)
        val srtNum = String.format(Locale.US, "SRT%03d", cueIdx + 1)
        val stamp = if (cue != null) {
            val s = max(0L, cue.startMs)
            val hh = s / 3_600_000L
            val mm = (s % 3_600_000L) / 60_000L
            val ss = (s % 60_000L) / 1_000L
            val ms = s % 1_000L
            String.format(Locale.US, "%02d-%02d-%02d-%03d", hh, mm, ss, ms)
        } else {
            "00-00-00-000"
        }
        return "${seq}_${pNum}_${srtNum}_${stamp}.$ext"
    }

    fun escapeCsvCell(raw: String): String {
        val s = raw.replace("\"", "\"\"")
        return if (s.contains(',') || s.contains('"') || s.contains('\n')) "\"$s\"" else s
    }

    fun parseDimensions(sizeStr: String): Pair<Int, Int> {
        val parts = sizeStr.lowercase(Locale.US).split('x')
        val w = parts.getOrNull(0)?.toIntOrNull()?.coerceIn(320, 3840) ?: 1280
        val h = parts.getOrNull(1)?.toIntOrNull()?.coerceIn(320, 3840) ?: 720
        return w to h
    }

    fun computeFrameCount(masterClockMs: Long, fps: Int): Int {
        val safeMaster = max(100L, masterClockMs)
        return max(1, kotlin.math.ceil(((safeMaster - 0.5) * fps) / 1000.0).toInt())
    }
}
