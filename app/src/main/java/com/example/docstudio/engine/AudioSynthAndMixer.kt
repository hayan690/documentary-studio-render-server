package com.example.docstudio.engine

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import com.example.docstudio.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.*
import kotlin.random.Random

data class PcmBuffer(
    val sampleRate: Int,
    val left: FloatArray,
    val right: FloatArray
) {
    val frames: Int get() = left.size
    val durationMs: Long get() = ((frames * 1000L) / sampleRate).coerceAtLeast(1L)
}

data class BuiltInMusicOption(
    val id: String,
    val label: String,
    val description: String
)

object AudioSynthAndMixer {
    const val SAMPLE_RATE = 44100

    val BUILTIN_MUSIC_OPTIONS = listOf(
        BuiltInMusicOption("calm_pad", "Calm pad", "Warm ambient documentary drone pad"),
        BuiltInMusicOption("dark_drone", "Dark drone", "Deep suspenseful investigative undertone"),
        BuiltInMusicOption("tension_pulse", "Tension pulse", "Subtle rhythmic documentary pulse"),
        BuiltInMusicOption("warm_chords", "Warm chords", "Soft reflective harmonic bed"),
        BuiltInMusicOption("soft_piano", "Soft piano-like", "Minimalist delicate bell-piano motif")
    )

    fun linearToDb(linear: Float): Float {
        if (linear <= 1e-6f) return -96f
        return 20f * log10(linear)
    }

