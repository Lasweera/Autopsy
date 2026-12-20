import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../assumptions/assumptions.dart';

/// A new decision. Once recorded its text is not edited.
class DecisionForm extends ConsumerStatefulWidget {
  const DecisionForm({super.key, required this.projectId});

  final String projectId;

  @override
  ConsumerState<DecisionForm> createState() => _DecisionFormState();
}

class _DecisionFormState extends ConsumerState<DecisionForm> {
  final _title = TextEditingController();
  final _context = TextEditingController();
  final _decision = TextEditingController();
  final _consequences = TextEditingController();
  final _review = TextEditingController();
  final _options = <(TextEditingController, TextEditingController)>[];
  final _evidence = <String>{};
  final _assumptions = <String>{};
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [
      _title,
      _context,
      _decision,
      _consequences,
      _review,
      for (final (name, reason) in _options) ...[name, reason],
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  Future<void> _save() async {
    final required = [_title, _context, _decision, _consequences, _review];
    if (required.any((c) => c.text.trim().isEmpty)) {
      _say('Fill in every field above the options.');
      return;
    }
    final options = [
      for (final (name, reason) in _options)
        {'name': name.text.trim(), 'reason': reason.text.trim()},
    ];
    if (options.any((o) => o['name']!.isEmpty || o['reason']!.isEmpty)) {
      _say('Give each option a name and why it was not taken.');
      return;
    }
    setState(() => _busy = true);
    final navigator = Navigator.of(context);
    final ok = await attempt(
      context,
      () => ref
          .read(apiProvider)
          .post('/projects/${widget.projectId}/decisions', {
            'title': _title.text.trim(),
            'context': _context.text.trim(),
            'decision': _decision.text.trim(),
            'consequences': _consequences.text.trim(),
            'reviewCondition': _review.text.trim(),
            'alternatives': options,
            'evidenceIds': _evidence.toList(),
            'assumptionIds': _assumptions.toList(),
          }),
    );
    if (ok) {
      navigator.pop();
    } else if (mounted) {
      setState(() => _busy = false);
    }
  }

  Widget _field(TextEditingController c, String label, int limit) => TextField(
    controller: c,
    maxLength: limit,
    minLines: 1,
    maxLines: 4,
    decoration: InputDecoration(labelText: label),
  );

  /// Checkboxes for the records that the decision rests on.
  List<Widget> _citations(
    String heading,
    String path,
    String textKey,
    Set<String> chosen,
  ) {
    final records = [
      for (final r in ref.watch(getProvider(path)).value as List? ?? const [])
        if (r['retiredAt'] == null) r as Map<String, dynamic>,
    ];
    if (records.isEmpty) return const [];
    return [
      Heading(heading),
      for (final r in records)
        CheckboxListTile(
          value: chosen.contains(r['id']),
          title: Text(r[textKey] as String),
          subtitle: Text(words(r['stance'] ?? r['status'])),
          onChanged: (on) => setState(
            () => on! ? chosen.add(r['id'] as String) : chosen.remove(r['id']),
          ),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Record a decision')),
    body: PageBody(
      children: [
        _field(_title, 'Title', 200),
        _field(_context, 'Context', 4000),
        _field(_decision, 'Decision', 4000),
        _field(_consequences, 'Consequences', 4000),
        _field(_review, 'Review when', 1000),
        const Heading('Options not taken'),
        for (final (index, (name, reason)) in _options.indexed) ...[
          _field(name, 'Option ${index + 1}', 200),
          _field(reason, 'Why not option ${index + 1}', 1000),
        ],
        if (_options.length < 10)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              icon: const Icon(Icons.add),
              label: const Text('Add an option'),
              onPressed: () => setState(
                () => _options.add((
                  TextEditingController(),
                  TextEditingController(),
                )),
              ),
            ),
          ),
        ..._citations(
          'Evidence it rests on',
          '/projects/${widget.projectId}/evidence',
          'summary',
          _evidence,
        ),
        ..._citations(
          'Assumptions it rests on',
          assumptionsPath(widget.projectId),
          'statement',
          _assumptions,
        ),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton(
            onPressed: _busy ? null : _save,
            child: const Text('Record decision'),
          ),
        ),
      ],
    ),
  );
}
