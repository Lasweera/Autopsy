import 'dart:convert';

import 'package:architecture_autopsy/core/api_status.dart';
import 'package:architecture_autopsy/features/graph/graph_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A draft that the editor's commands really change.
class FakeDraft {
  final nodes = <String, Map<String, dynamic>>{
    'api': _node('api', 'payments'),
    'db': _node('db', 'ledger-db'),
  };
  final edges = <String, Map<String, dynamic>>{
    'e1': {
      'id': 'e1',
      'sourceNodeId': 'api',
      'targetNodeId': 'db',
      'type': 'SYNC_DEPENDENCY',
      'verificationStatus': 'DECLARED',
    },
  };
  Map<String, dynamic> positions = {};
  bool refuse = false;
  List<Map<String, dynamic>> problems = [];
  int _next = 0;

  static Map<String, dynamic> _node(String id, String name) => {
    'id': id,
    'name': name,
    'type': 'BACKEND',
    'criticality': 'MEDIUM',
  };

  Future<http.Response> handle(http.Request request) async {
    final parts = request.url.path.split('/');
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;
    final last = parts.last;
    final kind = parts[parts.length - 2];
    Object? reply = {};
    if (refuse && request.method != 'GET') {
      return http.Response(jsonEncode({'message': 'Not a draft'}), 409);
    }
    final store = switch (last == 'nodes' || kind == 'nodes' ? 'n' : 'e') {
      'n' => nodes,
      _ => edges,
    };
    switch ((request.method, last)) {
      case ('GET', 'graph'):
        reply = {
          'version': {'status': 'DRAFT'},
          'nodes': nodes.values.toList(),
          'edges': edges.values.toList(),
        };
      case ('GET', 'diagnostics'):
        reply = problems;
      case ('GET', 'layout'):
        reply = {'positions': positions};
      case ('PUT', 'layout'):
        positions = body['positions'] as Map<String, dynamic>;
      case ('POST', 'nodes' || 'edges'):
        final id = body['id'] as String? ?? 'new${_next++}';
        reply = store[id] = {
          'verificationStatus': 'DECLARED',
          ...body,
          'id': id,
        };
      case ('PATCH', _):
        reply = store[last] = {...store[last]!, ...body};
      case ('DELETE', _):
        // The API refuses to delete a component that still has links.
        if (kind == 'nodes' &&
            edges.values.any(
              (e) => e['sourceNodeId'] == last || e['targetNodeId'] == last,
            )) {
          return http.Response(jsonEncode({'message': 'Has links'}), 409);
        }
        store.remove(last);
    }
    return http.Response(jsonEncode(reply), 200);
  }
}

Future<FakeDraft> open(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1200, 900);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final draft = FakeDraft();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        httpClientProvider.overrideWithValue(MockClient(draft.handle)),
      ],
      child: const MaterialApp(home: GraphScreen(versionId: 'v1')),
    ),
  );
  await tester.pumpAndSettle();
  return draft;
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Finder button(String tooltip) => find.byTooltip(tooltip);

