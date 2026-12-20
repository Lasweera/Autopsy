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
  });

  final List<Map<String, dynamic>> edges;
  final Map<String, Offset> positions;

  /// Null when nothing is highlighted.
  final Set<String>? highlighted;
  final ColorScheme colors;
  final bool labelAll;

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

      // Forward links run left to right. Links going back dip underneath.
      final forward = to.dx > from.dx;
      final start = forward
          ? from + Offset(nodeSize.width, nodeSize.height / 2)
          : from + Offset(nodeSize.width / 2, nodeSize.height);
      final end = forward
          ? to + Offset(0, nodeSize.height / 2)
          : to + Offset(nodeSize.width / 2, nodeSize.height);
      final bend = forward
          ? Offset((end.dx - start.dx) / 2, 0)
          : const Offset(0, 50);
      final c1 = start + bend;
      final c2 = forward ? end - bend : end + bend;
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

  @override
  bool shouldRepaint(EdgePainter old) =>
      old.edges != edges ||
      old.highlighted != highlighted ||
      old.colors != colors;
}
