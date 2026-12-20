import 'dart:math';

import 'package:flutter/material.dart';

import 'graph_layout.dart';

const _size = Size(160, 110);

/// The whole graph in a corner, with the part now on screen outlined. Tapping
/// or dragging moves the view there.
class Minimap extends StatelessWidget {
  const Minimap({
    super.key,
    required this.view,
    required this.viewport,
    required this.positions,
    required this.onMove,
  });

  final TransformationController view;
  final Size viewport;
  final Map<String, Offset> positions;

  /// Called with the point of the graph to put in the middle of the view.
  final void Function(Offset scene) onMove;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: view,
    builder: (context, _) {
      final seen = Rect.fromPoints(
        view.toScene(Offset.zero),
        view.toScene(viewport.bottomRight(Offset.zero)),
      );
      final world = positions.values.fold(
        seen,
        (all, at) => all.expandToInclude(at & nodeSize),
      );
      final scale = min(_size.width / world.width, _size.height / world.height);
      // Centred, whichever way the graph is longer.
      final origin = world.center - _size.center(Offset.zero) / scale;
      void move(Offset at) => onMove(origin + at / scale);

      return Card(
        child: Semantics(
          label: 'Overview map',
          child: GestureDetector(
            onTapUp: (d) => move(d.localPosition),
            onPanUpdate: (d) => move(d.localPosition),
            child: CustomPaint(
              size: _size,
              painter: _MapPainter(
                positions,
                seen,
                origin,
                scale,
                Theme.of(context).colorScheme,
              ),
            ),
          ),
        ),
      );
    },
  );
}

class _MapPainter extends CustomPainter {
  _MapPainter(this.positions, this.seen, this.origin, this.scale, this.colors);

  final Map<String, Offset> positions;
  final Rect seen;
  final Offset origin;
  final double scale;
  final ColorScheme colors;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.clipRect(Offset.zero & size);
    canvas.scale(scale);
    canvas.translate(-origin.dx, -origin.dy);
    final box = Paint()..color = colors.outline;
    for (final at in positions.values) {
      canvas.drawRect(at & nodeSize, box);
    }
    canvas.drawRect(
      seen,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5 / scale
        ..color = colors.primary,
    );
  }

  @override
  bool shouldRepaint(_MapPainter old) => true;
}
