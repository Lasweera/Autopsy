import 'dart:ui';

/// Pure layered layout: dependants on the left, what they need on the right.
/// No Flutter widgets here, so it can be tested on its own.
const nodeSize = Size(184, 60);
const _columnGap = 110.0;
const _rowGap = 28.0;
const _margin = 40.0;

/// A longer chain carries on underneath, so that the drawing stays readable.
const maxColumns = 12;
const _bandGap = 90.0;

class GraphLayout {
  const GraphLayout(this.positions, this.size);

  /// Top-left corner of each node.
  final Map<String, Offset> positions;
  final Size size;
}

/// [nodeIds] in a stable order (by name), [links] as (from, to) pairs.
/// Links that would close a cycle are ignored for placement only.
GraphLayout layoutGraph(List<String> nodeIds, List<(String, String)> links) {
  final next = {for (final id in nodeIds) id: <String>[]};
  for (final (from, to) in links) {
    if (from != to && next.containsKey(to)) next[from]?.add(to);
  }

  // Depth-first finishing order, leaving out links back into the current path.
  final state = <String, int>{};
  final order = <String>[];
  final forward = <(String, String)>[];
  for (final root in nodeIds) {
    if (state.containsKey(root)) continue;
    final stack = [(root, next[root]!.iterator)];
    state[root] = 1;
    while (stack.isNotEmpty) {
      final (id, children) = stack.last;
      if (children.moveNext()) {
        final child = children.current;
        if (state[child] == 1) continue;
        forward.add((id, child));
        if (!state.containsKey(child)) {
          state[child] = 1;
          stack.add((child, next[child]!.iterator));
        }
      } else {
        state[id] = 2;
        order.add(id);
        stack.removeLast();
      }
    }
  }

  // Column = longest chain of dependants leading to the node.
  final outgoing = <String, List<String>>{};
  final incoming = <String, List<String>>{};
  for (final (from, to) in forward) {
    (outgoing[from] ??= []).add(to);
    (incoming[to] ??= []).add(from);
  }
  final column = {for (final id in nodeIds) id: 0};
  for (final id in order.reversed) {
    for (final to in outgoing[id] ?? const <String>[]) {
      if (column[id]! + 1 > column[to]!) column[to] = column[id]! + 1;
    }
  }

  final columns = <int, List<String>>{};
  for (final id in nodeIds) {
    (columns[column[id]!] ??= []).add(id);
  }

  // Put each node near the average row of its neighbours, to cross less.
  final row = <String, double>{};
  void number(List<String> ids) {
    for (var i = 0; i < ids.length; i++) {
      row[ids[i]] = i - (ids.length - 1) / 2;
    }
  }

  columns.values.forEach(number);
  final keys = columns.keys.toList()..sort();
  for (var sweep = 0; sweep < 4; sweep++) {
    final neighbours = sweep.isEven ? incoming : outgoing;
    for (final key in sweep.isEven ? keys : keys.reversed) {
      final ids = columns[key]!;
      final wanted = <String, double>{
        for (final id in ids)
          id: switch (neighbours[id]) {
            final List<String> near =>
              near.map((n) => row[n]!).reduce((a, b) => a + b) / near.length,
            null => row[id]!,
          },
      };
      final before = {for (var i = 0; i < ids.length; i++) ids[i]: i};
      ids.sort((a, b) {
        final byRow = wanted[a]!.compareTo(wanted[b]!);
        return byRow != 0 ? byRow : before[a]!.compareTo(before[b]!);
      });
      number(ids);
    }
  }

  // Columns are read left to right in bands of [maxColumns], top to bottom.
  const step = 60.0 + _rowGap;
  final positions = <String, Offset>{};
  var top = _margin;
  var bottom = _margin;
  for (var first = 0; first < columns.length; first += maxColumns) {
    final band = keys.skip(first).take(maxColumns).toList();
    final tallest = band.fold(
      0,
      (m, key) => columns[key]!.length > m ? columns[key]!.length : m,
    );
    for (var x = 0; x < band.length; x++) {
      final ids = columns[band[x]]!;
      for (var i = 0; i < ids.length; i++) {
        positions[ids[i]] = Offset(
          _margin + x * (nodeSize.width + _columnGap),
          top + (i + (tallest - ids.length) / 2) * step,
        );
      }
    }
    bottom = top + tallest * step;
    top = bottom + _bandGap;
  }
  final across = columns.length < maxColumns ? columns.length : maxColumns;
  return GraphLayout(
    positions,
    Size(
      _margin * 2 + across * (nodeSize.width + _columnGap) - _columnGap,
      bottom + _margin,
    ),
  );
}
