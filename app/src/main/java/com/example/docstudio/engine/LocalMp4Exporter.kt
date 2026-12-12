package com.example.docstudio.engine

import android.graphics.Bitmap
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import com.example.docstudio.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.coroutines.coroutineContext
import kotlin.math.max
import kotlin.math.min

object LocalMp4Exporter {

    suspend fun exportMp4(
        outFile: File,
        width: Int,
        height: Int,
        fps: Int,
        masterClockMs: Long,
        clips: List<VideoClip>,
        imagesById: Map<String, ImageAsset>,
        bitmapProvider: (ImageAsset) -> Bitmap?,
        motionClips: List<MotionGraphicClip>,
        cues: List<Cue>,
        voicePcm: PcmBuffer?,
        musicPcm: PcmBuffer?,
        voiceClips: List<AudioClip>,
        musicClips: List<AudioClip>,
        sfxClips: List<SfxClip>,
        sfxMap: Map<String, PcmBuffer>,
        mutes: TrackMuteState,
        ducking: AudioDuckingSettings,
        defaultMotion: String,
        fillFrame: Boolean,
        showSubs: Boolean,
        subtitleStyle: SubtitleStyle,
        onProgress: (Float, String) -> Unit
    ): File = withContext(Dispatchers.Default) {
        // Ensure dimensions are even for H.264 encoders
        val safeW = (width and 1.inv()).coerceIn(320, 1920)
        val safeH = (height and 1.inv()).coerceIn(320, 1920)
        val safeFps = fps.coerceIn(15, 60)

        onProgress(0.02f, "Mixing master audio clock...")
        val mixed = AudioSynthAndMixer.mixMasterPcm(
            masterClockMs = masterClockMs,
            voicePcm = voicePcm,
            musicPcm = musicPcm,
            voiceClips = voiceClips,
            musicClips = musicClips,
            sfxClips = sfxClips,
            cues = cues,
            sfxMap = sfxMap,
            mutes = mutes,
            ducking = ducking
        )
        coroutineContext.ensureActive()

        val tempFile = File(outFile.parentFile, "${outFile.nameWithoutExtension}_tmp.mp4")
        if (tempFile.exists()) tempFile.delete()

        val bitrate = when {
            safeW * safeH > 1280 * 720 -> 10_000_000
            else -> 6_000_000
        }

        val videoFormat = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, safeW, safeH).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
            setInteger(MediaFormat.KEY_FRAME_RATE, safeFps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        }

