// Renders the pictures in the README from the real screens and a running API.
// Not part of the test run. With the API up and an account that has one
// investigated project:
//
//   SHOT_EMAIL=... SHOT_PASSWORD=... SHOT_PROJECT=... \
//     flutter test tool/screenshots_test.dart --update-goldens
import 'dart:convert';
import 'dart:io';

import 'package:architecture_autopsy/app.dart';
import 'package:architecture_autopsy/core/api_status.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A widget test cannot wait on a socket, so each request is one `curl`.
Future<http.Response> forward(http.Request request) async {
  final result = Process.runSync('curl', [
    '-s',
    '-X',
    request.method,
    for (final MapEntry(:key, :value) in request.headers.entries) ...[
      '-H',
      '$key: $value',
    ],
    if (request.body.isNotEmpty) ...['--data-binary', request.body],
    '-w',
    '\n%{http_code}',
    '${request.url}',
  ], stdoutEncoding: utf8);
  final out = result.stdout as String;
  final at = out.lastIndexOf('\n');
  return http.Response.bytes(
    utf8.encode(out.substring(0, at)),
    int.parse(out.substring(at + 1)),
    headers: {'content-type': 'application/json; charset=utf-8'},
  );
}

/// The test renderer has no system fonts. Text uses one that also has arrows,
/// under both the theme's family and the painter's unnamed default.
Future<void> loadFonts() async {
  Future<ByteData> read(String path) async =>
      ByteData.sublistView(await File(path).readAsBytes());
  final text =
      Platform.environment['SHOT_FONT'] ?? 'C:/Windows/Fonts/segoeui.ttf';
  for (final family in ['Roboto', 'FlutterTest']) {
    await (FontLoader(family)..addFont(read(text))).load();
  }
  await (FontLoader('MaterialIcons')..addFont(
        read(
          '${Platform.environment['FLUTTER_ROOT']}'
          '/bin/cache/artifacts/material_fonts/materialicons-regular.otf',
        ),
      ))
      .load();
}

void main() {
  testWidgets('takes the README pictures', (tester) async {
    final env = Platform.environment;
    await tester.runAsync(loadFonts);
    debugDisableShadows = false;
    WidgetsApp.debugAllowBannerOverride = false;
    tester.view.devicePixelRatio = 1.5;
    tester.view.physicalSize = const Size(1500, 1200);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [httpClientProvider.overrideWithValue(MockClient(forward))],
        child: const AutopsyApp(),
      ),
    );
    await tester.pumpAndSettle();

    Future<void> tap(Finder finder) async {
      await tester.tap(finder.first);
      await tester.pumpAndSettle();
    }

    Future<void> shoot(String name) => expectLater(
      find.byType(MaterialApp),
      matchesGoldenFile('../../../docs/images/$name.png'),
    );

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.first, env['SHOT_EMAIL']!);
    await tester.enterText(fields.last, env['SHOT_PASSWORD']!);
    await tap(find.text('Sign in'));
    await shoot('home');

    await tap(find.text(env['SHOT_PROJECT']!));
    await tap(find.text('Version 1'));
    await tap(find.text('View graph'));
    await shoot('graph');
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tap(find.textContaining(RegExp(r'^\d{4}-\d\d-\d\d ')));
    await tap(find.textContaining('single point of failure'));
    await shoot('finding');
    debugDisableShadows = true;
  });
}
