/// One reversible edit. Both directions talk to the API.
class EditStep {
  const EditStep(this.apply, this.revert);

  final Future<void> Function() apply;
  final Future<void> Function() revert;
}

/// Undo and redo for one editing session.
class History {
  final _done = <EditStep>[];
  final _undone = <EditStep>[];

  bool get canUndo => _done.isNotEmpty;
  bool get canRedo => _undone.isNotEmpty;

  /// A step that fails is not remembered.
  Future<void> run(EditStep step) async {
    await step.apply();
    _done.add(step);
    _undone.clear();
  }

  Future<void> undo() async {
    if (!canUndo) return;
    await _done.last.revert();
    _undone.add(_done.removeLast());
  }

  Future<void> redo() async {
    if (!canRedo) return;
    await _undone.last.apply();
    _done.add(_undone.removeLast());
  }

  void clear() {
    _done.clear();
    _undone.clear();
  }
}
