import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as path;

import '../../app_device.dart';
import '../../app_language.dart';
import '../../core_bridge.dart';
import '../../download_export.dart';
import '../../download_merge.dart';
import '../../download_overview.dart';
import '../../local_store.dart';
import '../../merge_queue.dart';
import '../../models.dart';
import '../../platform_capabilities.dart';
import '../app_scope.dart';
import '../widgets/focus_ring.dart';
import '../widgets/status_view.dart';
import 'download_actions.dart';

typedef _ExportEntry = ({
  String id,
  String title,
  String subtitle,
  String tag,
  int size,
  bool merged,
  DownloadJob? job,
  MergeTask? task,
});

typedef _SeriesKey = (String source, String id);
typedef _ExportRow = ({
  _ExportEntry entry,
  List<_ExportEntry>? episodes,
  bool nested,
});

class ExportTab extends StatefulWidget {
  const ExportTab({
    super.key,
    required this.store,
    required this.downloads,
    required this.merges,
    required this.query,
    required this.source,
  });

  final LocalStore store;
  final DownloadOverview downloads;
  final MergeQueue merges;
  final String query;
  final String source;

  @override
  State<ExportTab> createState() => _ExportTabState();
}

class _ExportTabState extends State<ExportTab> {
  final _selection = <String>{};
  final _expanded = <_SeriesKey>{};
  var _busy = false;

  static const _extensions = {'.mp4', '.mkv', '.mp3', '.m4a', '.webm'};

  List<_ExportEntry> _entries() {
    final query = widget.query.trim().toLowerCase();
    final out = <_ExportEntry>[];
    bool matches(Drama drama) =>
        (query.isEmpty || drama.title.toLowerCase().contains(query)) &&
        (widget.source.isEmpty || drama.source == widget.source);
    for (final job in widget.downloads.jobs) {
      if (!job.completed || !matches(job.drama)) continue;
      out.add((
        id: 'job:${job.id}',
        title: job.drama.title,
        subtitle: tr('第 {0} 集', [job.episode.number]),
        tag: 'MP4',
        size: job.bytes,
        merged: false,
        job: job,
        task: null,
      ));
    }
    for (final task in widget.merges.tasks) {
      if (task.state != MergeState.done || !matches(task.drama)) continue;
      final file = task.file;
      out.add((
        id: 'merge:${task.id}',
        title: task.drama.title,
        subtitle: task.fileName,
        tag: tr('合并'),
        size: file != null && File(file).existsSync()
            ? File(file).lengthSync()
            : 0,
        merged: true,
        job: null,
        task: task,
      ));
    }
    out.sort((a, b) {
      final title = a.title.compareTo(b.title);
      if (title != 0) return title;
      final numberA = a.job?.episode.number ?? 0;
      final numberB = b.job?.episode.number ?? 0;
      return numberA.compareTo(numberB);
    });
    return out;
  }

  void _toggle(String id) => setState(() {
    if (!_selection.remove(id)) _selection.add(id);
  });

  _SeriesKey? _seriesKey(_ExportEntry entry) {
    final drama = entry.job?.drama;
    return drama == null ? null : (drama.source, drama.id);
  }

  List<_ExportRow> _rows(List<_ExportEntry> entries) {
    final groups = <_SeriesKey, List<_ExportEntry>>{};
    for (final entry in entries) {
      if (_seriesKey(entry) case final key?) {
        (groups[key] ??= []).add(entry);
      }
    }
    final rows = <_ExportRow>[];
    for (final entry in entries) {
      final key = _seriesKey(entry);
      final episodes = groups[key];
      if (key == null || episodes == null || episodes.length == 1) {
        rows.add((entry: entry, episodes: null, nested: false));
      } else if (entry.id == episodes.first.id) {
        rows.add((entry: entry, episodes: episodes, nested: false));
        if (_expanded.contains(key)) {
          for (final episode in episodes) {
            rows.add((entry: episode, episodes: null, nested: true));
          }
        }
      }
    }
    return rows;
  }

  void _toggleEntries(Iterable<String> ids, {required bool allSelected}) {
    setState(() {
      if (allSelected) {
        _selection.removeAll(ids);
      } else {
        _selection.addAll(ids);
      }
    });
  }

