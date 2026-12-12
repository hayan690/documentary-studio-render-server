package com.example.docstudio.ui.sheets

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.docstudio.data.BackupEntity
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioUiState

@Composable
fun MatchAndRenameSheetContent(
    state: StudioUiState,
    onUpdatePrompts: (String) -> Unit,
    onUpdateMatch: (String, Int?, Int?) -> Unit,
    onApplyToTimeline: () -> Unit,
    onExportRenamedZip: () -> Unit
) {
    var filterMode by remember { mutableIntStateOf(0) } // 0 = All, 1 = Needs review, 2 = Confident
    val filtered = remember(state.images, filterMode) {
        state.images.filter { img ->
            val conf = img.conf ?: 0f
            when (filterMode) {
                1 -> conf < 0.8f
                2 -> conf >= 0.8f
                else -> true
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedTextField(
            value = state.promptsText,
            onValueChange = onUpdatePrompts,
            label = { Text("Paste numbered prompts (1. Scene..., 2. Scene...)") },
            maxLines = 4,
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(selected = filterMode == 0, onClick = { filterMode = 0 }, label = { Text("All (${state.images.size})") })
            FilterChip(selected = filterMode == 1, onClick = { filterMode = 1 }, label = { Text("Review") })
            FilterChip(selected = filterMode == 2, onClick = { filterMode = 2 }, label = { Text("Confident") })
        }

        LazyColumn(
            modifier = Modifier.heightIn(max = 220.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            items(filtered, key = { it.id }) { img ->
                var promptDraft by remember(img.id, img.prompt) { mutableStateOf(img.prompt?.toString() ?: "") }
                var cueDraft by remember(img.id, img.cue) { mutableStateOf(img.cue?.toString() ?: "") }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(StudioColors.BgElevated)
                        .border(1.dp, StudioColors.Border, RoundedCornerShape(8.dp))
                        .padding(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text(img.name, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextPrimary, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(img.reason, fontSize = 10.sp, color = StudioColors.TextMuted)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = promptDraft,
                            onValueChange = {
                                promptDraft = it
                                onUpdateMatch(img.id, it.toIntOrNull(), cueDraft.toIntOrNull())
                            },
                            label = { Text("Prompt #") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = cueDraft,
                            onValueChange = {
                                cueDraft = it
                                onUpdateMatch(img.id, promptDraft.toIntOrNull(), it.toIntOrNull())
                            },
                            label = { Text("Cue #") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Button(
                onClick = onApplyToTimeline,
                colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                modifier = Modifier.weight(1f)
            ) {
                Text("Apply to Timeline", fontWeight = FontWeight.Bold, fontSize = 12.sp)
            }
            OutlinedButton(onClick = onExportRenamedZip, modifier = Modifier.weight(1f)) {
                Text("Renamed ZIP", fontSize = 12.sp, color = StudioColors.TextPrimary)
            }
        }
    }
}

@Composable
fun ExportSheetContent(
    state: StudioUiState,
    onStartCloudRender: () -> Unit,
    onRetryCloudJob: (String) -> Unit,
    onDownloadCloudMp4: (String, String) -> Unit,
    onStartLocalExport: () -> Unit,
    onCancelLocalExport: () -> Unit,
    onShareFile: (String) -> Unit
) {
    val cloud = state.cloud
    val local = state.localExport
    val (w, h) = remember(state.style.size) { SrtParser.parseDimensions(state.style.size) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "Format: ${w}x${h} @ ${state.style.fps} FPS · Duration: ${SrtParser.formatTimeShort(state.totalDurationMs)}",
            fontFamily = JetBrainsMono,
            fontSize = 11.sp,
            color = StudioColors.TextMuted
        )

        // Cloud Render Server Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(StudioColors.BgRoot)
                .border(1.dp, StudioColors.Amber.copy(alpha = 0.55f), RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Filled.CloudUpload, contentDescription = null, tint = StudioColors.Amber)
                Column {
                    Text("Cloud Render Server", style = MaterialTheme.typography.titleSmall, color = StudioColors.TextPrimary)
                    Text(cloud.serverUrl, fontSize = 10.sp, color = StudioColors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }

            if (cloud.jobStatus.isNotBlank()) {
                LinearProgressIndicator(
                    progress = { (cloud.progress / 100f).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth(),
                    color = if (cloud.jobStatus == "failed") StudioColors.Danger else StudioColors.Amber
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(cloud.message.ifBlank { cloud.jobStatus }, fontSize = 11.sp, color = StudioColors.TextPrimary, modifier = Modifier.weight(1f))
                    Text(
                        text = buildString {
                            append("${cloud.progress}%")
                            cloud.etaSeconds?.let { append(" · ~${it}s") }
                        },
                        fontFamily = JetBrainsMono,
                        fontSize = 11.sp,
                        color = StudioColors.Amber
                    )
                }
            }

            if (cloud.error.isNotBlank()) {
                Text(cloud.error, fontSize = 11.sp, color = StudioColors.Danger)
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                val activeBusy = cloud.jobStatus == "uploading" || cloud.jobStatus == "queued" || cloud.jobStatus == "rendering"
                Button(
                    onClick = onStartCloudRender,
                    enabled = !activeBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                    modifier = Modifier.weight(1f).testTag("export_cloud_start")
                ) {
                    Text(if (activeBusy) "Rendering..." else "Render on Server", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }

                if (cloud.jobStatus == "done" && cloud.activeJobId.isNotBlank()) {
                    Button(
                        onClick = { onDownloadCloudMp4(cloud.activeJobId, state.projectName) },
                        colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Emerald, contentColor = Color.Black),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Download MP4", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                } else if (cloud.jobStatus == "failed" && cloud.activeJobId.isNotBlank()) {
                    OutlinedButton(onClick = { onRetryCloudJob(cloud.activeJobId) }, modifier = Modifier.weight(1f)) {
                        Text("Retry", color = StudioColors.Amber, fontSize = 12.sp)
                    }
                }
            }

            cloud.localDownloadedPath?.let { path ->
                OutlinedButton(onClick = { onShareFile(path) }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Filled.Share, contentDescription = null, tint = StudioColors.Emerald)
                    Spacer(Modifier.width(6.dp))
                    Text("Share Downloaded MP4", color = StudioColors.Emerald)
                }
            }
        }

        // Local On-Device MP4 Export Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(StudioColors.BgRoot)
                .border(1.dp, StudioColors.Border, RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Filled.PhoneAndroid, contentDescription = null, tint = StudioColors.TextPrimary)
                Column {
                    Text("On-Device Offline MP4 Export", style = MaterialTheme.typography.titleSmall, color = StudioColors.TextPrimary)
                    Text("Renders H.264 + AAC directly on your device", fontSize = 11.sp, color = StudioColors.TextMuted)
                }
            }

            if (local.running || local.progress > 0f) {
                LinearProgressIndicator(
                    progress = { local.progress.coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth(),
                    color = StudioColors.Emerald
                )
                Text(local.message, fontSize = 11.sp, color = StudioColors.TextPrimary)
            }
            if (local.error.isNotBlank()) {
                Text(local.error, fontSize = 11.sp, color = StudioColors.Danger)
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                if (local.running) {
                    OutlinedButton(onClick = onCancelLocalExport, modifier = Modifier.weight(1f)) {
                        Text("Cancel Export", color = StudioColors.Danger)
                    }
                } else {
                    OutlinedButton(
                        onClick = onStartLocalExport,
                        modifier = Modifier.weight(1f).testTag("export_local_start")
                    ) {
                        Text("Create Video Locally", color = StudioColors.TextPrimary)
                    }
                }
                local.outputPath?.let { path ->
                    Button(
                        onClick = { onShareFile(path) },
                        colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Emerald, contentColor = Color.Black),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Share MP4", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
fun ProjectsSheetContent(
    state: StudioUiState,
    onRenameProject: (String) -> Unit,
    onOpenProject: (String) -> Unit,
    onDeleteProject: (String) -> Unit,
    onCreateBackup: (String) -> Unit,
    onRestoreBackup: (BackupEntity) -> Unit,
    onExportArchive: () -> Unit,
    onImportArchive: () -> Unit
) {
    var nameDraft by remember(state.projectId, state.projectName) { mutableStateOf(state.projectName) }
    var snapshotLabel by remember { mutableStateOf("") }
    var tab by remember { mutableIntStateOf(0) } // 0 = Saved Projects, 1 = Version History

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = nameDraft,
                onValueChange = {
                    nameDraft = it
                    onRenameProject(it)
                },
                label = { Text("Project name") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            OutlinedButton(onClick = onExportArchive) { Text("Save .ZIP", fontSize = 11.sp) }
            OutlinedButton(onClick = onImportArchive) { Text("Load .ZIP", fontSize = 11.sp) }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = tab == 0, onClick = { tab = 0 }, label = { Text("Projects (${state.savedProjects.size})") }, modifier = Modifier.weight(1f))
            FilterChip(selected = tab == 1, onClick = { tab = 1 }, label = { Text("Backups (${state.backups.size})") }, modifier = Modifier.weight(1f))
        }

        if (tab == 0) {
            LazyColumn(modifier = Modifier.heightIn(max = 260.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(state.savedProjects, key = { it.id }) { p ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(StudioColors.BgElevated)
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${p.name} ${if (p.id == state.projectId) "(Open)" else ""}", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = StudioColors.TextPrimary)
                            Text("${p.imageCount} images · ${p.cueCount} cues", fontSize = 11.sp, color = StudioColors.TextMuted)
                        }
                        if (p.id != state.projectId) {
                            TextButton(onClick = { onOpenProject(p.id) }) { Text("Open", color = StudioColors.Amber) }
                        }
                        IconButton(onClick = { onDeleteProject(p.id) }) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete", tint = StudioColors.Danger)
                        }
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = snapshotLabel,
                    onValueChange = { snapshotLabel = it },
                    placeholder = { Text("Snapshot note") },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                Button(
                    onClick = {
                        onCreateBackup(snapshotLabel)
                        snapshotLabel = ""
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber)
                ) {
                    Text("Backup")
                }
            }
            LazyColumn(modifier = Modifier.heightIn(max = 220.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(state.backups, key = { it.id }) { b ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(StudioColors.BgElevated)
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(b.label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextPrimary)
                            Text("${b.reason} · ${b.clipCount} clips", fontSize = 10.sp, color = StudioColors.TextMuted)
                        }
                        OutlinedButton(onClick = { onRestoreBackup(b) }) {
                            Text("Restore", fontSize = 11.sp, color = StudioColors.Amber)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SettingsAndCloudHistorySheetContent(
    state: StudioUiState,
    onUpdateCloudConfig: (String, String) -> Unit,
    onTestConnection: () -> Unit,
    onRefreshHistory: () -> Unit,
    onDownloadJob: (String, String) -> Unit,
    onRetryJob: (String) -> Unit,
    onDeleteJob: (String) -> Unit
) {
    val cloud = state.cloud
    var urlDraft by remember(cloud.serverUrl) { mutableStateOf(cloud.serverUrl) }
    var tokenDraft by remember(cloud.authToken) { mutableStateOf(cloud.authToken) }

    LaunchedEffect(Unit) {
        onRefreshHistory()
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("CLOUD RENDER SERVER CONNECTION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        OutlinedTextField(
            value = urlDraft,
            onValueChange = { urlDraft = it; onUpdateCloudConfig(it, tokenDraft) },
            label = { Text("Server URL") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = tokenDraft,
            onValueChange = { tokenDraft = it; onUpdateCloudConfig(urlDraft, it) },
            label = { Text("Optional Access Token (leave empty for cookie session)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(
                onClick = onTestConnection,
                colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber)
            ) {
                Text(if (cloud.checkingHealth) "Testing..." else "Test Connection", fontWeight = FontWeight.Bold)
            }
            if (cloud.healthMessage.isNotBlank()) {
                Text(
                    text = cloud.healthMessage,
                    fontSize = 12.sp,
                    color = if (cloud.healthOk == true) StudioColors.Emerald else StudioColors.Danger
                )
            }
        }

        HorizontalDivider(color = StudioColors.Border)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("SERVER RENDER HISTORY (${cloud.history.size})", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
            TextButton(onClick = onRefreshHistory) { Text("Refresh", color = StudioColors.Amber) }
        }

        if (cloud.history.isEmpty()) {
            Text("No render jobs found for this session.", fontSize = 12.sp, color = StudioColors.TextMuted)
        } else {
            cloud.history.forEach { job ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(StudioColors.BgElevated)
                        .border(1.dp, StudioColors.Border, RoundedCornerShape(8.dp))
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(job.projectTitle, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextPrimary)
                        Text("${job.status.uppercase()} · ${job.width}x${job.height} · ${job.progress}%", fontSize = 10.sp, fontFamily = JetBrainsMono, color = StudioColors.TextMuted)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (job.status == "done") {
                            IconButton(onClick = { onDownloadJob(job.id, job.projectTitle) }) {
                                Icon(Icons.Filled.Download, contentDescription = "Download MP4", tint = StudioColors.Emerald)
                            }
                        } else if (job.status == "failed") {
                            IconButton(onClick = { onRetryJob(job.id) }) {
                                Icon(Icons.Filled.Refresh, contentDescription = "Retry", tint = StudioColors.Amber)
                            }
                        }
                        IconButton(onClick = { onDeleteJob(job.id) }) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete job", tint = StudioColors.Danger)
                        }
                    }
                }
            }
        }
    }
}
