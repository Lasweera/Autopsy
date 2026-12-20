import 'dart:convert';

import '../../core/labels.dart';

typedef Json = Map<String, dynamic>;

class GraphDiff {
  const GraphDiff(this.added, this.removed, this.changed);

  final List<String> added;
  final List<String> removed;
  final List<String> changed;

  bool get isEmpty => added.isEmpty && removed.isEmpty && changed.isEmpty;
}

const _nodeFields = [
  'name', 'type', 'criticality', 'environment', 'description', //
  'properties', 'tags',
];
const _edgeFields = [
  'type', 'direction', 'verificationStatus', 'properties', //
];

/// The same text whatever the key order.
String _canonical(Object? value) => jsonEncode(switch (value) {
  Map() => {
    for (final key in value.keys.map((k) => '$k').toList()..sort())
      key: _canonical(value[key]),
  },
  _ => value,
});

/// A missing value equals an empty one.
Object? _field(Json item, String name) => switch (item[name]) {
  null when name == 'properties' => const <String, dynamic>{},
  null when name == 'tags' => const <String>[],
  final value => value,
};

/// What differs from [before] to [after]. Components and relationships are
/// matched by ID, which is stable across versions.
GraphDiff compareGraphs(Json before, Json after) {
  final added = <String>[];
  final removed = <String>[];
  final changed = <String>[];

  String Function(Json) link(Json graph) {
    final names = {for (final n in graph['nodes'] as List) n['id']: n['name']};
    return (e) =>
        '${names[e['sourceNodeId']]} → ${names[e['targetNodeId']]} '
        '(${words(e['type']).toLowerCase()})';
  }

  void compare(
    String kind,
    List<String> fields,
    String Function(Json) newName,
    String Function(Json) oldName,
  ) {
    final old = {for (final x in before[kind] as List) x['id']: x as Json};
    for (final item in (after[kind] as List).cast<Json>()) {
      final was = old.remove(item['id']);
      if (was == null) {
        added.add(newName(item));
        continue;
      }
      final differs = [
        for (final f in fields)
          if (_canonical(_field(was, f)) != _canonical(_field(item, f)))
            words(f).toLowerCase(),
      ];
      if (differs.isNotEmpty) {
        changed.add('${newName(item)}: ${differs.join(', ')}');
      }
    }
    // What is left exists only in the older graph, and is named from it.
    removed.addAll(old.values.map(oldName));
  }

  String name(Json node) => node['name'] as String;
  compare('nodes', _nodeFields, name, name);
  compare('edges', _edgeFields, link(after), link(before));
  return GraphDiff(added..sort(), removed..sort(), changed..sort());
}