    fun synthesizeBuiltInSfx(name: String): PcmBuffer {
        val sr = SAMPLE_RATE
        val key = name.lowercase().trim()
        val durSec = when {
            key == "long whoosh" || key == "tension riser" || key == "riser" -> 1.4f
            key == "low rumble" || key == "time stop" -> 1.2f
            key == "cinematic hit" || key == "boom" || key == "sub drop" || key == "bell" -> 1.0f
            key == "whoosh" || key == "swoosh up" || key == "swoosh down" || key == "sparkle" || key == "heartbeat" -> 0.55f
            else -> 0.30f
        }
        val n = (sr * durSec).toInt().coerceAtLeast(1024)
        val out = FloatArray(n)
        val rng = Random(key.hashCode())
        var phase = 0.0
        var phase2 = 0.0
        var lp = 0f

        for (i in 0 until n) {
            val t = i.toFloat() / sr
            val u = i.toFloat() / n
            val envExp = exp(-t * when {
                durSec > 1.0f -> 3.2f
                durSec > 0.5f -> 6.5f
                else -> 16f
            })
            val attack = min(1f, i / (sr * 0.008f))
            val s: Float = when (key) {
                "soft click" -> {
                    val f = 920.0 * exp(-t * 28.0) + 180.0
                    phase += 2 * PI * f / sr
                    (sin(phase).toFloat() * 0.45f) * exp(-t * 42f)
                }
                "click" -> {
                    val f = 1450.0 * exp(-t * 36.0) + 260.0
                    phase += 2 * PI * f / sr
                    (sin(phase).toFloat() * 0.65f + (rng.nextFloat() * 2f - 1f) * 0.2f * exp(-t * 90f)) * exp(-t * 50f)
                }
                "tick" -> {
                    val f = 2200.0
                    phase += 2 * PI * f / sr
                    sin(phase).toFloat() * exp(-t * 75f) * 0.55f
                }
                "typewriter key" -> {
                    val noise = (rng.nextFloat() * 2f - 1f) * exp(-t * 65f)
                    phase += 2 * PI * 1850.0 / sr
                    (sin(phase).toFloat() * 0.4f + noise * 0.7f) * exp(-t * 40f)
                }
                "camera shutter" -> {
                    val b1 = exp(-t * 80f)
                    val b2 = if (t > 0.06f) exp(-(t - 0.06f) * 90f) else 0f
                    val n1 = (rng.nextFloat() * 2f - 1f)
                    (n1 * (b1 * 0.65f + b2 * 0.55f))
                }
                "pop" -> {
                    val f = 240.0 + 480.0 * exp(-t * 25.0)
                    phase += 2 * PI * f / sr
                    sin(phase).toFloat() * exp(-t * 22f) * 0.7f
                }
                "ding", "notification" -> {
                    phase += 2 * PI * 1174.66 / sr
                    phase2 += 2 * PI * 1760.0 / sr
                    (sin(phase).toFloat() * 0.5f + sin(phase2).toFloat() * 0.25f) * exp(-t * 7f)
                }
                "bell" -> {
                    phase += 2 * PI * 880.0 / sr
                    phase2 += 2 * PI * 1320.0 / sr
                    (sin(phase).toFloat() * 0.55f + sin(phase2).toFloat() * 0.35f) * exp(-t * 3.2f)
                }
                "sparkle" -> {
                    val f = 1400.0 + 1800.0 * u
                    phase += 2 * PI * f / sr
                    phase2 += 2 * PI * (f * 1.5) / sr
                    (sin(phase).toFloat() + sin(phase2).toFloat() * 0.6f) * 0.32f * sin(PI * u).toFloat()
                }
                "whoosh", "long whoosh" -> {
                    val raw = rng.nextFloat() * 2f - 1f
                    val alpha = 0.04f + 0.28f * sin(PI * u).toFloat()
                    lp += alpha * (raw - lp)
                    lp * sin(PI * u).toFloat() * 0.85f
                }
                "swoosh up", "riser", "tension riser" -> {
                    val raw = rng.nextFloat() * 2f - 1f
                    lp += (0.05f + 0.35f * u) * (raw - lp)
                    val toneFreq = 110.0 + 540.0 * u * u
                    phase += 2 * PI * toneFreq / sr
                    (lp * 0.55f + sin(phase).toFloat() * 0.35f) * (u.pow(0.75f)) * (1f - max(0f, (u - 0.92f) / 0.08f))
                }
                "swoosh down", "time stop" -> {
                    val f = 420.0 * (1.0 - 0.85 * u) + 38.0
                    phase += 2 * PI * f / sr
                    val raw = rng.nextFloat() * 2f - 1f
                    lp += 0.12f * (raw - lp)
                    (sin(phase).toFloat() * 0.5f + lp * 0.35f) * (1f - u * 0.85f)
                }
                "boom", "cinematic hit", "sub drop", "thud" -> {
                    val fStart = if (key == "thud") 130.0 else 160.0
                    val fEnd = if (key == "sub drop") 28.0 else 38.0
                    val f = fEnd + (fStart - fEnd) * exp(-t * 9.0)
                    phase += 2 * PI * f / sr
                    val sub = sin(phase).toFloat()
                    val punch = (rng.nextFloat() * 2f - 1f) * exp(-t * 36f) * 0.45f
                    (sub * 0.8f + punch) * exp(-t * if (key == "thud") 9f else 3.2f)
                }
                "low rumble" -> {
                    phase += 2 * PI * 52.0 / sr
                    val raw = rng.nextFloat() * 2f - 1f
                    lp += 0.03f * (raw - lp)
                    (sin(phase).toFloat() * 0.45f + lp * 0.6f) * sin(PI * u).toFloat()
                }
                "heartbeat" -> {
                    val b1 = exp(-((t - 0.08f) / 0.04f).pow(2))
                    val b2 = exp(-((t - 0.28f) / 0.045f).pow(2))
                    phase += 2 * PI * 56.0 / sr
                    sin(phase).toFloat() * (b1 * 0.85f + b2 * 0.65f)
                }
                "glitch" -> {
                    val step = (t * 42f).toInt()
                    val f = 220.0 + ((step * 173) % 1200)
                    phase += 2 * PI * f / sr
                    val sq = if (sin(phase) >= 0) 0.4f else -0.4f
                    (sq + (rng.nextFloat() * 2f - 1f) * 0.25f) * envExp
                }
                "paper slide" -> {
                    val raw = rng.nextFloat() * 2f - 1f
                    lp += 0.28f * (raw - lp)
                    (raw - lp * 0.6f) * sin(PI * u).toFloat() * 0.5f
                }
                else -> {
                    phase += 2 * PI * 660.0 / sr
                    sin(phase).toFloat() * envExp * 0.5f
                }
            }
            out[i] = (s * attack).coerceIn(-0.98f, 0.98f)
        }
        return PcmBuffer(sr, out, out.copyOf())
    }

