import 'dart:ui';

import 'graph_layout.dart';

/// The trust zone a component was placed in, if any.
String? zoneOf(Map<String, dynamic>? node) =>
    switch ((node?['properties'] as Map?)?['trustZone']) {
      final String zone when zone.isNotEmpty => zone,
      _ => null,
    };

/// A link crosses a boundary when its ends are in different zones. Being in
/// no zone counts as being outside all of them.
bool crossesBoundary(
  Map<String, dynamic>? source,
  Map<String, dynamic>? target,
) => zoneOf(source) != zoneOf(target);

/// One box around the members of each zone, with room above for its name.
Map<String, Rect> zoneBoxes(
  List<Map<String, dynamic>> nodes,
  Map<String, Offset> positions,
) {
  final boxes = <String, Rect>{};
  for (final node in nodes) {
    final zone = zoneOf(node);
    final at = positions[node['id']];
    if (zone == null || at == null) continue;
    final box = at & nodeSize;
    boxes[zone] = boxes[zone]?.expandToInclude(box) ?? box;
  }
  return {
    for (final MapEntry(:key, :value) in boxes.entries)
      key: Rect.fromLTRB(
        value.left - 12,
        value.top - 24,
        value.right + 12,
        value.bottom + 12,
      ),
  };
}
