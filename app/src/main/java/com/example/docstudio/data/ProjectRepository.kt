package com.example.docstudio.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import androidx.room.*
import com.example.docstudio.engine.AudioSynthAndMixer
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.engine.TimelineActions
import com.example.docstudio.model.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.*
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

@Entity(tableName = "projects")
data class ProjectEntity(
    @PrimaryKey val id: String,
    val name: String,
    val sample: Boolean,
    val payloadJson: String,
    val imageCount: Int,
    val cueCount: Int,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(tableName = "backups")
data class BackupEntity(
    @PrimaryKey val id: String,
    val projectId: String,
    val label: String,
    val reason: String, // auto | manual | crash-recovery
    val payloadJson: String,
    val clipCount: Int,
    val createdAt: Long
)

@Dao
interface StudioDao {
    @Query("SELECT * FROM projects ORDER BY updatedAt DESC")
    fun observeProjects(): Flow<List<ProjectEntity>>

    @Query("SELECT * FROM projects WHERE id = :id LIMIT 1")
    suspend fun getProject(id: String): ProjectEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertProject(entity: ProjectEntity)

    @Query("DELETE FROM projects WHERE id = :id")
    suspend fun deleteProject(id: String)

    @Query("SELECT * FROM backups WHERE projectId = :projectId ORDER BY createdAt DESC")
    fun observeBackups(projectId: String): Flow<List<BackupEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertBackup(entity: BackupEntity)

    @Query("DELETE FROM backups WHERE projectId = :projectId")
    suspend fun deleteBackupsForProject(projectId: String)

    @Query("SELECT * FROM backups WHERE projectId = :projectId AND reason = 'auto' ORDER BY createdAt DESC")
    suspend fun getAutoBackups(projectId: String): List<BackupEntity>

    @Query("DELETE FROM backups WHERE id = :id")
    suspend fun deleteBackupById(id: String)
}

@Database(entities = [ProjectEntity::class, BackupEntity::class], version = 1, exportSchema = false)
abstract class StudioDatabase : RoomDatabase() {
    abstract fun studioDao(): StudioDao

    companion object {
        @Volatile
        private var INSTANCE: StudioDatabase? = null

        fun get(context: Context): StudioDatabase = INSTANCE ?: synchronized(this) {
            INSTANCE ?: Room.databaseBuilder(
                context.applicationContext,
                StudioDatabase::class.java,
                "docstudio.db"
            ).build().also { INSTANCE = it }
        }
    }
}

@Serializable
data class PersistedProjectPayload(
    val id: String,
    val name: String,
    val sample: Boolean = false,
    val promptsText: String = "",
    val style: ProjectStyle = ProjectStyle(),
    val timeline: TimelineSnapshot = TimelineSnapshot(),
    val images: List<ImageAsset> = emptyList(),
    val voice: AudioAsset? = null,
    val music: AudioAsset? = null,
    val customSfxFiles: Map<String, String> = emptyMap(),
    val sfxMetadata: Map<String, SfxMetadata> = emptyMap()
)

data class ImportedZipMedia(
    val images: List<ImageAsset>,
    val cues: List<Cue>,
    val promptsText: String,
    val audioFiles: List<AudioAsset>,
    val selectedVoiceIdx: Int,
    val selectedMusicIdx: Int,
    val notes: List<String>,
    val report: ImportReportData
)

class ProjectRepository(private val context: Context) {
    private val dao = StudioDatabase.get(context).studioDao()
    private val prefs = context.getSharedPreferences("docstudio_session", Context.MODE_PRIVATE)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    val projectsFlow: Flow<List<ProjectEntity>> = dao.observeProjects()

    fun backupsFlow(projectId: String): Flow<List<BackupEntity>> = dao.observeBackups(projectId)

    fun projectDir(projectId: String): File =
        File(context.filesDir, "projects/$projectId").apply { mkdirs() }

    suspend fun saveProject(payload: PersistedProjectPayload) = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val existing = dao.getProject(payload.id)
        val serialized = json.encodeToString(payload)
        dao.upsertProject(
            ProjectEntity(
                id = payload.id,
                name = payload.name,
                sample = payload.sample,
                payloadJson = serialized,
                imageCount = payload.images.size,
                cueCount = payload.timeline.cues.size,
                createdAt = existing?.createdAt ?: now,
                updatedAt = now
            )
        )
        prefs.edit().putString("active_project_id", payload.id).apply()
    }

    suspend fun loadProject(projectId: String): PersistedProjectPayload? = withContext(Dispatchers.IO) {
        val row = dao.getProject(projectId) ?: return@withContext null
        runCatching { json.decodeFromString<PersistedProjectPayload>(row.payloadJson) }.getOrNull()
    }

    suspend fun deleteProject(projectId: String) = withContext(Dispatchers.IO) {
        dao.deleteProject(projectId)
        dao.deleteBackupsForProject(projectId)
        File(context.filesDir, "projects/$projectId").deleteRecursively()
    }

    suspend fun saveBackup(
        projectId: String,
        label: String,
        reason: String,
        payload: PersistedProjectPayload
    ) = withContext(Dispatchers.IO) {
        val id = if (reason == "crash-recovery") {
            "recovery_$projectId"
        } else {
            "bak_${System.currentTimeMillis()}_${(100..999).random()}"
        }
        dao.upsertBackup(
            BackupEntity(
                id = id,
                projectId = projectId,
                label = label,
                reason = reason,
                payloadJson = json.encodeToString(payload),
                clipCount = payload.timeline.videoClips.size,
                createdAt = System.currentTimeMillis()
            )
        )
        if (reason == "auto") {
            val autos = dao.getAutoBackups(projectId)
            for (old in autos.drop(12)) {
                dao.deleteBackupById(old.id)
            }
        }
    }

    fun decodeBackupPayload(entity: BackupEntity): PersistedProjectPayload? =
        runCatching { json.decodeFromString<PersistedProjectPayload>(entity.payloadJson) }.getOrNull()

    fun getLastActiveProjectId(): String? = prefs.getString("active_project_id", null)

    fun setSessionDirty(dirty: Boolean) {
        prefs.edit().putBoolean("session_dirty", dirty).apply()
    }

    fun isSessionDirty(): Boolean = prefs.getBoolean("session_dirty", false)

    fun getDisplayName(uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) return c.getString(idx) ?: "file"
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    }

    suspend fun importImageUri(projectId: String, uri: Uri, index: Int): ImageAsset? = withContext(Dispatchers.IO) {
        val name = getDisplayName(uri)
        val safeName = "${System.currentTimeMillis()}_${index}_${name.replace(Regex("[^\\w.\\-]"), "_")}"
        val dir = File(projectDir(projectId), "images").apply { mkdirs() }
        val dest = File(dir, safeName)
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { out -> input.copyTo(out) }
        } ?: return@withContext null

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(dest.absolutePath, bounds)
        val thumbFile = createThumbnail(dest, File(dir, "thumb_$safeName.jpg"))
        ImageAsset(
            id = TimelineActions.nextClipId("img"),
            name = name,
            filePath = dest.absolutePath,
            thumbPath = thumbFile.absolutePath,
            width = bounds.outWidth.coerceAtLeast(1),
            height = bounds.outHeight.coerceAtLeast(1)
        )
    }

    suspend fun importAudioUri(projectId: String, uri: Uri, rolePrefix: String): AudioAsset? = withContext(Dispatchers.IO) {
        val name = getDisplayName(uri)
        val safeName = "${rolePrefix}_${System.currentTimeMillis()}_${name.replace(Regex("[^\\w.\\-]"), "_")}"
        val dir = File(projectDir(projectId), "audio").apply { mkdirs() }
        val dest = File(dir, safeName)
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(dest).use { out -> input.copyTo(out) }
        } ?: return@withContext null

        val pcm = AudioSynthAndMixer.decodeAudioFile(dest)
        val peaks = AudioSynthAndMixer.computePeaks(pcm, 160)
        AudioAsset(
            id = TimelineActions.nextClipId("aud"),
            name = name,
            filePath = dest.absolutePath,
            durationMs = pcm.durationMs,
            sampleRate = pcm.sampleRate,
            peaks = peaks
        )
    }

    suspend fun importTextUri(uri: Uri): String = withContext(Dispatchers.IO) {
        context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() } ?: ""
    }

    suspend fun createBuiltInMusicAsset(projectId: String, musicId: String, label: String): AudioAsset = withContext(Dispatchers.IO) {
        val dir = File(projectDir(projectId), "audio").apply { mkdirs() }
        val dest = File(dir, "builtin_${musicId}.wav")
        val pcm = AudioSynthAndMixer.synthesizeBuiltInMusic(musicId, durationSec = 16)
        FileOutputStream(dest).use { it.write(AudioSynthAndMixer.encodeWavBytes(pcm)) }
        AudioAsset(
            id = TimelineActions.nextClipId("mus_builtin"),
            name = "$label (Built-in)",
            filePath = dest.absolutePath,
            durationMs = pcm.durationMs,
            sampleRate = pcm.sampleRate,
            builtInMusicId = musicId,
            peaks = AudioSynthAndMixer.computePeaks(pcm, 160)
        )
    }

    suspend fun importMediaBundleZip(projectId: String, uri: Uri): ImportedZipMedia = withContext(Dispatchers.IO) {
        val dir = projectDir(projectId)
        val imgDir = File(dir, "images").apply { mkdirs() }
        val audDir = File(dir, "audio").apply { mkdirs() }

        val rawImages = mutableListOf<Pair<String, File>>()
        val srts = mutableListOf<Pair<String, String>>()
        val texts = mutableListOf<Pair<String, String>>()
        val rawAudios = mutableListOf<Pair<String, File>>()
        val notes = mutableListOf<String>()

        context.contentResolver.openInputStream(uri)?.use { rawIn ->
            ZipInputStream(BufferedInputStream(rawIn)).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    if (entry.isDirectory || entry.name.startsWith("__MACOSX") || entry.name.substringAfterLast('/').startsWith(".")) {
                        continue
                    }
                    val baseName = entry.name.substringAfterLast('/')
                    val ext = baseName.substringAfterLast('.', "").lowercase()
                    when (ext) {
                        "png", "jpg", "jpeg", "webp", "bmp" -> {
                            val safe = "${System.currentTimeMillis()}_${rawImages.size}_${baseName.replace(Regex("[^\\w.\\-]"), "_")}"
                            val dest = File(imgDir, safe)
                            FileOutputStream(dest).use { zis.copyTo(it) }
                            rawImages.add(baseName to dest)
                        }
                        "mp3", "wav", "m4a", "aac", "ogg", "flac" -> {
                            val safe = "${System.currentTimeMillis()}_${rawAudios.size}_${baseName.replace(Regex("[^\\w.\\-]"), "_")}"
                            val dest = File(audDir, safe)
                            FileOutputStream(dest).use { zis.copyTo(it) }
                            rawAudios.add(baseName to dest)
                        }
                        "srt", "vtt" -> {
                            val txt = zis.readBytes().toString(Charsets.UTF_8)
                            srts.add(baseName to txt)
                        }
                        "txt", "md" -> {
                            val txt = zis.readBytes().toString(Charsets.UTF_8)
                            texts.add(baseName to txt)
                        }
                        else -> notes.add("$baseName: skipped unsupported .$ext file")
                    }
                }
            }
        }

        rawImages.sortWith { a, b -> SrtParser.naturalCompare(a.first, b.first) }
        val images = rawImages.map { (name, file) ->
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            val thumb = createThumbnail(file, File(imgDir, "thumb_${file.nameWithoutExtension}.jpg"))
            ImageAsset(
                id = TimelineActions.nextClipId("img"),
                name = name,
                filePath = file.absolutePath,
                thumbPath = thumb.absolutePath,
                width = bounds.outWidth.coerceAtLeast(1),
                height = bounds.outHeight.coerceAtLeast(1)
            )
        }

        val audioAssets = rawAudios.map { (name, file) ->
            val pcm = AudioSynthAndMixer.decodeAudioFile(file)
            AudioAsset(
                id = TimelineActions.nextClipId("aud"),
                name = name,
                filePath = file.absolutePath,
                durationMs = pcm.durationMs,
                sampleRate = pcm.sampleRate,
                peaks = AudioSynthAndMixer.computePeaks(pcm, 160)
            )
        }

        // Heuristic voice vs music detection from filenames
        var voiceIdx = audioAssets.indexOfFirst {
            it.name.contains("voice", true) || it.name.contains("narr", true) || it.name.contains("vo", true)
        }
        var musicIdx = audioAssets.indexOfFirst {
            it.name.contains("music", true) || it.name.contains("bgm", true) || it.name.contains("bg", true) || it.name.contains("track", true)
        }
        if (voiceIdx < 0 && audioAssets.isNotEmpty()) {
            voiceIdx = if (musicIdx == 0 && audioAssets.size > 1) 1 else if (musicIdx != 0) 0 else -1
        }
        if (musicIdx < 0 && audioAssets.size > 1) {
            musicIdx = audioAssets.indices.firstOrNull { it != voiceIdx } ?: -1
        }

        val cues = if (srts.isNotEmpty()) SrtParser.parseSrt(srts[0].second) else emptyList()
        val prompts = if (texts.isNotEmpty()) texts[0].second else ""

        val report = ImportReportData(
            picsCount = images.size,
            audNames = audioAssets.map { it.name },
            srtNames = srts.map { it.first },
            textNames = texts.map { it.first },
            selectedAudioIdx = voiceIdx,
            selectedMusicIdx = musicIdx,
            selectedSrtIdx = if (srts.isNotEmpty()) 0 else -1,
            selectedTextIdx = if (texts.isNotEmpty()) 0 else -1,
            notes = notes
        )

        ImportedZipMedia(
            images = images,
            cues = cues,
            promptsText = prompts,
            audioFiles = audioAssets,
            selectedVoiceIdx = voiceIdx,
            selectedMusicIdx = musicIdx,
            notes = notes,
            report = report
        )
    }

    suspend fun exportProjectArchive(payload: PersistedProjectPayload, outUri: Uri) = withContext(Dispatchers.IO) {
        context.contentResolver.openOutputStream(outUri)?.use { rawOut ->
            ZipOutputStream(BufferedOutputStream(rawOut)).use { zos ->
                // Write images
                val rewrittenImgs = payload.images.mapIndexed { idx, img ->
                    val f = File(img.filePath)
                    if (f.exists()) {
                        val arcPath = "media/images/${String.format("%04d", idx + 1)}_${img.name.replace(Regex("[^\\w.\\-]"), "_")}"
                        zos.putNextEntry(ZipEntry(arcPath))
                        f.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                        img.copy(filePath = arcPath, thumbPath = "")
                    } else img
                }
                val rewrittenVoice = payload.voice?.let { v ->
                    val f = File(v.filePath)
                    if (f.exists()) {
                        val arcPath = "media/voice/${v.name.replace(Regex("[^\\w.\\-]"), "_")}"
                        zos.putNextEntry(ZipEntry(arcPath))
                        f.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                        v.copy(filePath = arcPath)
                    } else v
                }
                val rewrittenMusic = payload.music?.let { m ->
                    val f = File(m.filePath)
                    if (f.exists()) {
                        val arcPath = "media/music/${m.name.replace(Regex("[^\\w.\\-]"), "_")}"
                        zos.putNextEntry(ZipEntry(arcPath))
                        f.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                        m.copy(filePath = arcPath)
                    } else m
                }
                val rewrittenPayload = payload.copy(
                    images = rewrittenImgs,
                    voice = rewrittenVoice,
                    music = rewrittenMusic
                )
                zos.putNextEntry(ZipEntry("project.json"))
                zos.write(json.encodeToString(rewrittenPayload).toByteArray(Charsets.UTF_8))
                zos.closeEntry()
            }
        }
    }

    suspend fun importProjectArchive(uri: Uri): PersistedProjectPayload = withContext(Dispatchers.IO) {
        val newId = "proj_${System.currentTimeMillis()}"
        val dir = projectDir(newId)
        val filesMap = mutableMapOf<String, ByteArray>()
        context.contentResolver.openInputStream(uri)?.use { rawIn ->
            ZipInputStream(BufferedInputStream(rawIn)).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    if (!entry.isDirectory) {
                        filesMap[entry.name] = zis.readBytes()
                    }
                }
            }
        }
        val manifestBytes = filesMap["project.json"]
            ?: throw IllegalStateException("Not a valid project archive (missing project.json).")
        val decoded = json.decodeFromString<PersistedProjectPayload>(manifestBytes.toString(Charsets.UTF_8))

        val imgDir = File(dir, "images").apply { mkdirs() }
        val audDir = File(dir, "audio").apply { mkdirs() }

        val hydratedImgs = decoded.images.mapIndexed { idx, img ->
            val bytes = filesMap[img.filePath]
            if (bytes != null) {
                val dest = File(imgDir, "${idx}_${img.name.replace(Regex("[^\\w.\\-]"), "_")}")
                dest.writeBytes(bytes)
                val thumb = createThumbnail(dest, File(imgDir, "thumb_${dest.nameWithoutExtension}.jpg"))
                img.copy(filePath = dest.absolutePath, thumbPath = thumb.absolutePath)
            } else img
        }
        val hydratedVoice = decoded.voice?.let { v ->
            val bytes = filesMap[v.filePath]
            if (bytes != null) {
                val dest = File(audDir, "voice_${v.name.replace(Regex("[^\\w.\\-]"), "_")}")
                dest.writeBytes(bytes)
                v.copy(filePath = dest.absolutePath)
            } else v
        }
        val hydratedMusic = decoded.music?.let { m ->
            val bytes = filesMap[m.filePath]
            if (bytes != null) {
                val dest = File(audDir, "music_${m.name.replace(Regex("[^\\w.\\-]"), "_")}")
                dest.writeBytes(bytes)
                m.copy(filePath = dest.absolutePath)
            } else m
        }

        decoded.copy(
            id = newId,
            sample = false,
            images = hydratedImgs,
            voice = hydratedVoice,
            music = hydratedMusic
        )
    }

    suspend fun exportRenamedImagesZip(
        images: List<ImageAsset>,
        cues: List<Cue>,
        outUri: Uri
    ) = withContext(Dispatchers.IO) {
        val csv = StringBuilder("order,original_name,renamed_name,prompt_number,cue_number,confidence,reason\n")
        context.contentResolver.openOutputStream(outUri)?.use { rawOut ->
            ZipOutputStream(BufferedOutputStream(rawOut)).use { zos ->
                images.forEachIndexed { idx, img ->
                    val renamed = SrtParser.computeRenamedFilename(img, idx, cues)
                    csv.append(
                        listOf(
                            (idx + 1).toString(),
                            SrtParser.escapeCsvCell(img.name),
                            SrtParser.escapeCsvCell(renamed),
                            img.prompt?.toString() ?: "",
                            img.cue?.toString() ?: "",
                            img.conf?.let { String.format("%.2f", it) } ?: "",
                            SrtParser.escapeCsvCell(img.reason)
                        ).joinToString(",")
                    ).append("\n")

                    val f = File(img.filePath)
                    if (f.exists()) {
                        zos.putNextEntry(ZipEntry(renamed))
                        f.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                    }
                }
                zos.putNextEntry(ZipEntry("match-report.csv"))
                zos.write(csv.toString().toByteArray(Charsets.UTF_8))
                zos.closeEntry()
            }
        }
    }

    private fun createThumbnail(src: File, dst: File): File {
        return try {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(src.absolutePath, opts)
            var sampleSize = 1
            val target = 320
            while (opts.outWidth / sampleSize > target * 2 || opts.outHeight / sampleSize > target * 2) {
                sampleSize *= 2
            }
            val decOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val bmp = BitmapFactory.decodeFile(src.absolutePath, decOpts) ?: return src
            FileOutputStream(dst).use { bmp.compress(Bitmap.CompressFormat.JPEG, 82, it) }
            bmp.recycle()
            dst
        } catch (_: Throwable) {
            src
        }
    }
}
