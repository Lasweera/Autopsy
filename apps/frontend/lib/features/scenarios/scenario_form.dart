import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

const _operations = {
  'ADD_STANDBY': 'Add a standby for',
  'SET_REPLICAS': 'Set replicas of',
  'REMOVE_NODE': 'Remove component',
  'REMOVE_EDGE': 'Remove link',
};

const _failures = {
  'OUTAGE': 'Outage',
  'LATENCY': 'Added latency',
  'QUEUE_BACKLOG': 'Queue backlog',
  'NONE': 'No failure, compare structure',
};

class ScenarioForm extends ConsumerStatefulWidget {
  const ScenarioForm({
    super.key,
    required this.versionId,
    required this.graph,
    required this.onSaved,
  });

  final String versionId;
  final Map<String, dynamic> graph;
  final Future<void> Function(String scenarioId) onSaved;

  @override
  ConsumerState<ScenarioForm> createState() => _ScenarioFormState();
}

class _ScenarioFormState extends ConsumerState<ScenarioForm> {
  final _name = TextEditingController();
  final _numbers = <String, TextEditingController>{};
  final _changes = <(Map<String, dynamic>, String)>[];
  final _failed = <String>{};
  String _operation = 'ADD_STANDBY';
  String _failure = 'OUTAGE';
  String? _target;
  String? _subject;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    for (final controller in _numbers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  late final List<Map<String, dynamic>> _nodes =
      (widget.graph['nodes'] as List).cast<Map<String, dynamic>>().toList()
        ..sort((a, b) => (a['name'] as String).compareTo(b['name'] as String));

  late final Map<String, String> _names = {
    for (final n in _nodes) n['id'] as String: n['name'] as String,
  };

  /// The regions components declare, with the components in each.
  late final Map<String, List<String>> _regions = () {
    final out = <String, List<String>>{};
    for (final n in _nodes) {
      final region = (n['properties'] as Map?)?['region'];
      if (region is String && region.trim().isNotEmpty) {
        out.putIfAbsent(region.trim(), () => []).add(n['id'] as String);
      }
    }
    return Map.fromEntries(
      out.entries.toList()..sort((a, b) => a.key.compareTo(b.key)),
    );
  }();

  late final Map<String, String> _links = {
    for (final e in widget.graph['edges'] as List)
      e['id'] as String:
          '${_names[e['sourceNodeId']]} → ${_names[e['targetNodeId']]}',
  };

  Widget _number(String label) => SizedBox(
    width: 200,
    child: TextField(
      controller: _numbers.putIfAbsent(label, TextEditingController.new),
      decoration: InputDecoration(labelText: label),
      keyboardType: TextInputType.number,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
    ),
  );

  int? _value(String label) => int.tryParse(_numbers[label]?.text ?? '');

  Widget _pick(
    String label,
    Map<String, String> options,
    String? value,
    void Function(String) onChanged, {
    double width = 240,
  }) => SizedBox(
    width: width,
    child: DropdownButtonFormField<String>(
      key: ValueKey('$label-$value-${options.length}'),
      initialValue: options.containsKey(value) ? value : null,
      isExpanded: true,
      decoration: InputDecoration(labelText: label),
      items: [
        for (final MapEntry(:key, value: text) in options.entries)
          DropdownMenuItem(value: key, child: Text(text)),
      ],
      onChanged: (v) => setState(() => onChanged(v!)),
    ),
  );

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  void _add() {
    final target = _target;
    final replicas = _value('Replicas');
    if (target == null) return _say('Choose what to change.');
    final edge = _operation == 'REMOVE_EDGE';
    if (_operation == 'SET_REPLICAS' && (replicas == null || replicas < 1)) {
      return _say('Enter the number of replicas, at least 1.');
    }
    setState(() {
      _changes.add((
        {
          'op': _operation,
          edge ? 'edgeId' : 'nodeId': target,
          if (_operation == 'SET_REPLICAS') 'replicas': replicas,
        },
        '${_operations[_operation]} ${edge ? _links[target] : _names[target]}'
            '${_operation == 'SET_REPLICAS' ? ' to $replicas' : ''}',
      ));
      _target = null;
    });
  }

  /// Null, after saying why, when something is missing.
  Map<String, dynamic>? _describeFailure() {
    if (_failure == 'NONE') return {'type': 'NONE'};
    if (_failure == 'OUTAGE') {
      if (_failed.isEmpty) {
        _say('Choose what fails.');
        return null;
      }
      return {'type': 'OUTAGE', 'nodeIds': _failed.toList()};
    }
    final latency = _failure == 'LATENCY';
    final fields = latency
        ? {'addedMs': _value('Added milliseconds')}
        : {
            'arrivalPerSecond': _value('Arriving per second'),
            'processingPerSecond': _value('Processed per second'),
            'durationSeconds': _value('For how many seconds'),
          };
    if (_subject == null || fields.values.contains(null)) {
      _say('Fill in every field of the failure.');
      return null;
    }
    final capacity = latency ? null : _value('Capacity (optional)');
    return {
      'type': _failure,
      'nodeId': _subject,
      ...fields,
      'capacity': ?capacity,
    };
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) return _say('Name the scenario.');
    final failure = _describeFailure();
    if (failure == null) return;
    final api = ref.read(apiProvider);
    String? id;
    setState(() => _busy = true);
    await attempt(context, () async {
      final saved = await api.post('/versions/${widget.versionId}/scenarios', {
        'name': _name.text.trim(),
        'changes': [for (final (change, _) in _changes) change],
        'failure': failure,
      });
      id = saved['id'] as String;
    });
    if (!mounted) return;
    setState(() => _busy = false);
    if (id != null) await widget.onSaved(id!);
  }

