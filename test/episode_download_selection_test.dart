import 'package:duanju_app/episode_download_selection.dart';
import 'package:duanju_app/models.dart';
import 'package:flutter_test/flutter_test.dart';

Episode _episode(String title, int number, {bool vip = false}) =>
    Episode({'title': title, 'currentEpisode': number, 'vip': vip}, number);

void main() {
  final episodes = [
    _episode('线路一 · 第1集', 1),
    _episode('线路二 · 第1集', 1),
    _episode('线路一 · 第2集', 2),
    _episode('线路二 · 第2集', 2),
    _episode('线路二 · 第3集', 3, vip: true),
  ];

  test('默认全选首条线路，切换线路后替换原有勾选', () {
    final selection = EpisodeDownloadSelection(
      episodes,
      includeVip: true,
      locked: (_) => false,
    );
    expect(selection.routeName, '线路一');
    expect(selection.selectedIndexes, [0, 2]);
    expect(selection.allSelected, isTrue);

    selection.toggle(0);
    selection.selectRoute('线路一');
    expect(selection.selectedIndexes, [2]);

    selection.selectRoute('线路二');
    expect(selection.selectedIndexes, [1, 3, 4]);
    expect(selection.count, 3);
    selection.toggleAll();
    expect(selection.selectedIndexes, isEmpty);
    selection.toggleAll();
    expect(selection.selectedIndexes, [1, 3, 4]);
  });

  test('从指定线路开始，跳过已有任务和默认不勾选的 VIP 集', () {
    final locked = <int>{1};
    final selection = EpisodeDownloadSelection(
      episodes,
      routeName: '线路二',
      includeVip: false,
      locked: locked.contains,
    );
    expect(selection.selectedIndexes, [3]);
    expect(selection.allSelected, isTrue);

    selection.toggle(4);
    expect(selection.selectedIndexes, [3, 4]);
    locked.add(3);
    selection.removeLocked();
    expect(selection.selectedIndexes, [4]);
    expect(selection.count, 1);
  });

  test('拖选时跳过交错排列的其他线路分集', () {
    final selection = EpisodeDownloadSelection(
      episodes,
      includeVip: true,
      locked: (_) => false,
    );
    selection.toggleAll();
    selection.selectRange(0, 2, {}, add: true);
    expect(selection.selectedIndexes, [0, 2]);
    expect(selection.count, 2);
  });

  test('没有多条线路时仍全选可下载分集', () {
    final selection = EpisodeDownloadSelection(
      [_episode('第1集', 1), _episode('第2集', 2)],
      includeVip: false,
      locked: (index) => index == 1,
    );
    expect(selection.routeName, isNull);
    expect(selection.selectedIndexes, [0]);
  });
}
