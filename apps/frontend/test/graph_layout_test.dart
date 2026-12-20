import 'package:architecture_autopsy/features/graph/graph_layout.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('places dependants left of what they need', () {
    final at = layoutGraph(
      ['db', 'gateway', 'payments'],
      [('gateway', 'payments'), ('payments', 'db'), ('gateway', 'db')],
    ).positions;
    expect(at['gateway']!.dx, lessThan(at['payments']!.dx));
    expect(at['payments']!.dx, lessThan(at['db']!.dx));
  });

  test('handles cycles, self-links and unknown ends', () {
    final layout = layoutGraph(
      ['a', 'b'],
      [('a', 'b'), ('b', 'a'), ('a', 'a'), ('a', 'ghost')],
    );
    expect(layout.positions.keys, unorderedEquals(['a', 'b']));
    expect(layout.positions['a']!.dx, lessThan(layout.positions['b']!.dx));
  });

  test('never overlaps nodes and stays inside its size', () {
    final ids = [for (var i = 0; i < 300; i++) 'n$i'];
    final links = [for (var i = 1; i < 300; i++) ('n${i ~/ 3}', 'n$i')];
    final watch = Stopwatch()..start();
    final layout = layoutGraph(ids, links);
    expect(watch.elapsedMilliseconds, lessThan(2000));
    final boxes = [for (final p in layout.positions.values) p & nodeSize];
    for (var i = 0; i < boxes.length; i++) {
      expect((Offset.zero & layout.size).contains(boxes[i].topLeft), isTrue);
      for (var j = i + 1; j < boxes.length; j++) {
        expect(boxes[i].overlaps(boxes[j]), isFalse);
      }
    }
    expect(layoutGraph(ids, links).positions, layout.positions);
  });

  test('copes with a very long chain', () {
    final ids = [for (var i = 0; i < 5000; i++) 'n$i'];
    final links = [for (var i = 1; i < 5000; i++) ('n${i - 1}', 'n$i')];
    expect(layoutGraph(ids, links).positions, hasLength(5000));
  });

  test('carries a long chain on underneath', () {
    final ids = [for (var i = 0; i < 30; i++) 'n$i'];
    final links = [for (var i = 1; i < 30; i++) ('n${i - 1}', 'n$i')];
    final layout = layoutGraph(ids, links);
    final at = layout.positions;
    expect(layout.size.width, lessThan(maxColumns * 300));
    expect(at['n12']!.dx, at['n0']!.dx);
    expect(at['n12']!.dy, greaterThan(at['n11']!.dy));
    expect(at['n13']!.dx, greaterThan(at['n12']!.dx));
    for (final p in at.values) {
      expect((Offset.zero & layout.size).contains(p), isTrue);
    }
  });
}
