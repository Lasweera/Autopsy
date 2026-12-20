# ADR-014: Own layered layout and Flutter canvas for the graph view

Status: Accepted
Date: 2026-12-20

**Context.** The graph has to show direction, relationship type, confirmation status and highlighted failure paths.

**Decision.** A small layered layout in `features/graph/graph_layout.dart` (pure Dart), links drawn by a `CustomPainter`, and components as ordinary widgets inside `InteractiveViewer`.

**Options considered.** A graph package: none was evaluated. Revisit that before building the editor.

**Consequences.** Full control and no dependency. Long links can pass behind components. Positions are computed each time and are not saved.

**Measured.** Layout only: 300 components in under 2 seconds in tests. Rendering and interaction speed at that size have **not** been measured.

**Revisit when** drag-and-drop editing starts, or a real architecture is hard to read.
