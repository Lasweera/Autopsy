import 'package:flutter/material.dart';

import '../../core/labels.dart';
import 'graph_layout.dart';

class EdgePainter extends CustomPainter {
  EdgePainter({
    required this.edges,
    required this.positions,
    required this.highlighted,
    required this.colors,
    required this.labelAll,
    this.fontFamily,
  });

  final List<Map<String, dynamic>> edges;
  final Map<String, Offset> positions;

  /// Null when nothing is highlighted.
  final Set<String>? highlighted;
  final ColorScheme colors;
  final bool labelAll;

  /// The theme's, so that link labels are set like the rest of the screen.
  final String? fontFamily;

  @override
  void paint(Canvas canvas, Size size) {
    for (final edge in edges) {
      final from = positions[edge['sourceNodeId']];
      final to = positions[edge['targetNodeId']];
      if (from == null || to == null) continue;
      final on = highlighted?.contains(edge['id']) ?? false;
      final faded = highlighted != null && !on;
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = on ? 3.5 : 1.5
        ..color = (on ? colors.primary : colors.outline).withValues(
          alpha: faded ? 0.25 : 1,
        );

      final (start, c1, c2, end) = _route(from, to);
      final path = Path()
        ..moveTo(start.dx, start.dy)
        ..cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, end.dx, end.dy);

      // Dashed means not confirmed, so colour is never the only cue.
      final unsure = const {
        'INFERRED',
        'UNVERIFIED',
      }.contains(edge['verificationStatus']);
      if (unsure) {
        for (final metric in path.computeMetrics()) {
          for (var d = 0.0; d < metric.length; d += 12) {
            canvas.drawPath(metric.extractPath(d, d + 7), paint);
          }
        }
      } else {
        canvas.drawPath(path, paint);
      }

      final direction = (end - c2) / (end - c2).distance;
      final side = Offset(-direction.dy, direction.dx) * 5;
      final base = end - direction * 10;
      canvas.drawPath(
        Path()
          ..moveTo(end.dx, end.dy)
          ..lineTo((base + side).dx, (base + side).dy)
          ..lineTo((base - side).dx, (base - side).dy)
          ..close(),
        Paint()..color = paint.color,
      );

      if (on || (labelAll && !faded)) {
        final label = TextPainter(
          text: TextSpan(
            text: words(edge['type']),
            style: TextStyle(
              fontFamily: fontFamily,
              fontSize: 10,
              color: colors.onSurfaceVariant,
              backgroundColor: colors.surface,
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        // Midpoint of the curve.
        final middle = (start + c1 * 3 + c2 * 3 + end) / 8;
        label.paint(canvas, middle - Offset(label.width / 2, label.height / 2));
        label.dispose();
      }
    }
  }

  /// Start, two control points and end of the curve between two boxes.
  static (Offset, Offset, Offset, Offset) _route(Offset from, Offset to) {
    final middle = nodeSize.width / 2;
    // Target clearly to the right: the usual left-to-right curve.
    if (to.dx >= from.dx + nodeSize.width + 16) {
      final start = from + Offset(nodeSize.width, nodeSize.height / 2);
      final end = to + Offset(0, nodeSize.height / 2);
      final bend = Offset((end.dx - start.dx) / 2, 0);
      return (start, start + bend, end - bend, end);
    }
    // Stacked: join the facing top and bottom edges.
    if ((to.dy - from.dy).abs() >= nodeSize.height + 4) {
      final down = to.dy > from.dy;
      final start = from + Offset(middle, down ? nodeSize.height : 0);
      final end = to + Offset(middle, down ? 0 : nodeSize.height);
      final bend = Offset(0, (end.dy - start.dy) / 2);
      return (start, start + bend, end - bend, end);
    }
    // Side by side but pointing back: dip underneath.
    final start = from + Offset(middle, nodeSize.height);
    final end = to + Offset(middle, nodeSize.height);
    const dip = Offset(0, 50);
    return (start, start + dip, end + dip, end);
  }

  @override
  bool shouldRepaint(EdgePainter old) =>
      old.edges != edges ||
      old.positions != positions ||
      old.highlighted != highlighted ||
      old.colors != colors;
}