    fun synthesizeBuiltInMusic(id: String, durationSec: Int = 16): PcmBuffer {
        val sr = SAMPLE_RATE
        val n = sr * durationSec
        val left = FloatArray(n)
        val right = FloatArray(n)
        val freqs = when (id) {
            "dark_drone" -> doubleArrayOf(55.0, 82.41, 110.0, 164.81)
            "tension_pulse" -> doubleArrayOf(65.41, 98.0, 130.81, 196.0)
            "warm_chords" -> doubleArrayOf(130.81, 164.81, 196.0, 246.94)
            "soft_piano" -> doubleArrayOf(220.0, 261.63, 329.63, 392.0)
            else -> doubleArrayOf(110.0, 164.81, 220.0, 277.18) // calm_pad
        }

        for (i in 0 until n) {
            val t = i.toDouble() / sr
            val loopEnv = (min(1.0, t / 0.8) * min(1.0, (durationSec - t) / 0.8)).toFloat()
            var lSum = 0.0
            var rSum = 0.0
            if (id == "soft_piano") {
                val noteIdx = (t / 2.0).toInt() % freqs.size
                val localT = t % 2.0
                val f = freqs[noteIdx]
                val noteEnv = exp(-localT * 1.8) * min(1.0, localT / 0.015)
                lSum = (sin(2 * PI * f * t) + 0.35 * sin(4 * PI * f * t)) * noteEnv * 0.45
                rSum = (sin(2 * PI * f * t + 0.15) + 0.35 * sin(4 * PI * f * t)) * noteEnv * 0.45
                // warm pad underneath
                lSum += sin(2 * PI * 110.0 * t) * 0.12
                rSum += sin(2 * PI * 110.0 * t + 0.2) * 0.12
            } else if (id == "tension_pulse") {
                val pulse = 0.35 + 0.65 * (0.5 + 0.5 * sin(2 * PI * 1.5 * t)).pow(3.0)
                for (k in freqs.indices) {
                    val f = freqs[k]
                    lSum += sin(2 * PI * f * t) * (0.14 / (k + 1)) * pulse
                    rSum += sin(2 * PI * (f * 1.002) * t + k) * (0.14 / (k + 1)) * pulse
                }
            } else {
                for (k in freqs.indices) {
                    val f = freqs[k]
                    val mod = 0.75 + 0.25 * sin(2 * PI * (0.08 * (k + 1)) * t)
                    lSum += sin(2 * PI * f * t) * 0.12 * mod
                    rSum += sin(2 * PI * (f * 1.003) * t + 0.4 * k) * 0.12 * mod
                }
            }
            left[i] = (lSum.toFloat() * loopEnv).coerceIn(-0.85f, 0.85f)
            right[i] = (rSum.toFloat() * loopEnv).coerceIn(-0.85f, 0.85f)
        }
        return PcmBuffer(sr, left, right)
    }

