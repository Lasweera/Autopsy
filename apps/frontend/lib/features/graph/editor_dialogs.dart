import 'package:flutter/material.dart';

import '../../core/labels.dart';

Widget _choice(
  String label,
  List<String> options,
  String value,
  void Function(String) onChanged,
) => DropdownButtonFormField<String>(
  initialValue: value,
  isExpanded: true,
  decoration: InputDecoration(labelText: label),
  items: [
    for (final o in options) DropdownMenuItem(value: o, child: Text(words(o))),
  ],
  onChanged: (v) => onChanged(v!),
);

/// Name, type and criticality. Null if cancelled.
Future<Map<String, String>?> askComponent(
  BuildContext context, [
  Map<String, dynamic>? current,
]) => showDialog(context: context, builder: (_) => _ComponentDialog(current));

class _ComponentDialog extends StatefulWidget {
  const _ComponentDialog(this.current);

  final Map<String, dynamic>? current;

  @override
  State<_ComponentDialog> createState() => _ComponentDialogState();
}

class _ComponentDialogState extends State<_ComponentDialog> {
  late final _name = TextEditingController(
    text: widget.current?['name'] as String?,
  );
  late String _type = widget.current?['type'] as String? ?? 'BACKEND';
  late String _criticality =
      widget.current?['criticality'] as String? ?? 'MEDIUM';
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _done() {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Enter a name.');
      return;
    }
    Navigator.pop(context, {
      'name': name,
      'type': _type,
      'criticality': _criticality,
    });
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.current == null ? 'New component' : 'Edit component'),
    content: SizedBox(
      width: 320,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _name,
            autofocus: true,
            maxLength: 200,
            decoration: InputDecoration(labelText: 'Name', errorText: _error),
            onSubmitted: (_) => _done(),
          ),
          _choice('Type', nodeTypes, _type, (v) => _type = v),
          _choice(
            'Criticality',
            criticalities,
            _criticality,
            (v) => _criticality = v,
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(onPressed: _done, child: const Text('Save')),
    ],
  );
}

/// The relationship type from [source] to [target]. Null if cancelled.
Future<String?> askLinkType(
  BuildContext context,
  String source,
  String target, [
  String current = 'SYNC_DEPENDENCY',
]) {
  var type = current;
  return showDialog<String>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text('$source → $target'),
      content: SizedBox(
        width: 320,
        child: _choice('Relationship', edgeTypes, type, (v) => type = v),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, type),
          child: const Text('Save'),
        ),
      ],
    ),
  );
}