  @override
  Widget build(BuildContext context) {
    final queues = {
      for (final n in _nodes)
        if (n['type'] == 'MESSAGE_QUEUE' || n['type'] == 'EVENT_BUS')
          n['id'] as String: n['name'] as String,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Heading('New scenario'),
        TextField(
          controller: _name,
          maxLength: 120,
          decoration: const InputDecoration(labelText: 'Scenario name'),
        ),
        const Heading('1. Changes to try'),
        for (var i = 0; i < _changes.length; i++)
          InputChip(
            label: Text(_changes[i].$2),
            onDeleted: () => setState(() => _changes.removeAt(i)),
          ),
        Wrap(
          spacing: 12,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.end,
          children: [
            _pick('Change', _operations, _operation, (v) {
              _operation = v;
              _target = null;
            }),
            _pick(
              'To',
              _operation == 'REMOVE_EDGE' ? _links : _names,
              _target,
              (v) => _target = v,
              width: 300,
            ),
            if (_operation == 'SET_REPLICAS') _number('Replicas'),
            OutlinedButton(onPressed: _add, child: const Text('Add change')),
          ],
        ),
        const Heading('2. What goes wrong'),
        _pick('Failure', _failures, _failure, (v) {
          _failure = v;
          _subject = null;
        }, width: 320),
        const SizedBox(height: 8),
        if (_failure == 'OUTAGE')
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final MapEntry(key: region, value: ids) in _regions.entries)
                ActionChip(
                  avatar: const Icon(Icons.public, size: 18),
                  label: Text('Whole region: $region'),
                  onPressed: () => setState(() => _failed.addAll(ids)),
                ),
              for (final MapEntry(key: id, value: name) in _names.entries)
                FilterChip(
                  label: Text(name),
                  selected: _failed.contains(id),
                  onSelected: (on) =>
                      setState(() => on ? _failed.add(id) : _failed.remove(id)),
                ),
            ],
          ),
        if (_failure == 'LATENCY')
          Wrap(
            spacing: 12,
            children: [
              _pick('Slow component', _names, _subject, (v) => _subject = v),
              _number('Added milliseconds'),
            ],
          ),
        if (_failure == 'QUEUE_BACKLOG')
          queues.isEmpty
              ? const Text('This version has no queue or event bus.')
              : Wrap(
                  spacing: 12,
                  children: [
                    _pick('Queue', queues, _subject, (v) => _subject = v),
                    _number('Arriving per second'),
                    _number('Processed per second'),
                    _number('For how many seconds'),
                    _number('Capacity (optional)'),
                  ],
                ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _save,
          child: const Text('Save and simulate'),
        ),
      ],
    );
  }
}
