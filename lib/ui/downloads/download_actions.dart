import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../app_device.dart';
import '../../app_language.dart';
import '../../core_bridge.dart';
import '../../download_collections.dart';
import '../../download_export.dart';
import '../../download_merge.dart';
import '../../download_overview.dart';
import '../../local_store.dart';
import '../../models.dart';
import '../../platform_capabilities.dart';
import '../app_scope.dart';
import '../widgets/focus_ring.dart';

String formatBytes(int bytes) => bytes >= 1 << 30
    ? '${(bytes / (1 << 30)).toStringAsFixed(1)} GB'
    : bytes >= 1 << 20
    ? '${(bytes / (1 << 20)).toStringAsFixed(1)} MB'
    : '${(bytes / 1024).round()} KB';

void showMessage(BuildContext context, String text) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

Future<({String? directory})?> chooseDownloadExportTarget() async {
  if (PlatformCapabilities.directoryExport) {
    final directory = await FilePicker.getDirectoryPath(
      dialogTitle: tr('选择 MP4 保存文件夹'),
    );
    return directory == null ? null : (directory: directory);
  }
  if (!await AppDevice.requestVideoExport()) {
    throw AppFailure(tr('未获得存储权限，无法导出'));
  }
  return (directory: null);
}

Future<({int succeeded, bool delete})?> exportDownloadedEpisodes(
  BuildContext context,
  DownloadOverview downloads,
  List<DownloadJob> jobs,
) async {
  if (jobs.isEmpty || !supportsDownloadExport || !downloads.available) {
    return null;
  }
  final navigator = Navigator.of(context, rootNavigator: true);
  final store = downloads.store;
  final profileEpoch = store.profileEpoch;
  final saveToDirectory = PlatformCapabilities.directoryExport;
  bool canExport() => downloads.available && profileEpoch == store.profileEpoch;

  try {
    final destination = await chooseDownloadExportTarget();
    if (destination == null || !context.mounted || !canExport()) return null;
    final directory = destination.directory;
    final delete = !saveToDirectory && store.deleteAfterManualExport;
    final exported = ValueNotifier(0);
    var stopped = false;
    final dialog = DialogRoute<void>(
      context: context,
      barrierDismissible: false,
      builder: (context) => PopScope(
        canPop: false,
        child: AlertDialog(
          title: Text(saveToDirectory ? tr('另存 MP4') : tr('导出到 Movies')),
          content: ValueListenableBuilder(
            valueListenable: exported,
            builder: (context, count, _) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 16,
              children: [
                Text(tr('已导出 {0} / {1} 集', [count, jobs.length])),
                LinearProgressIndicator(value: count / jobs.length),
              ],
            ),
          ),
          actions: [
            if (saveToDirectory && jobs.length > 1)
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
      for (final job in jobs) {
        if (stopped || !context.mounted || !canExport()) break;
        try {
          await exportDownload(
            downloads.repository,
            job,
            delete: delete,
            directory: directory,
          );
          succeeded++;
          exported.value = succeeded;
        } catch (error) {
          failures.add('$error');
        }
      }
    } finally {
      if (dialog.isActive) navigator.removeRoute(dialog);
      exported.dispose();
    }
    await downloads.refresh();
    if (!context.mounted || !canExport()) return null;
    final title = jobs.first.drama.title;
    showMessage(
      context,
      failures.isNotEmpty
          ? tr('{0} 集未能导出：{1}', [failures.length, failures.first])
          : stopped && succeeded < jobs.length
          ? tr('已停止，已导出 {0} 集', [succeeded])
          : directory != null
          ? tr('已保存到 {0}', [directory])
          : jobs.every((job) => job.drama.title == title)
          ? tr('已导出到 Movies/{0}', [safeFileName(title)])
          : tr('已导出到 Movies'),
    );
    return (succeeded: succeeded, delete: delete);
  } catch (error) {
    if (context.mounted && canExport()) showMessage(context, '$error');
    return null;
  }
}

Future<bool> downloadEpisodes(
  BuildContext context,
  LocalStore store,
  DramaDetail detail,
  List<Episode> episodes,
) async {
  if (episodes.isEmpty) return false;
  final messenger = ScaffoldMessenger.of(context);
  try {
    final added = await enqueueEpisodes(
      AppScope.of(context).repository,
      store,
      detail,
      episodes,
    );
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          added == 0 ? tr('所选剧集已在下载列表中') : tr('已加入下载 {0} 集', [added]),
        ),
      ),
    );
    return true;
  } catch (error) {
    messenger.showSnackBar(SnackBar(content: Text(error.toString())));
    return false;
  }
}

Future<bool> confirmRemoval(
  BuildContext context, {
  required String title,
  required String message,
  required String action,
}) async {
  final colors = Theme.of(context).colorScheme;
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        FocusRing(
          radius: 20,
          child: TextButton(
            autofocus: true,
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('保留')),
          ),
        ),
        FocusRing(
          radius: 20,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: colors.error,
              foregroundColor: colors.onError,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: Text(action),
          ),
        ),
      ],
    ),
  );
  return confirmed == true;
}

Future<bool> removeDownloads(
  BuildContext context,
  List<String> ids, {
  required String done,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final result = await controlDownloadJobs(
    AppScope.of(context).repository,
    'remove',
    ids,
  );
  messenger.showSnackBar(
    SnackBar(
      content: Text(
        result.failures.isEmpty
            ? done
            : tr('{0} 集未能删除：{1}', [
                result.failures.length,
                result.failures.values.first,
              ]),
      ),
    ),
  );
  return result.failures.isEmpty;
}

class SourceTag extends StatelessWidget {
  const SourceTag(this.source, {super.key});
  final String source;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: colors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        SourceSite.byId(source).name,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.3,
          color: colors.onSurfaceVariant,
        ),
      ),
    );
  }
}
