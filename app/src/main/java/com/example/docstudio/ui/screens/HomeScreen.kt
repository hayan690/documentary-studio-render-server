package com.example.docstudio.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioUiState

@Composable
fun HomeScreen(
    state: StudioUiState,
    onImportZip: () -> Unit,
    onNewProject: () -> Unit,
    onContinueEditing: () -> Unit,
    onOpenProject: (String) -> Unit,
    onDeleteProject: (String) -> Unit,
    onOpenBackups: () -> Unit,
    onRestoreCrashRecovery: () -> Unit,
    onDismissCrashRecovery: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(StudioColors.BgRoot)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .widthIn(max = 640.dp)
                .align(Alignment.TopCenter),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Hero Banner Card
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(148.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .border(1.dp, StudioColors.Border, RoundedCornerShape(16.dp))
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.img_studio_hero),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxSize()
                            .alpha(0.45f)
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.verticalGradient(
                                    listOf(
                                        StudioColors.BgRoot.copy(alpha = 0.25f),
                                        StudioColors.BgRoot.copy(alpha = 0.92f)
                                    )
                                )
                            )
                    )
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .padding(16.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(38.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(StudioColors.Amber),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.MovieCreation,
                                    contentDescription = null,
                                    tint = StudioColors.OnAmber
                                )
                            }
                            Column {
                                Text(
                                    text = stringResource(R.string.studio_title),
                                    style = MaterialTheme.typography.headlineSmall,
                                    color = StudioColors.TextPrimary
                                )
                                Text(
                                    text = stringResource(R.string.studio_subtitle),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = StudioColors.TextMuted
                                )
                            }
                        }
                    }
                }
            }

            // Crash Recovery Banner
            state.crashRecoveryBackup?.let { rec ->
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = Color(0xFF2D220E)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, StudioColors.Amber.copy(alpha = 0.6f), RoundedCornerShape(12.dp))
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Filled.WarningAmber, contentDescription = null, tint = StudioColors.Amber)
                                Text(
                                    text = "Unsaved edits checkpoint found (${rec.clipCount} clips)",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = StudioColors.TextPrimary
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = onRestoreCrashRecovery,
                                    colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                                    modifier = Modifier.testTag("restore_crash_recovery_button")
                                ) {
                                    Text("Restore checkpoint")
                                }
                                OutlinedButton(onClick = onDismissCrashRecovery) {
                                    Text("Dismiss", color = StudioColors.TextMuted)
                                }
                            }
                        }
                    }
                }
            }

            // Primary Actions Row: Import ZIP + New Project
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    // Amber Gradient Import ZIP Card
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 128.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(
                                Brush.linearGradient(
                                    listOf(Color(0xFFFFB224), Color(0xFFE58E00))
                                )
                            )
                            .clickable(onClick = onImportZip)
                            .padding(14.dp)
                            .testTag("home_import_zip_card")
                    ) {
                        Column(
                            verticalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxHeight()
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(RoundedCornerShape(9.dp))
                                    .background(Color.Black.copy(alpha = 0.16f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Filled.FolderZip, contentDescription = null, tint = StudioColors.OnAmber)
                            }
                            Spacer(modifier = Modifier.height(12.dp))
                            Column {
                                Text(
                                    text = stringResource(R.string.import_zip_label),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp,
                                    color = StudioColors.OnAmber
                                )
                                Text(
                                    text = stringResource(R.string.import_zip_sub),
                                    fontSize = 11.sp,
                                    lineHeight = 14.sp,
                                    color = StudioColors.OnAmber.copy(alpha = 0.82f)
                                )
                            }
                        }
                    }

                    // New Project Card
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 128.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(StudioColors.BgPanel)
                            .border(1.dp, StudioColors.Border, RoundedCornerShape(14.dp))
                            .clickable(onClick = onNewProject)
                            .padding(14.dp)
                            .testTag("home_new_project_card")
                    ) {
                        Column(
                            verticalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxHeight()
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(RoundedCornerShape(9.dp))
                                    .background(StudioColors.BgElevated),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Filled.Add, contentDescription = null, tint = StudioColors.Amber)
                            }
                            Spacer(modifier = Modifier.height(12.dp))
                            Column {
                                Text(
                                    text = stringResource(R.string.new_project_label),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp,
                                    color = StudioColors.TextPrimary
                                )
                                Text(
                                    text = stringResource(R.string.new_project_sub),
                                    fontSize = 11.sp,
                                    lineHeight = 14.sp,
                                    color = StudioColors.TextMuted
                                )
                            }
                        }
                    }
                }
            }

            // Continue Editing Card
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = StudioColors.BgPanel),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .border(1.dp, StudioColors.Border, RoundedCornerShape(14.dp))
                        .clickable(onClick = onContinueEditing)
                        .testTag("home_continue_card")
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(StudioColors.BgElevated),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = StudioColors.Amber)
                            }
                            Column {
                                Text(
                                    text = stringResource(R.string.continue_editing),
                                    fontSize = 11.sp,
                                    color = StudioColors.Amber,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = state.projectName,
                                    style = MaterialTheme.typography.titleMedium,
                                    color = StudioColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "${state.snapshot.videoClips.size} clips · ${state.snapshot.cues.size} cues · ${SrtParser.formatTimeShort(state.totalDurationMs)}",
                                    fontFamily = JetBrainsMono,
                                    fontSize = 11.sp,
                                    color = StudioColors.TextMuted
                                )
                            }
                        }
                        Icon(
                            imageVector = Icons.Filled.ChevronRight,
                            contentDescription = "Open editor",
                            tint = StudioColors.TextMuted
                        )
                    }
                }
            }

            // Saved Projects Section Header
            item {
                Text(
                    text = stringResource(R.string.saved_projects).uppercase(),
                    style = MaterialTheme.typography.labelMedium,
                    color = StudioColors.TextMuted,
                    modifier = Modifier.padding(top = 6.dp)
                )
            }

            if (state.savedProjects.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(StudioColors.BgPanel)
                            .border(1.dp, StudioColors.Border, RoundedCornerShape(12.dp))
                            .padding(20.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "No saved projects yet. Import a ZIP or add media to auto-save.",
                            style = MaterialTheme.typography.bodySmall,
                            color = StudioColors.TextMuted
                        )
                    }
                }
            } else {
                items(state.savedProjects, key = { it.id }) { proj ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(StudioColors.BgPanel)
                            .border(1.dp, StudioColors.Border, RoundedCornerShape(12.dp))
                            .clickable {
                                onOpenProject(proj.id)
                                onContinueEditing()
                            }
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = proj.name,
                                style = MaterialTheme.typography.titleSmall,
                                color = StudioColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${proj.imageCount} images · ${proj.cueCount} cues",
                                fontFamily = JetBrainsMono,
                                fontSize = 11.sp,
                                color = StudioColors.TextMuted
                            )
                        }
                        IconButton(
                            onClick = { onDeleteProject(proj.id) },
                            modifier = Modifier.minimumInteractiveComponentSize()
                        ) {
                            Icon(
                                imageVector = Icons.Filled.DeleteOutline,
                                contentDescription = "Delete ${proj.name}",
                                tint = StudioColors.TextMuted
                            )
                        }
                    }
                }
            }

            // Backups & Archive Trigger
            item {
                OutlinedButton(
                    onClick = onOpenBackups,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .testTag("home_backups_button"),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Filled.History, contentDescription = null, tint = StudioColors.Amber)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = stringResource(R.string.backups_and_archive),
                        color = StudioColors.TextPrimary
                    )
                }
            }
        }
    }
}