  Future<String> _sourcePath(
    _ExportEntry entry,
    AppRepository repository,
  ) async {
    if (entry.merged) {
      final file = entry.task?.file;
      if (file == null || !File(file).existsSync()) {
        throw AppFailure(tr('合并文件已不在本机，无法导出'));
      }
      return file;
    }
    final job = entry.job!;
    final plan = await repository.localPlayback(job.drama, job.episode);
    if (plan == null ||
        !plan.local ||
        plan.decryptionKey.isNotEmpty ||
        !_extensions.contains(path.extension(plan.url).toLowerCase())) {
      throw AppFailure(tr('第 {0} 集还没有处理成 mp4，暂时不能导出', [job.episode.number]));
    }
    return plan.url;
  }

  String _exportName(_ExportEntry entry, String source) {
    if (entry.merged) {
      return path.basename(entry.task?.file ?? entry.task!.fileName);
    }
    final job = entry.job!;
    final base = path.basenameWithoutExtension(
      exportFileName(job.drama.title, job.episode.number, job.drama.episodes),
    );
    return '$base${path.extension(source).toLowerCase()}';
  }

  Future<void> _export(List<_ExportEntry> items) async {
    if (_busy || items.isEmpty) return;
    if (!supportsDownloadExport) {
      showMessage(context, tr('当前设备不支持导出文件到磁盘'));
      return;
    }
    final saveToDirectory = PlatformCapabilities.directoryExport;
    final String? directory;
    if (saveToDirectory) {
      directory = await FilePicker.getDirectoryPath(
        dialogTitle: tr('选择导出文件的保存文件夹'),
      );
      if (directory == null) return;
    } else {
      directory = null;
      if (!await AppDevice.requestVideoExport()) {
        if (!mounted) return;
        showMessage(context, tr('未获得存储权限，无法导出'));
        return;
      }
    }
    if (!mounted) return;
    final repository = AppScope.of(context).repository;
    final navigator = Navigator.of(context, rootNavigator: true);
    final exported = ValueNotifier(0);
    var stopped = false;
    setState(() => _busy = true);
    final dialog = DialogRoute<void>(
      context: context,
      barrierDismissible: false,
      builder: (context) => PopScope(
        canPop: false,
        child: AlertDialog(
          title: Text(
            saveToDirectory ? tr('另存导出文件') : tr('导出到 Movies / Music'),
          ),
          content: ValueListenableBuilder(
            valueListenable: exported,
            builder: (context, count, _) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 16,
              children: [
                Text(tr('已导出 {0} / {1} 个文件', [count, items.length])),
                LinearProgressIndicator(value: count / items.length),
              ],
            ),
          ),
          actions: [
            if (saveToDirectory && items.length > 1)
              TextButton(
                onPressed: () => stopped = true,
                child: Text(tr('停止')),
              ),
          ],
        ),
      ),
    );
    unawaited(navigator.push(dialog));
    final failures = <String>[];
    var succeeded = 0;
    try {
      for (final entry in items) {
        if (stopped || !mounted) break;
        try {
          final source = await _sourcePath(entry, repository);
          final name = _exportName(entry, source);
          if (saveToDirectory) {
            await copyExportFile(source, directory!, name);
          } else {
            await AppDevice.exportVideo(
              source,
              safeFileName(entry.title),
              name,
            );
          }
          exported.value++;
          succeeded++;
        } catch (error) {
          failures.add('$error');
        }
      }
    } finally {
      if (dialog.isActive) navigator.removeRoute(dialog);
      exported.dispose();
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _selection.clear();
    });
    showMessage(
      context,
      failures.isNotEmpty
          ? tr('{0} 个文件未能导出：{1}', [failures.length, failures.first])
          : stopped && succeeded < items.length
          ? tr('已停止，已导出 {0} 个文件', [succeeded])
          : directory != null
          ? tr('已保存到 {0}', [directory])
          : tr('已导出到 Movies / Music'),
    );
  }

  Widget _tile({
    required String title,
    required String subtitle,
    required IconData icon,
    required Checkbox checkbox,
    required VoidCallback onTap,
    required Widget trailing,
  }) {
    final colors = Theme.of(context).colorScheme;
    const borderRadius = BorderRadius.all(Radius.circular(12));
    return Material(
      color: colors.surfaceContainerLow,
      borderRadius: borderRadius,
      child: InkWell(
        onTap: _busy ? null : onTap,
        borderRadius: borderRadius,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          child: Row(
            spacing: 12,
            children: [
              checkbox,
              Icon(icon, color: colors.primary),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 2,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
              trailing,
            ],
          ),
        ),
      ),
    );
  }

  Widget _fileRow(_ExportEntry entry, {required bool nested}) {
    final colors = Theme.of(context).colorScheme;
    final size = formatBytes(entry.size);
    return Padding(
      padding: EdgeInsetsDirectional.only(start: nested ? 20 : 0),
      child: _tile(
        title: nested ? entry.subtitle : entry.title,
        subtitle: nested ? size : '${entry.subtitle} · $size',
        icon: entry.merged ? Icons.merge_rounded : Icons.movie_outlined,
        checkbox: Checkbox(
          value: _selection.contains(entry.id),
          onChanged: _busy ? null : (_) => _toggle(entry.id),
        ),
        onTap: () => _toggle(entry.id),
        trailing: DecoratedBox(
          decoration: BoxDecoration(
            color: colors.surfaceContainerHigh,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            child: Text(
              entry.tag,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: colors.onSurfaceVariant,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _seriesRow(_ExportEntry entry, List<_ExportEntry> episodes) {
    final key = _seriesKey(entry)!;
    final expanded = _expanded.contains(key);
    final ids = episodes.map((episode) => episode.id);
    final selected = ids.where(_selection.contains).length;
    final allSelected = selected == episodes.length;
    final size = formatBytes(
      episodes.fold(0, (total, item) => total + item.size),
    );
    return Semantics(
      expanded: expanded,
      child: _tile(
        title: entry.title,
        subtitle: '${tr('共 {0} 集', [episodes.length])} · $size',
        icon: Icons.video_library_outlined,
        checkbox: Checkbox(
          tristate: true,
          value: allSelected ? true : (selected == 0 ? false : null),
          onChanged: _busy
              ? null
              : (_) => _toggleEntries(ids, allSelected: allSelected),
        ),
        onTap: () => setState(() {
          if (!_expanded.remove(key)) _expanded.add(key);
        }),
        trailing: Tooltip(
          message: expanded ? tr('折叠') : tr('展开'),
          child: Icon(expanded ? Icons.expand_less : Icons.expand_more),
        ),
      ),
    );
  }

  Widget _actions(List<_ExportEntry> entries, double inset) {
    final ids = {for (final entry in entries) entry.id};
    final selected = _selection.intersection(ids);
    final allSelected = selected.length == ids.length && ids.isNotEmpty;
    return SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.fromLTRB(inset, 8, inset, 12),
        child: Row(
          spacing: 8,
          children: [
            Expanded(
              child: Text(
                tr('已选择 {0} 个文件', [selected.length]),
                style: TextStyle(
                  fontSize: 13,
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
            ),
            FocusRing(
              radius: 20,
              child: TextButton(
                onPressed: _busy || ids.isEmpty
                    ? null
                    : () => _toggleEntries(ids, allSelected: allSelected),
                child: Text(allSelected ? tr('取消全选') : tr('全选')),
              ),
            ),
            FocusRing(
              radius: 20,
              child: FilledButton.icon(
                onPressed: _busy || selected.isEmpty
                    ? null
                    : () => _export([
                        for (final entry in entries)
                          if (selected.contains(entry.id)) entry,
                      ]),
                icon: const Icon(Icons.ios_share_rounded, size: 18),
                label: Text(tr('导出选中 ({0})', [selected.length])),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final entries = _entries();
    _selection.retainAll(entries.map((entry) => entry.id));
    if (entries.isEmpty) {
      return StatusView(
        title: tr('没有可导出的文件'),
        message: tr('已下载与合并的视频可以在这里单选或批量导出到设备'),
        icon: Icons.ios_share_rounded,
      );
    }
    final phone = AppScope.formFactorOf(context) == FormFactor.phone;
    final inset = phone ? 16.0 : 24.0;
    final rows = _rows(entries);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: ListView.separated(
            padding: EdgeInsets.fromLTRB(inset, 12, inset, 8),
            itemCount: rows.length,
            separatorBuilder: (_, _) => const SizedBox(height: 6),
            itemBuilder: (context, index) {
              final (:entry, :episodes, :nested) = rows[index];
              return KeyedSubtree(
                key: ValueKey(episodes == null ? entry.id : _seriesKey(entry)),
                child: episodes == null
                    ? _fileRow(entry, nested: nested)
                    : _seriesRow(entry, episodes),
              );
            },
          ),
        ),
        _actions(entries, inset),
      ],
    );
  }
}