void main() {
  testWidgets('dragging moves a component, saves it and can be undone', (
    tester,
  ) async {
    final draft = await open(tester);
    final start = tester.getTopLeft(find.text('payments'));

    await tester.drag(find.text('payments'), const Offset(60, 90));
    await tester.pumpAndSettle();
    final moved = tester.getTopLeft(find.text('payments'));
    expect(moved.dy, greaterThan(start.dy + 40));
    expect(draft.positions.keys, unorderedEquals(['api', 'db']));
    final saved = draft.positions['api']['y'] as num;

    await tap(tester, button('Undo'));
    expect(tester.getTopLeft(find.text('payments')), start);
    expect(draft.positions['api']['y'], lessThan(saved));
    await tap(tester, button('Redo'));
    expect(tester.getTopLeft(find.text('payments')), moved);
  });

  testWidgets('a box follows the pointer exactly, however it moves', (
    tester,
  ) async {
    await open(tester);
    final start = tester.getTopLeft(find.text('payments'));
    final gesture = await tester.startGesture(start + const Offset(5, 5));
    await gesture.moveBy(const Offset(40, 50));
    await gesture.moveBy(const Offset(40, 50));
    await gesture.up();
    await tester.pumpAndSettle();
    final moved = tester.getTopLeft(find.text('payments')) - start;
    expect(moved.dx, closeTo(80, 0.5));
    expect(moved.dy, closeTo(100, 0.5));
  });

  testWidgets('adds from the palette and hides layers', (tester) async {
    final draft = await open(tester);

    await tap(tester, find.text('Palette'));
    await tester.drag(
      find.widgetWithText(ListTile, 'Frontend'),
      const Offset(400, 100),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Name'), 'web');
    await tap(tester, find.text('Save'));
    expect(draft.nodes['new0'], containsPair('type', 'FRONTEND'));
    expect(draft.positions, contains('new0'));

    await tap(tester, find.byTooltip('Layers'));
    // The sample components are in the application layer.
    await tap(
      tester,
      find.widgetWithText(CheckedPopupMenuItem<String>, 'Application'),
    );
    expect(find.text('ledger-db'), findsNothing);
    await tap(tester, find.text('Show all'));
    expect(find.text('ledger-db'), findsOneWidget);
  });

  testWidgets('adds, connects and edits components', (tester) async {
    final draft = await open(tester);

    await tap(tester, find.text('Add component'));
    await tap(tester, find.text('Save'));
    expect(find.text('Enter a name.'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Name'), 'cache');
    await tap(tester, find.text('Save'));
    expect(draft.nodes['new0']!['name'], 'cache');
    expect(draft.positions, contains('new0'));

    // The new component is selected.
    await tap(tester, find.text('Connect'));
    await tap(tester, find.text('ledger-db'));
    await tap(tester, find.text('Save'));
    expect(draft.edges['new1'], containsPair('sourceNodeId', 'new0'));
    expect(draft.edges['new1'], containsPair('targetNodeId', 'db'));

    await tap(tester, find.text('Edit'));
    await tester.enterText(find.widgetWithText(TextField, 'Name'), 'redis');
    await tap(tester, find.text('Save'));
    expect(draft.nodes['new0']!['name'], 'redis');

    await tap(tester, button('Undo'));
    expect(draft.nodes['new0']!['name'], 'cache');
    await tap(tester, button('Undo'));
    expect(draft.edges, isNot(contains('new1')));
    await tap(tester, button('Undo'));
    expect(draft.nodes, isNot(contains('new0')));
    await tap(tester, button('Redo'));
    await tap(tester, button('Redo'));
    // Redone with the same identifiers, so later steps still apply.
    expect(draft.nodes, contains('new0'));
    expect(draft.edges, contains('new1'));
  });

  testWidgets('deleting takes the links with it, and undo restores both', (
    tester,
  ) async {
    final draft = await open(tester);
    await tap(tester, find.text('ledger-db'));
    await tester.sendKeyEvent(LogicalKeyboardKey.delete);
    await tester.pumpAndSettle();
    expect(draft.nodes.keys, ['api']);
    expect(draft.edges, isEmpty);

    await tap(tester, button('Undo'));
    expect(draft.nodes, contains('db'));
    expect(draft.edges['e1'], containsPair('targetNodeId', 'db'));
  });

  testWidgets('a refused change is explained and forgets the history', (
    tester,
  ) async {
    final draft = await open(tester);
    await tester.drag(find.text('payments'), const Offset(0, 80));
    await tester.pumpAndSettle();
    draft.refuse = true;
    await tap(tester, find.text('ledger-db'));
    await tap(tester, find.text('Delete'));
    expect(find.text('Not a draft'), findsOneWidget);
    expect(
      tester
          .widget<IconButton>(
            find.ancestor(
              of: button('Undo'),
              matching: find.byType(IconButton),
            ),
          )
          .onPressed,
      isNull,
    );
  });

  testWidgets('keeps details, and boxes and marks a trust zone', (
    tester,
  ) async {
    final draft = await open(tester);
    draft.nodes['db']!['properties'] = {'image': 'postgres'};
    // Any change reloads the graph.
    await tester.drag(find.text('payments'), const Offset(0, 80));
    await tester.pumpAndSettle();
    await tap(tester, find.text('ledger-db'));
    await tap(tester, find.text('Edit'));
    for (final (label, text) in [
      ('Environment', 'production'),
      ('Owner', 'Ledger team'),
      ('Trust zone', 'private'),
    ]) {
      await tester.enterText(find.widgetWithText(TextField, label), text);
    }
    await tap(tester, find.text('Save'));

    expect(draft.nodes['db'], containsPair('environment', 'production'));
    expect(draft.nodes['db'], containsPair('description', null));
    // What the dialog does not show is kept.
    expect(draft.nodes['db']!['properties'], {
      'image': 'postgres',
      'owner': 'Ledger team',
      'trustZone': 'private',
    });
    expect(find.text('Zone: private'), findsOneWidget);
    expect(find.textContaining('Owner: Ledger team'), findsOneWidget);
    // The link to a component outside the zone is marked.
    expect(find.byIcon(Icons.shield_outlined), findsOneWidget);

    await tap(tester, button('Undo'));
    expect(draft.nodes['db'], containsPair('environment', null));
    expect(find.text('Zone: private'), findsNothing);
  });

  testWidgets('finds a component, selects it and centres on it', (
    tester,
  ) async {
    await open(tester);
    await tap(tester, button('Find component'));
    await tester.enterText(find.byType(TextField), 'nothing like this');
    await tester.pumpAndSettle();
    expect(find.text('Nothing matches.'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'ledger');
    await tester.pumpAndSettle();
    await tap(tester, find.widgetWithText(ListTile, 'ledger-db'));

    expect(find.byType(AlertDialog), findsNothing);
    expect(find.textContaining('ledger-db · Backend'), findsOneWidget);
    final box = tester.getCenter(find.text('ledger-db').first);
    expect(box.dx, closeTo(600, 80));
  });

  testWidgets('lists the checks and shows what one is about', (tester) async {
    final draft = await open(tester);
    expect(button('Checks'), findsNothing);
    draft.problems = [
      {
        'severity': 'WARNING',
        'code': 'ISOLATED_NODE',
        'message': 'Nothing connects to this component',
        'nodeIds': ['db'],
        'edgeIds': <String>[],
      },
    ];
    // Checks are read again after a change.
    await tester.drag(find.text('payments'), const Offset(0, 80));
    await tester.pumpAndSettle();
    await tap(tester, button('Checks'));
    await tap(tester, find.text('Nothing connects to this component'));
    expect(find.textContaining('ledger-db · Backend'), findsOneWidget);
  });

  testWidgets('the overview map moves the view', (tester) async {
    await open(tester);
    final before = tester.getTopLeft(find.text('payments'));
    final map = find.bySemanticsLabel('Overview map');
    await tester.tapAt(tester.getTopLeft(map) + const Offset(8, 8));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.text('payments')), isNot(before));
  });
}