    fun encodeWavBytes(pcm: PcmBuffer): ByteArray {
        val channels = 2
        val dataBytes = pcm.frames * channels * 2
        val baos = ByteArrayOutputStream(44 + dataBytes)
        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        header.put("RIFF".toByteArray())
        header.putInt(36 + dataBytes)
        header.put("WAVE".toByteArray())
        header.put("fmt ".toByteArray())
        header.putInt(16)
        header.putShort(1.toShort()) // PCM
        header.putShort(channels.toShort())
        header.putInt(pcm.sampleRate)
        header.putInt(pcm.sampleRate * channels * 2)
        header.putShort((channels * 2).toShort())
        header.putShort(16.toShort())
        header.put("data".toByteArray())
        header.putInt(dataBytes)
        baos.write(header.array())

        val sampleBuf = ByteBuffer.allocate(4096).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until pcm.frames) {
            if (sampleBuf.remaining() < 4) {
                baos.write(sampleBuf.array(), 0, sampleBuf.position())
                sampleBuf.clear()
            }
            val l = (pcm.left[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
            val r = (pcm.right[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
            sampleBuf.putShort(l)
            sampleBuf.putShort(r)
        }
        if (sampleBuf.position() > 0) {
            baos.write(sampleBuf.array(), 0, sampleBuf.position())
        }
        return baos.toByteArray()
    }

    fun writeBuiltInSfxCache(context: Context): Map<String, Pair<File, PcmBuffer>> {
        val dir = File(context.filesDir, "builtin_sfx").apply { mkdirs() }
        val result = linkedMapOf<String, Pair<File, PcmBuffer>>()
        for (name in TimelineActions.DEFAULT_BUILT_IN_SFX_NAMES) {
            val safe = name.lowercase().replace(Regex("""[^a-z0-9]+"""), "_") + ".wav"
            val f = File(dir, safe)
            val pcm = synthesizeBuiltInSfx(name)
            if (!f.exists() || f.length() < 100L) {
                FileOutputStream(f).use { it.write(encodeWavBytes(pcm)) }
            }
            result[name] = f to pcm
        }
        return result
    }

    fun computePeaks(pcm: PcmBuffer, bins: Int = 180): List<Float> {
        if (pcm.frames == 0) return List(bins) { 0f }
        val step = max(1, pcm.frames / bins)
        val peaks = ArrayList<Float>(bins)
        for (b in 0 until bins) {
            val start = b * step
            val end = min(pcm.frames, start + step)
            var pk = 0f
            for (i in start until end) {
                val v = max(abs(pcm.left[i]), abs(pcm.right[i]))
                if (v > pk) pk = v
            }
            peaks.add(pk.coerceIn(0f, 1f))
        }
        return peaks
    }

    suspend fun decodeAudioFile(file: File): PcmBuffer = withContext(Dispatchers.IO) {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(file.absolutePath)
            var audioTrackIndex = -1
            var trackFormat: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val fmt = extractor.getTrackFormat(i)
                val mime = fmt.getString(MediaFormat.KEY_MIME) ?: ""
                if (mime.startsWith("audio/")) {
                    audioTrackIndex = i
                    trackFormat = fmt
                    break
                }
            }
            if (audioTrackIndex < 0 || trackFormat == null) {
                return@withContext PcmBuffer(SAMPLE_RATE, FloatArray(SAMPLE_RATE), FloatArray(SAMPLE_RATE))
            }
            extractor.selectTrack(audioTrackIndex)
            val mime = trackFormat.getString(MediaFormat.KEY_MIME)!!
            val srcRate = if (trackFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                trackFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            } else SAMPLE_RATE
            val channels = if (trackFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                trackFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            } else 1

            val codec = MediaCodec.createDecoderByType(mime)
            codec.configure(trackFormat, null, null, 0)
            codec.start()

            val info = MediaCodec.BufferInfo()
            val leftList = ArrayList<Float>(srcRate * 10)
            val rightList = ArrayList<Float>(srcRate * 10)
            var sawInputEOS = false
            var sawOutputEOS = false

            while (!sawOutputEOS) {
                if (!sawInputEOS) {
                    val inIdx = codec.dequeueInputBuffer(10_000)
                    if (inIdx >= 0) {
                        val inBuf = codec.getInputBuffer(inIdx)!!
                        val sampleSize = extractor.readSampleData(inBuf, 0)
                        if (sampleSize < 0) {
                            codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            sawInputEOS = true
                        } else {
                            codec.queueInputBuffer(inIdx, 0, sampleSize, extractor.sampleTime, 0)
                            extractor.advance()
                        }
                    }
                }
                val outIdx = codec.dequeueOutputBuffer(info, 10_000)
                if (outIdx >= 0) {
                    val outBuf = codec.getOutputBuffer(outIdx)
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset)
                        outBuf.limit(info.offset + info.size)
                        val shortBuf = outBuf.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                        val arr = ShortArray(shortBuf.remaining())
                        shortBuf.get(arr)
                        if (channels >= 2) {
                            var idx = 0
                            while (idx + 1 < arr.size) {
                                leftList.add(arr[idx] / 32768f)
                                rightList.add(arr[idx + 1] / 32768f)
                                idx += channels
                            }
                        } else {
                            for (s in arr) {
                                val f = s / 32768f
                                leftList.add(f)
                                rightList.add(f)
                            }
                        }
                    }
                    codec.releaseOutputBuffer(outIdx, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        sawOutputEOS = true
                    }
                }
            }
            codec.stop()
            codec.release()

            val rawL = leftList.toFloatArray()
            val rawR = rightList.toFloatArray()
            if (srcRate == SAMPLE_RATE || rawL.isEmpty()) {
                PcmBuffer(SAMPLE_RATE, rawL, rawR)
            } else {
                resample(PcmBuffer(srcRate, rawL, rawR), SAMPLE_RATE)
            }
        } finally {
            try {
                extractor.release()
            } catch (_: Throwable) {
            }
        }
    }

    fun resample(src: PcmBuffer, targetRate: Int): PcmBuffer {
        if (src.sampleRate == targetRate || src.frames < 2) return src
        val ratio = src.sampleRate.toDouble() / targetRate.toDouble()
        val outLen = max(1, (src.frames / ratio).toInt())
        val outL = FloatArray(outLen)
        val outR = FloatArray(outLen)
        for (i in 0 until outLen) {
            val pos = i * ratio
            val idx0 = pos.toInt().coerceIn(0, src.frames - 1)
            val idx1 = (idx0 + 1).coerceIn(0, src.frames - 1)
            val frac = (pos - idx0).toFloat()
            outL[i] = src.left[idx0] * (1f - frac) + src.left[idx1] * frac
            outR[i] = src.right[idx0] * (1f - frac) + src.right[idx1] * frac
        }
        return PcmBuffer(targetRate, outL, outR)
    }

    fun computeNormalizeGain(pcm: PcmBuffer?, normalize: Boolean): Float {
        if (!normalize || pcm == null || pcm.frames == 0) return 1f
        var peak = 0f
        for (i in 0 until pcm.frames step 8) {
            val v = max(abs(pcm.left[i]), abs(pcm.right[i]))
            if (v > peak) peak = v
        }
        if (peak < 1e-4f) return 1f
        return (0.891f / peak).coerceIn(0.2f, 4f) // -1 dBFS
    }

    fun buildMusicDuckingCurve(
        totalDurationMs: Long,
        voicePcm: PcmBuffer?,
        voiceClips: List<AudioClip>,
        cues: List<Cue>,
        voiceMuted: Boolean,
        ducking: AudioDuckingSettings
    ): FloatArray {
        val bins = max(1, (totalDurationMs / 25L).toInt() + 1) // 25ms resolution
        val curve = FloatArray(bins) { 1f }
        if (!ducking.enabled || voiceMuted) return curve

        val thresholdLinear = 10f.pow(ducking.thresholdDb / 20f)
        val hasVoiceActivity = BooleanArray(bins)

        if (voicePcm != null && voiceClips.isNotEmpty()) {
            for (vc in voiceClips) {
                val b0 = (vc.startMs / 25L).toInt().coerceIn(0, bins - 1)
                val b1 = (vc.endMs / 25L).toInt().coerceIn(0, bins - 1)
                for (b in b0..b1) {
                    val timelineMs = b * 25L
                    val pcmMs = vc.offsetMs + (timelineMs - vc.startMs)
                    val s0 = ((pcmMs * voicePcm.sampleRate) / 1000L).toInt().coerceIn(0, max(0, voicePcm.frames - 1))
                    val s1 = min(voicePcm.frames, s0 + (voicePcm.sampleRate / 40))
                    var peak = 0f
                    for (s in s0 until s1 step 4) {
                        val v = abs(voicePcm.left[s])
                        if (v > peak) peak = v
                    }
                    if (peak * vc.volume >= thresholdLinear) {
                        hasVoiceActivity[b] = true
                    }
                }
            }
        } else {
            for (cue in cues) {
                val b0 = (cue.startMs / 25L).toInt().coerceIn(0, bins - 1)
                val b1 = (cue.endMs / 25L).toInt().coerceIn(0, bins - 1)
                for (b in b0..b1) hasVoiceActivity[b] = true
            }
        }

        // Smooth attack / release
        val attackStep = (25f / max(25L, ducking.attackMs).toFloat()).coerceIn(0.05f, 1f)
        val releaseStep = (25f / max(25L, ducking.releaseMs).toFloat()).coerceIn(0.02f, 1f)
        var current = ducking.inPauses
        for (b in 0 until bins) {
            val target = if (hasVoiceActivity[b]) ducking.duringNarration else ducking.inPauses
            current += if (target < current) {
                (target - current) * attackStep
            } else {
                (target - current) * releaseStep
            }
            curve[b] = current.coerceIn(0.05f, 1f)
        }
        return curve
    }

    private fun evalVolumeAt(
        tNorm: Float,
        baseVolume: Float,
        fadeInMs: Long,
        fadeOutMs: Long,
        localMs: Long,
        clipDurMs: Long,
        keyframes: List<VolumeKeyframe>?
    ): Float {
        var gain = baseVolume
        if (!keyframes.isNullOrEmpty()) {
            val sorted = keyframes.sortedBy { it.t }
            gain = when {
                tNorm <= sorted.first().t -> sorted.first().volume
                tNorm >= sorted.last().t -> sorted.last().volume
                else -> {
                    var res = baseVolume
                    for (i in 0 until sorted.lastIndex) {
                        val a = sorted[i]
                        val b = sorted[i + 1]
                        if (tNorm in a.t..b.t) {
                            val u = (tNorm - a.t) / max(1e-4f, b.t - a.t)
                            res = a.volume + (b.volume - a.volume) * u
                            break
                        }
                    }
                    res
                }
            }
        }
        if (fadeInMs > 0L && localMs < fadeInMs) {
            gain *= (localMs.toFloat() / fadeInMs.toFloat()).coerceIn(0f, 1f)
        }
        val rem = clipDurMs - localMs
        if (fadeOutMs > 0L && rem < fadeOutMs) {
            gain *= (rem.toFloat() / fadeOutMs.toFloat()).coerceIn(0f, 1f)
        }
        return max(0f, gain)
    }

    fun analyzeAudioHeadroom(
        voicePcm: PcmBuffer?,
        musicPcm: PcmBuffer?,
        voiceClips: List<AudioClip>,
        musicClips: List<AudioClip>,
        sfxClips: List<SfxClip>,
        sfxMap: Map<String, PcmBuffer>,
        mutes: TrackMuteState,
        ducking: AudioDuckingSettings
    ): AudioHeadroomReport {
        val voiceMax = if (mutes.voice || voicePcm == null) 0f else {
            val clipGain = voiceClips.maxOfOrNull { it.volume * computeNormalizeGain(voicePcm, it.normalize) } ?: 1f
            0.85f * clipGain
        }
        val musicMax = if (mutes.music || musicPcm == null) 0f else {
            val duckCap = if (ducking.enabled) max(ducking.duringNarration, ducking.inPauses) else 1f
            val clipGain = musicClips.maxOfOrNull { it.volume * computeNormalizeGain(musicPcm, it.normalize) } ?: 0.5f
            0.70f * clipGain * duckCap
        }
        val sfxMax = if (mutes.sfx || sfxClips.isEmpty()) 0f else {
            val clipGain = sfxClips.filter { sfxMap.containsKey(it.sfxName) }.maxOfOrNull { it.volume } ?: 0f
            0.80f * clipGain
        }
        val combined = voiceMax + musicMax * 0.7f + sfxMax * 0.7f
        val peakDb = linearToDb(combined)
        val clipping = combined > 0.98f
        val scale = if (clipping) (0.90f / combined).coerceIn(0.45f, 0.95f) else 1f
        return AudioHeadroomReport(
            estimatedPeakLinear = combined,
            estimatedPeakDb = peakDb,
            isClippingRisk = clipping,
            recommendedVoiceScale = scale,
            recommendedMusicScale = scale,
            recommendedSfxScale = scale,
            summary = if (clipping) {
                String.format("Estimated mix peak %.1f dBFS risks clipping.", peakDb)
            } else {
                String.format("Estimated peak %.1f dBFS — clean headroom.", peakDb)
            }
        )
    }

    fun mixMasterPcm(
        masterClockMs: Long,
        voicePcm: PcmBuffer?,
        musicPcm: PcmBuffer?,
        voiceClips: List<AudioClip>,
        musicClips: List<AudioClip>,
        sfxClips: List<SfxClip>,
        cues: List<Cue>,
        sfxMap: Map<String, PcmBuffer>,
        mutes: TrackMuteState,
        ducking: AudioDuckingSettings
    ): PcmBuffer {
        val sr = SAMPLE_RATE
        val totalFrames = max(1, ((masterClockMs * sr) / 1000L).toInt())
        val outL = FloatArray(totalFrames)
        val outR = FloatArray(totalFrames)
        val duckCurve = buildMusicDuckingCurve(masterClockMs, voicePcm, voiceClips, cues, mutes.voice, ducking)

        // 1. Voice track
        if (!mutes.voice && voicePcm != null && voicePcm.frames > 0) {
            for (vc in voiceClips) {
                val clipDurMs = max(1L, vc.endMs - vc.startMs)
                val norm = computeNormalizeGain(voicePcm, vc.normalize)
                val fStart = ((vc.startMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                val fEnd = ((vc.endMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                val srcOffsetFrames = ((vc.offsetMs * sr) / 1000L).toInt().coerceAtLeast(0)
                for (f in fStart until fEnd) {
                    val localFrame = f - fStart
                    val srcIdx = srcOffsetFrames + localFrame
                    if (srcIdx >= voicePcm.frames) break
                    val localMs = (localFrame * 1000L) / sr
                    val tNorm = localMs.toFloat() / clipDurMs.toFloat()
                    val g = evalVolumeAt(tNorm, vc.volume, vc.fadeInMs, vc.fadeOutMs, localMs, clipDurMs, vc.volumeKeyframes) * norm
                    outL[f] += voicePcm.left[srcIdx] * g
                    outR[f] += voicePcm.right[srcIdx] * g
                }
            }
        }

        // 2. Music track
        if (!mutes.music && musicPcm != null && musicPcm.frames > 0) {
            for (mc in musicClips) {
                val clipDurMs = max(1L, mc.endMs - mc.startMs)
                val norm = computeNormalizeGain(musicPcm, mc.normalize)
                val fStart = ((mc.startMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                val fEnd = ((mc.endMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                val srcOffsetFrames = ((mc.offsetMs * sr) / 1000L).toInt().coerceAtLeast(0)
                for (f in fStart until fEnd) {
                    val localFrame = f - fStart
                    val srcIdx = (srcOffsetFrames + localFrame) % musicPcm.frames
                    val localMs = (localFrame * 1000L) / sr
                    val timelineMs = (f * 1000L) / sr
                    val tNorm = localMs.toFloat() / clipDurMs.toFloat()
                    val duckBin = (timelineMs / 25L).toInt().coerceIn(0, duckCurve.lastIndex)
                    val duckG = if (ducking.enabled) duckCurve[duckBin] else 1f
                    val g = evalVolumeAt(tNorm, mc.volume, mc.fadeInMs, mc.fadeOutMs, localMs, clipDurMs, mc.volumeKeyframes) * norm * duckG
                    outL[f] += musicPcm.left[srcIdx] * g
                    outR[f] += musicPcm.right[srcIdx] * g
                }
            }
        }

        // 3. SFX track
        if (!mutes.sfx) {
            for (sc in sfxClips) {
                val pcm = sfxMap[sc.sfxName] ?: continue
                if (pcm.frames == 0) continue
                val rate = sc.playbackRate.coerceIn(0.25f, 4f)
                val clipDurMs = max(1L, sc.endMs - sc.startMs)
                val fStart = ((sc.startMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                val fEnd = ((sc.endMs * sr) / 1000L).toInt().coerceIn(0, totalFrames)
                for (f in fStart until fEnd) {
                    val localFrame = f - fStart
                    val srcFloat = localFrame * rate
                    val srcIdx = if (sc.loop) {
                        srcFloat.toInt() % pcm.frames
                    } else {
                        val idx = srcFloat.toInt()
                        if (idx >= pcm.frames) break
                        idx
                    }
                    val localMs = (localFrame * 1000L) / sr
                    val tNorm = localMs.toFloat() / clipDurMs.toFloat()
                    val g = evalVolumeAt(tNorm, sc.volume, sc.fadeInMs, sc.fadeOutMs, localMs, clipDurMs, sc.volumeKeyframes)
                    outL[f] += pcm.left[srcIdx] * g
                    outR[f] += pcm.right[srcIdx] * g
                }
            }
        }

        // Soft-clip safety limiter
        for (i in 0 until totalFrames) {
            if (abs(outL[i]) > 0.96f) outL[i] = tanh(outL[i])
            if (abs(outR[i]) > 0.96f) outR[i] = tanh(outR[i])
        }

        return PcmBuffer(sr, outL, outR)
    }

    /**
     * Lightweight real-time AudioTrack streamer for synchronized preview playback and SFX auditioning.
     */
    class LiveAudioPlayer {
        private var track: AudioTrack? = null
        @Volatile
        private var playing = false
        private var thread: Thread? = null

        fun playOnce(pcm: PcmBuffer) {
            stop()
            val minBuf = AudioTrack.getMinBufferSize(
                pcm.sampleRate,
                AudioFormat.CHANNEL_OUT_STEREO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val bytes = ShortArray(pcm.frames * 2)
            for (i in 0 until pcm.frames) {
                bytes[i * 2] = (pcm.left[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
                bytes[i * 2 + 1] = (pcm.right[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
            }
            val t = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(pcm.sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                        .build()
                )
                .setBufferSizeInBytes(max(minBuf, bytes.size * 2))
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
            t.write(bytes, 0, bytes.size)
            t.play()
            track = t
        }

        fun startStreamFrom(master: PcmBuffer, startMs: Long) {
            stop()
            if (master.frames == 0) return
            val sr = master.sampleRate
            val startFrame = ((startMs * sr) / 1000L).toInt().coerceIn(0, max(0, master.frames - 1))
            val minBuf = AudioTrack.getMinBufferSize(
                sr,
                AudioFormat.CHANNEL_OUT_STEREO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val t = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sr)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                        .build()
                )
                .setBufferSizeInBytes(max(minBuf, 8192))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            track = t
            playing = true
            t.play()
            thread = Thread {
                val chunkFrames = 1024
                val buf = ShortArray(chunkFrames * 2)
                var pos = startFrame
                while (playing && pos < master.frames) {
                    val count = min(chunkFrames, master.frames - pos)
                    for (i in 0 until count) {
                        buf[i * 2] = (master.left[pos + i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
                        buf[i * 2 + 1] = (master.right[pos + i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
                    }
                    try {
                        t.write(buf, 0, count * 2)
                    } catch (_: Throwable) {
                        break
                    }
                    pos += count
                }
            }.apply {
                isDaemon = true
                start()
            }
        }

        fun stop() {
            playing = false
            try {
                thread?.interrupt()
            } catch (_: Throwable) {
            }
            thread = null
            try {
                track?.pause()
                track?.flush()
                track?.stop()
                track?.release()
            } catch (_: Throwable) {
            }
            track = null
        }
    }
}
