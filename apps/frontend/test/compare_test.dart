import 'package:architecture_autopsy/features/versions/compare.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> graph(
  Map<String, String> nodes, [
  List<(String, String, String)> edges = const [],
]) => {
  'nodes': [
    for (final MapEntry(:key, :value) in nodes.entries)
      <String, dynamic>{'id': key, 'name': value, 'type': 'BACKEND'},
  ],
  'edges': [
    for (final (id, from, to) in edges)
      {
        'id': id,
        'sourceNodeId': from,
        'targetNodeId': to,
        'type': 'SYNC_DEPENDENCY',
      },
  ],
};

void main() {
  test('reports what was added, removed and changed', () {
    final before = graph({'a': 'api', 'b': 'old-db'}, [('e1', 'a', 'b')]);
    final after = graph({'a': 'gateway', 'c': 'new-db'}, [('e2', 'a', 'c')]);
    final diff = compareGraphs(before, after);
    expect(diff.added, ['gateway → new-db (sync dependency)', 'new-db']);
    // Named as they were, even though "api" has since been renamed.
    expect(diff.removed, ['api → old-db (sync dependency)', 'old-db']);
    expect(diff.changed, ['gateway: name']);
  });

  test('ignores key order and empty values', () {
    final before = graph({'a': 'api'});
    final after = graph({'a': 'api'});
    before['nodes'][0]['properties'] = {'x': 1, 'y': 2};
    after['nodes'][0]['properties'] = {'y': 2, 'x': 1};
    after['nodes'][0]['tags'] = <String>[];
    expect(compareGraphs(before, after).isEmpty, isTrue);
  });
}
