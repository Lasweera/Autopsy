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

/// The palette: every type under its group. Headings cannot be chosen.
Widget _typeChoice(String value, void Function(String) onChanged) =>
    DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      decoration: const InputDecoration(labelText: 'Type'),
      items: [
        for (final MapEntry(key: group, value: types)
            in nodeTypeGroups.entries) ...[
          DropdownMenuItem(
            value: group,
            enabled: false,
            child: Text(
              group,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
          for (final type in types)
            DropdownMenuItem(
              value: type,
              child: Padding(
                padding: const EdgeInsets.only(left: 12),
                child: Text(words(type)),
              ),
            ),
        ],
      ],
      onChanged: (v) => onChanged(v!),
    );

/// A component's fields, as the API takes them. An empty field is null, and
/// properties that the dialog does not show are kept. Null if cancelled.
Future<Map<String, dynamic>?> askComponent(
  BuildContext context, {
  Map<String, dynamic>? current,
  String? type,
}) => showDialog(
  context: context,
  builder: (_) => _ComponentDialog(current, type),
);

class _ComponentDialog extends StatefulWidget {
  const _ComponentDialog(this.current, this.type);

  final Map<String, dynamic>? current;

  /// The type a new component starts with.
  final String? type;

  @override
  State<_ComponentDialog> createState() => _ComponentDialogState();
}

class _ComponentDialogState extends State<_ComponentDialog> {
  late final Map<String, dynamic> _properties = {
    ...?widget.current?['properties'] as Map<String, dynamic>?,
  };
  late final _name = _text(widget.current?['name']);
  late final _environment = _text(widget.current?['environment']);
  late final _owner = _text(_properties['owner']);
  late final _zone = _text(_properties['trustZone']);
  late final _description = _text(widget.current?['description']);
  late String _type =
      widget.current?['type'] as String? ?? widget.type ?? 'BACKEND';
  late String _criticality =
      widget.current?['criticality'] as String? ?? 'MEDIUM';
  String? _error;

  static TextEditingController _text(Object? value) =>
      TextEditingController(text: value?.toString());

  @override
  void dispose() {
    for (final c in [_name, _environment, _owner, _zone, _description]) {
      c.dispose();
    }
    super.dispose();
  }

  void _done() {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Enter a name.');
      return;
    }
    String? optional(TextEditingController c) =>
        c.text.trim().isEmpty ? null : c.text.trim();
    for (final (key, field) in [('owner', _owner), ('trustZone', _zone)]) {
      final value = optional(field);
      if (value == null) {
        _properties.remove(key);
      } else {
        _properties[key] = value;
      }
    }
    Navigator.pop(context, <String, dynamic>{
      'name': name,
      'type': _type,
      'criticality': _criticality,
      'environment': optional(_environment),
      'description': optional(_description),
      'properties': _properties,
    });
  }

  Widget _field(TextEditingController c, String label, int limit) => TextField(
    controller: c,
    maxLength: limit,
    decoration: InputDecoration(labelText: label, counterText: ''),
    onSubmitted: (_) => _done(),
  );

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.current == null ? 'New component' : 'Edit component'),
    content: SizedBox(
      width: 320,
      child: SingleChildScrollView(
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
            _typeChoice(_type, (v) => _type = v),
            _choice(
              'Criticality',
              criticalities,
              _criticality,
              (v) => _criticality = v,
            ),
            _field(_environment, 'Environment', 200),
            _field(_owner, 'Owner', 200),
            _field(_zone, 'Trust zone', 100),
            _field(_description, 'Description', 2000),
          ],
        ),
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
