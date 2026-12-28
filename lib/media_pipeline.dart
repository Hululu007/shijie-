import 'dart:async';
import 'dart:math';

import 'package:ffmpeg_kit_flutter_new_min_gpl/ffmpeg_kit.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/ffmpeg_kit_config.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/ffprobe_kit.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/media_information_session.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/return_code.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/session.dart';
import 'package:ffmpeg_kit_flutter_new_min_gpl/session_state.dart';

import 'app_language.dart';
import 'core_bridge.dart';

class MediaProbe {
  MediaProbe(this.raw);
  final Map<String, dynamic> raw;
  List<Map<String, dynamic>> get streams => (raw['streams'] as List? ?? [])
      .whereType<Map>()
      .map((s) => Map<String, dynamic>.from(s))
      .toList();
  Map<String, dynamic> get video =>
      streams.firstWhere((s) => s['codec_type'] == 'video', orElse: () => {});
  double get duration =>
      double.tryParse('${(raw['format'] as Map?)?['duration']}') ?? 0;
  String get videoCodec => video['codec_name'] as String? ?? '';
  String get audioCodec =>
      streams.firstWhere(
            (s) => s['codec_type'] == 'audio',
            orElse: () => {},
          )['codec_name']
          as String? ??
      '';
}

abstract class MediaExecutor {
  Future<MediaProbe> probe(String file);
  Future<void> run(
    List<String> arguments, {
    double duration = 0,
    void Function(double)? progress,
  });
  Future<void> cancel();
}

class FFmpegExecutor implements MediaExecutor {
  Session? _session;
  bool _cancelled = false;

  @override
  Future<MediaProbe> probe(String file) async {
    _cancelled = false;
    final done = Completer<void>();
    final session = await FFprobeKit.getMediaInformationFromCommandArgumentsAsync(
      [
        '-v',
        'error',
        '-hide_banner',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        '-protocol_whitelist',
        'file,crypto,data',
        '-i',
        file,
      ],
      (result) {
        if (!done.isCompleted) done.complete();
      },
    );
    _session = session;
    try {
      await _waitForTerminal(
        session,
        done.future,
        timeout: const Duration(seconds: 45),
      );
      final completed = await _sessionFromHistory(session);
      final data = completed is MediaInformationSession
          ? completed.getMediaInformation()?.getAllProperties()
          : null;
      if (data == null) {
        throw AppFailure(tr('无法读取本地视频信息，请检查文件完整性。'));
      }
      return MediaProbe(Map<String, dynamic>.from(data));
    } on TimeoutException {
      await _cancelAndWait(session);
      throw AppFailure(tr('无法读取本地视频信息，请检查文件完整性。'));
    } finally {
      if (identical(_session, session)) _session = null;
    }
  }

  @override
  Future<void> run(
    List<String> arguments, {
    double duration = 0,
    void Function(double)? progress,
  }) async {
    _cancelled = false;
    final done = Completer<void>();
    final session = await FFmpegKit.executeWithArgumentsAsync(
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-y',
        '-protocol_whitelist',
        'file,crypto,data',
        ...arguments,
      ],
      (result) {
        if (!done.isCompleted) done.complete();
      },
      null,
      (statistics) {
        if (duration > 0) {
          progress?.call((statistics.getTime() / 1000 / duration).clamp(0, 1));
        }
      },
    );
    _session = session;
    try {
      if (_cancelled) await _cancelAndWait(session);
      await _waitForTerminal(
        session,
        done.future,
        timeout: _runTimeout(duration),
      );
      final failure = await _failureOf(session);
      if (failure != null) throw failure;
    } on TimeoutException {
      await _cancelAndWait(session);
      throw AppFailure(tr('本地媒体处理超时，原分集已保留，可重试。'));
    } finally {
      if (_cancelled) await _cancelAndWait(session);
      if (identical(_session, session)) _session = null;
    }
  }

  @override
  Future<void> cancel() async {
    _cancelled = true;
    final session = _session;
    if (session != null) await _cancelAndWait(session);
  }

  Duration _runTimeout(double duration) {
    final seconds = duration.isFinite && duration > 0
        ? (duration * 3 + 300).clamp(900, 21600).round()
        : 3600;
    return Duration(seconds: seconds);
  }

  Future<void> _waitForTerminal(
    Session session,
    Future<void> callback, {
    required Duration timeout,
  }) async {
    await Future.any([callback, _pollUntilTerminal(session)]).timeout(timeout);
  }

  Future<void> _pollUntilTerminal(Session session) async {
    while (true) {
      try {
        final state = await session.getState().timeout(const Duration(seconds: 3));
        if (state == SessionState.completed || state == SessionState.failed) {
          return;
        }
      } catch (_) {}
      await Future<void>.delayed(const Duration(seconds: 1));
    }
  }

  Future<Session> _sessionFromHistory(Session session) async {
    final id = session.getSessionId();
    if (id == null) return session;
    return await FFmpegKitConfig.getSession(id) ?? session;
  }

  Future<AppFailure?> _failureOf(Session session) async {
    try {
      final code = await session.getReturnCode().timeout(
        const Duration(seconds: 3),
      );
      if (ReturnCode.isSuccess(code)) return null;
      return AppFailure(
        _cancelled || ReturnCode.isCancel(code)
            ? tr('已取消本地媒体处理')
            : tr('本地媒体处理失败（{0}），原分集已保留。', [code?.getValue() ?? -1]),
      );
    } catch (_) {
      return AppFailure(tr('无法读取媒体处理结果，原分集已保留。'));
    }
  }

  Future<bool> _cancelAndWait(Session session) async {
    final id = session.getSessionId();
    if (id != null) {
      try {
        await FFmpegKit.cancel(id);
      } catch (_) {}
    }
    try {
      await _pollUntilTerminal(session).timeout(const Duration(seconds: 30));
      return true;
    } on TimeoutException {
      return false;
    }
  }
}

void verifyMediaDuration(MediaProbe probe, double expected) {
  if (probe.videoCodec.isEmpty && probe.audioCodec.isEmpty ||
      !probe.duration.isFinite ||
      probe.duration <= 0 ||
      expected > 0 &&
          (probe.duration - expected).abs() > max(2, expected * .02)) {
    throw AppFailure(tr('生成的文件时长或音视频轨不完整，原分集已保留。'));
  }
}
