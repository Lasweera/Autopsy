import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'app_test.dart' show signIn, start, tap;

/// Every control is big enough to hit and has a name, and text can be read.
Future<void> check(WidgetTester tester, String screen) async {
  for (final guideline in [
    androidTapTargetGuideline,
    labeledTapTargetGuideline,
    textContrastGuideline,
  ]) {
    final result = await guideline.evaluate(tester);
    expect(result.passed, isTrue, reason: '$screen: ${result.reason}');
  }
}

/// Opens a screen by the text of its control, checks it and comes back.
Future<void> visit(WidgetTester tester, String control) async {
  expect(find.text(control), findsWidgets, reason: 'no control "$control"');
  await tester.ensureVisible(find.text(control).first);
  await tester.tap(find.text(control).first);
  await tester.pumpAndSettle();
  await check(tester, control);
  await tester.pageBack();
  await tester.pumpAndSettle();
}

void main() {
  for (final brightness in Brightness.values) {
    testWidgets('the main screens are accessible, ${brightness.name}', (
      tester,
    ) async {
      final semantics = tester.ensureSemantics();
      tester.platformDispatcher.platformBrightnessTestValue = brightness;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      final api = await start(tester);
      await check(tester, 'Sign in');
      await signIn(tester);
      await check(tester, 'Home');
      await visit(tester, 'Account');
      await visit(tester, 'Members');
      await tap(tester, 'Payments');
      await check(tester, 'Project');
      for (final screen in [
        'Evidence',
        'Decisions',
        'Assumptions',
        'Policies',
        'Reports',
        'Draft',
      ]) {
        await visit(tester, screen);
      }
      // Without a draft the import screen opens, and a version can be run.
      await tester.pageBack();
      await tester.pumpAndSettle();
      api.published = true;
      await tap(tester, 'Payments');
      await visit(tester, 'Import a file');
      await tap(tester, 'Version 1');
      await check(tester, 'Published version');
      await visit(tester, 'View graph');
      await visit(tester, 'Add trace evidence');
      await visit(tester, 'What-if scenarios');
      semantics.dispose();
    });
  }
}
