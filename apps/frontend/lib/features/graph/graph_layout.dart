import 'dart:ui';

/// Pure layered layout: dependants on the left, what they need on the right.
/// No Flutter widgets here, so it can be tested on its own.
const nodeSize = Size(184, 60);
const _columnGap = 110.0;
const _rowGap = 28.0;
const _margin = 40.0;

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

  final tallest = columns.values.fold(0, (m, c) => c.length > m ? c.length : m);
  final step = nodeSize.height + _rowGap;
  final positions = <String, Offset>{
    for (final MapEntry(key: x, value: ids) in columns.entries)
      for (var i = 0; i < ids.length; i++)
        ids[i]: Offset(
          _margin + x * (nodeSize.width + _columnGap),
          _margin + (i + (tallest - ids.length) / 2) * step,
        ),
  };
  return GraphLayout(
    positions,
    Size(
      _margin * 2 + columns.length * (nodeSize.width + _columnGap) - _columnGap,
      _margin * 2 + tallest * step,
    ),
  );
}