        val audioFormat = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, mixed.sampleRate, 2).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, 192_000)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        }

        val videoCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        val audioCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        val muxer = MediaMuxer(tempFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

        var muxerStarted = false
        var videoTrackIdx = -1
        var audioTrackIdx = -1
        var videoFormatReady = false
        var audioFormatReady = false

        try {
            videoCodec.configure(videoFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            val inputSurface = videoCodec.createInputSurface()
            videoCodec.start()

            audioCodec.configure(audioFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            audioCodec.start()

            val frameCount = SrtParser.computeFrameCount(masterClockMs, safeFps)
            val effectiveSubs = showSubs && !mutes.subtitles
            val effectiveMotion = if (mutes.graphics) emptyList() else motionClips

            val vInfo = MediaCodec.BufferInfo()
            val aInfo = MediaCodec.BufferInfo()
            var audioSamplePos = 0
            var audioInputDone = false
            var audioOutputDone = false
            var videoOutputDone = false
            var currentFrame = 0

            fun tryStartMuxer() {
                if (!muxerStarted && videoFormatReady && audioFormatReady) {
                    muxer.start()
                    muxerStarted = true
                }
            }

            fun drainAudio(eosWait: Boolean) {
                while (!audioOutputDone) {
                    val outIdx = audioCodec.dequeueOutputBuffer(aInfo, if (eosWait) 5000L else 0L)
                    when {
                        outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                            if (audioTrackIdx < 0) {
                                audioTrackIdx = muxer.addTrack(audioCodec.outputFormat)
                                audioFormatReady = true
                                tryStartMuxer()
                            }
                        }
                        outIdx >= 0 -> {
                            val buf = audioCodec.getOutputBuffer(outIdx)
                            if (buf != null && aInfo.size > 0 && (aInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && muxerStarted) {
                                buf.position(aInfo.offset)
                                buf.limit(aInfo.offset + aInfo.size)
                                muxer.writeSampleData(audioTrackIdx, buf, aInfo)
                            }
                            audioCodec.releaseOutputBuffer(outIdx, false)
                            if ((aInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                                audioOutputDone = true
                                break
                            }
                        }
                        else -> break
                    }
                }
            }

            fun drainVideo(eosWait: Boolean) {
                while (!videoOutputDone) {
                    val outIdx = videoCodec.dequeueOutputBuffer(vInfo, if (eosWait) 5000L else 0L)
                    when {
                        outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                            if (videoTrackIdx < 0) {
                                videoTrackIdx = muxer.addTrack(videoCodec.outputFormat)
                                videoFormatReady = true
                                tryStartMuxer()
                            }
                        }
                        outIdx >= 0 -> {
                            val buf = videoCodec.getOutputBuffer(outIdx)
                            if (buf != null && vInfo.size > 0 && (vInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && muxerStarted) {
                                buf.position(vInfo.offset)
                                buf.limit(vInfo.offset + vInfo.size)
                                muxer.writeSampleData(videoTrackIdx, buf, vInfo)
                            }
                            videoCodec.releaseOutputBuffer(outIdx, false)
                            if ((vInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                                videoOutputDone = true
                                break
                            }
                        }
                        else -> break
                    }
                }
            }

            // Encode audio first until track formats settle cleanly, or interleave
            while (!audioInputDone) {
                coroutineContext.ensureActive()
                val inIdx = audioCodec.dequeueInputBuffer(5000L)
                if (inIdx >= 0) {
                    val inBuf = audioCodec.getInputBuffer(inIdx)!!
                    inBuf.clear()
                    val maxSamples = min(inBuf.remaining() / 4, mixed.frames - audioSamplePos)
                    if (maxSamples <= 0) {
                        audioCodec.queueInputBuffer(
                            inIdx, 0, 0,
                            (audioSamplePos * 1_000_000L) / mixed.sampleRate,
                            MediaCodec.BUFFER_FLAG_END_OF_STREAM
                        )
                        audioInputDone = true
                    } else {
                        val bb = ByteBuffer.allocate(maxSamples * 4).order(ByteOrder.LITTLE_ENDIAN)
                        for (i in 0 until maxSamples) {
                            val idx = audioSamplePos + i
                            bb.putShort((mixed.left[idx].coerceIn(-1f, 1f) * 32767f).toInt().toShort())
                            bb.putShort((mixed.right[idx].coerceIn(-1f, 1f) * 32767f).toInt().toShort())
                        }
                        inBuf.put(bb.array())
                        audioCodec.queueInputBuffer(
                            inIdx, 0, maxSamples * 4,
                            (audioSamplePos * 1_000_000L) / mixed.sampleRate, 0
                        )
                        audioSamplePos += maxSamples
                    }
                }
                drainAudio(false)
                // Also render video frames interleaved once muxer or formats progress
                if (currentFrame < frameCount && (!audioFormatReady || muxerStarted)) {
                    val c = inputSurface.lockCanvas(null)
                    try {
                        val timeMs = ((currentFrame * 1000L) / safeFps)
                        FrameRenderer.drawCanvasFrame(
                            canvas = c,
                            width = safeW.toFloat(),
                            height = safeH.toFloat(),
                            timeMs = timeMs,
                            clips = clips,
                            imagesById = imagesById,
                            bitmapProvider = bitmapProvider,
                            motionClips = effectiveMotion,
                            cues = cues,
                            defaultMotion = defaultMotion,
                            fillFrame = fillFrame,
                            showSubs = effectiveSubs,
                            subtitleStyle = subtitleStyle
                        )
                    } finally {
                        inputSurface.unlockCanvasAndPost(c)
                    }
                    currentFrame++
                    if (currentFrame % 15 == 0) {
                        onProgress(0.08f + 0.85f * (currentFrame.toFloat() / frameCount), "Encoding frame $currentFrame / $frameCount ($safeFps FPS)")
                    }
                    drainVideo(false)
                }
            }

            // Finish remaining audio drain
            drainAudio(true)

            // Finish remaining video frames
            while (currentFrame < frameCount) {
                coroutineContext.ensureActive()
                val c = inputSurface.lockCanvas(null)
                try {
                    val timeMs = ((currentFrame * 1000L) / safeFps)
                    FrameRenderer.drawCanvasFrame(
                        canvas = c,
                        width = safeW.toFloat(),
                        height = safeH.toFloat(),
                        timeMs = timeMs,
                        clips = clips,
                        imagesById = imagesById,
                        bitmapProvider = bitmapProvider,
                        motionClips = effectiveMotion,
                        cues = cues,
                        defaultMotion = defaultMotion,
                        fillFrame = fillFrame,
                        showSubs = effectiveSubs,
                        subtitleStyle = subtitleStyle
                    )
                } finally {
                    inputSurface.unlockCanvasAndPost(c)
                }
                currentFrame++
                if (currentFrame % 15 == 0 || currentFrame == frameCount) {
                    onProgress(0.08f + 0.85f * (currentFrame.toFloat() / frameCount), "Encoding frame $currentFrame / $frameCount ($safeFps FPS)")
                }
                drainVideo(false)
            }

            videoCodec.signalEndOfInputStream()
            drainVideo(true)
            inputSurface.release()

            onProgress(0.97f, "Finalizing MP4...")
            if (muxerStarted) {
                muxer.stop()
            }
            if (outFile.exists()) outFile.delete()
            tempFile.renameTo(outFile)
            onProgress(1f, "Local MP4 ready.")
            outFile
        } finally {
            try { videoCodec.stop(); videoCodec.release() } catch (_: Throwable) {}
            try { audioCodec.stop(); audioCodec.release() } catch (_: Throwable) {}
            try { muxer.release() } catch (_: Throwable) {}
            if (tempFile.exists()) tempFile.delete()
        }
    }
}
