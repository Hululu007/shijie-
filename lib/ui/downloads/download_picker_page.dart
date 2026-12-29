import 'package:flutter/material.dart';

import '../../app_language.dart';
import '../../download_collections.dart';
import '../../episode_download_selection.dart';
import '../../local_store.dart';
import '../../models.dart';
import '../app_scope.dart';
import '../player/episode_grid.dart';
import '../theme/motion.dart';
import '../widgets/focus_ring.dart';
import '../widgets/motion/motion_widgets.dart';
import 'download_actions.dart';

class DownloadPickerPage extends StatefulWidget {
  const DownloadPickerPage({
    super.key,
    required this.store,
    required this.detail,
    this.initialRouteName,
  });
  final LocalStore store;
  final DramaDetail detail;
  final String? initialRouteName;

  @override
  State<DownloadPickerPage> createState() => _DownloadPickerPageState();
}

class _DownloadPickerPageState extends State<DownloadPickerPage> {
  late final EpisodeDownloadSelection _selection;
  Set<int> _downloaded = const {};
  Set<int> _downloading = const {};
  bool _marked = false;
  bool _submitting = false;

  List<Episode> get _episodes => widget.detail.episodes;

  @override
  void initState() {
    super.initState();
    _selection = EpisodeDownloadSelection(
      _episodes,
      routeName: widget.initialRouteName,
      includeVip: widget.store.downloadPreferences.includeVip,
      locked: (index) =>
          _downloaded.contains(index) || _downloading.contains(index),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_marked) return;
    _marked = true;
    _loadMarks();
  }

  Future<void> _loadMarks() async {
    try {
      final jobs = await AppScope.of(context).repository.downloads();
      if (!mounted) return;
      final marks = downloadMarks(jobs, widget.detail.drama.id);
      Set<int> indexes(Set<int> numbers) => {
        for (final (index, episode) in _episodes.indexed)
          if (numbers.contains(episode.number)) index,
      };
      setState(() {
        _downloaded = indexes(marks.downloaded);
        _downloading = indexes(marks.downloading);
        _selection.removeLocked();
      });
    } catch (_) {}
  }

  Future<void> _submit() async {
    if (_submitting) return;
    final indexes = _selection.selectedIndexes;
    if (indexes.isEmpty) return;
    setState(() => _submitting = true);
    final added = await downloadEpisodes(context, widget.store, widget.detail, [
      for (final index in indexes) _episodes[index],
    ]);
    if (!mounted) return;
    if (added) {
      Navigator.pop(context);
    } else {
      setState(() => _submitting = false);
    }
  }

  Widget _selectAllButton() {
    final all = _selection.allSelected;
    return FocusRing(
      radius: 20,
      child: TextButton(
        onPressed: _submitting ? null : () => setState(_selection.toggleAll),
        child: FadeSwitcher(
          duration: Motion.short,
          child: Text(all ? tr('取消全选') : tr('全选'), key: ValueKey(all)),
        ),
      ),
    );
  }

  Widget _submitButton() => FocusRing(
    radius: 20,
    child: FilledButton.icon(
      onPressed: _selection.count == 0 || _submitting ? null : _submit,
      icon: ToggleIconSwitcher(
        child: _submitting
            ? const SizedBox.square(
                key: ValueKey(true),
                dimension: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : const Icon(
                Icons.download_rounded,
                key: ValueKey(false),
                size: 18,
              ),
      ),
      label: AnimatedSize(
        duration: Motion.of(context, Motion.short),
        curve: Motion.standard,
        child: Text(
          _selection.count == 0 ? tr('下载') : tr('下载 {0} 集', [_selection.count]),
        ),
      ),
    ),
  );

  Widget _legend(double inset) {
    final colors = Theme.of(context).colorScheme;
    final style = TextStyle(fontSize: 12, color: colors.onSurfaceVariant);
    Widget mark(IconData icon, String label) => Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 6,
      children: [
        Icon(icon, size: 14, color: colors.onSurfaceVariant),
        Text(label, style: style),
      ],
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(inset, 4, inset, 0),
      child: Wrap(
        spacing: 16,
        runSpacing: 6,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          mark(Icons.check_rounded, tr('已下载')),
          mark(Icons.arrow_downward_rounded, tr('下载中')),
          if (_episodes.any((episode) => episode.vip))
            Text(
              tr('VIP 集可能只包含试看内容'),
              style: style.copyWith(color: colors.tertiary),
            ),
        ],
      ),
    );
  }

  Widget _grid({
    required double inset,
    required double minCellWidth,
    required bool touch,
  }) => EpisodeGrid(
    episodes: _episodes,
    current: -1,
    selection: _selection,
    selectionEnabled: !_submitting,
    downloaded: _downloaded,
    downloading: _downloading,
    minCellWidth: minCellWidth,
    inset: inset,
    touch: touch,
    header: _legend(inset),
    onSelectionChanged: () => setState(() {}),
    onPick: (_) {},
  );

  @override
  Widget build(BuildContext context) {
    final form = AppScope.formFactorOf(context);
    if (form == FormFactor.phone) {
      return Scaffold(
        appBar: AppBar(
          title: Text(tr('下载选集')),
          actions: [_selectAllButton(), const SizedBox(width: 8)],
        ),
        body: SafeArea(
          top: false,
          bottom: false,
          child: _grid(inset: 16, minCellWidth: 60, touch: true),
        ),
        bottomNavigationBar: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: SizedBox(height: 48, child: _submitButton()),
          ),
        ),
      );
    }
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 24, 8),
              child: SizedBox(
                height: 48,
                child: Row(
                  spacing: 8,
                  children: [
                    const BackButton(),
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: Text(
                          tr('下载选集'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),
                    _selectAllButton(),
                    _submitButton(),
                  ],
                ),
              ),
            ),
            Expanded(
              child: _grid(
                inset: 24,
                minCellWidth: 76,
                touch: form != FormFactor.window,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
