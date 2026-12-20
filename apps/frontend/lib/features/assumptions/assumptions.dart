import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

const _confidence = ['LOW', 'MEDIUM', 'HIGH'];

String assumptionsPath(String projectId) => '/projects/$projectId/assumptions';

/// `2027-03-20`, the form the API takes and returns.
String day(DateTime date) => date.toIso8601String().substring(0, 10);

Future<DateTime?> _pickDate(BuildContext context, DateTime initial) {
  final now = DateTime.now();
  return showDatePicker(
    context: context,
    initialDate: initial.isBefore(now) ? now : initial,
    firstDate: now,
    lastDate: DateTime(now.year + 5),
    helpText: 'Review by',
  );
}

/// One belief: what it says, who owns it and when to look again.
class AssumptionCard extends ConsumerWidget {
  const AssumptionCard(this.record, {super.key, required this.projectId});

  final Map<String, dynamic> record;
  final String projectId;

  Future<void> _review(
    BuildContext context,
    WidgetRef ref,
    Map<String, dynamic> changes,
  ) async {
    final api = ref.read(apiProvider);
    final list = getProvider(assumptionsPath(projectId));
    final container = ProviderScope.containerOf(context, listen: false);
    await attempt(
      context,
      () => api.patch('/assumptions/${record['id']}', changes),
    );
    container.invalidate(list);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final open = record['status'] == 'OPEN';
    final date = DateTime.parse(record['reviewDate'] as String);
    final overdue = open && day(date).compareTo(day(DateTime.now())) < 0;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              record['statement'] as String,
              style: Theme.of(context).textTheme.titleSmall,
            ),
            Text((record['elementLabels'] as List).join(', ')),
            Text(
              '${words(record['status'])} · '
              '${words(record['confidence'])} confidence · '
              '${record['owner']} · review by ${day(date)}',
            ),
            if (overdue)
              Text(
                'Review is overdue',
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            Text('Why: ${record['rationale']}'),
            Wrap(
              spacing: 8,
              children: [
                if (open) ...[
                  TextButton(
                    onPressed: () =>
                        _review(context, ref, {'status': 'CONFIRMED'}),
                    child: const Text('Confirmed'),
                  ),
                  TextButton(
                    onPressed: () =>
                        _review(context, ref, {'status': 'REJECTED'}),
                    child: const Text('Proved wrong'),
                  ),
                  TextButton(
                    onPressed: () async {
                      final picked = await _pickDate(context, date);
                      if (picked == null || !context.mounted) return;
                      await _review(context, ref, {'reviewDate': day(picked)});
                    },
                    child: const Text('Move review date'),
                  ),
                ] else
                  TextButton(
                    onPressed: () => _review(context, ref, {'status': 'OPEN'}),
                    child: const Text('Reopen'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// The assumptions about one element, and the form that adds another.
class ElementAssumptions extends ConsumerStatefulWidget {
  const ElementAssumptions({
    super.key,
    required this.projectId,
    required this.versionId,
    required this.elementId,
  });

  final String projectId;
  final String versionId;
  final String elementId;

  @override
  ConsumerState<ElementAssumptions> createState() => _ElementAssumptionsState();
}

class _ElementAssumptionsState extends ConsumerState<ElementAssumptions> {
  final _statement = TextEditingController();
  final _rationale = TextEditingController();
  final _owner = TextEditingController();
  String _level = 'LOW';
  DateTime _date = DateTime.now().add(const Duration(days: 90));
  bool _busy = false;

  String get _path => assumptionsPath(widget.projectId);

  @override
  void dispose() {
    _statement.dispose();
    _rationale.dispose();
    _owner.dispose();
    super.dispose();
  }

  Future<void> _record() async {
    final fields = [_statement, _rationale, _owner];
    if (fields.any((field) => field.text.trim().isEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Give the assumption, why, and who owns it.'),
        ),
      );
      return;
    }
    setState(() => _busy = true);
    final ok = await attempt(
      context,
      () => ref.read(apiProvider).post(
        '/versions/${widget.versionId}/assumptions',
        {
          'elementIds': [widget.elementId],
          'statement': _statement.text.trim(),
          'rationale': _rationale.text.trim(),
          'owner': _owner.text.trim(),
          'confidence': _level,
          'reviewDate': day(_date),
        },
      ),
    );
    if (!mounted) return;
    ref.invalidate(getProvider(_path));
    setState(() => _busy = false);
    if (ok) {
      for (final field in fields) {
        field.clear();
      }
    }
  }

  Widget _field(TextEditingController controller, String label, int limit) =>
      TextField(
        controller: controller,
        maxLength: limit,
        decoration: InputDecoration(labelText: label),
      );

  @override
  Widget build(BuildContext context) {
    final list = ref.watch(getProvider(_path));
    final records = [
      for (final r in list.value as List? ?? const [])
        if ((r['elementIds'] as List).contains(widget.elementId))
          r as Map<String, dynamic>,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Heading('Assumptions'),
        if (list.hasError) Text('${list.error}'),
        for (final record in records)
          SizedBox(
            width: double.infinity,
            child: AssumptionCard(record, projectId: widget.projectId),
          ),
        _field(_statement, 'What is assumed', 1000),
        _field(_rationale, 'Why it is believed', 2000),
        _field(_owner, 'Owner', 120),
        Wrap(
          spacing: 12,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 220,
              child: DropdownButtonFormField<String>(
                initialValue: _level,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Confidence'),
                items: [
                  for (final level in _confidence)
                    DropdownMenuItem(value: level, child: Text(words(level))),
                ],
                onChanged: (v) => _level = v!,
              ),
            ),
            TextButton.icon(
              icon: const Icon(Icons.event),
              label: Text('Review by ${day(_date)}'),
              onPressed: () async {
                final picked = await _pickDate(context, _date);
                if (picked != null && mounted) setState(() => _date = picked);
              },
            ),
            OutlinedButton(
              onPressed: _busy ? null : _record,
              child: const Text('Add assumption'),
            ),
          ],
        ),
      ],
    );
  }
}

/// Every assumption of a project, the soonest review first.
class AssumptionsScreen extends ConsumerWidget {
  const AssumptionsScreen({super.key, required this.projectId});

  final String projectId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = getProvider(assumptionsPath(projectId));
    return Scaffold(
      appBar: AppBar(title: const Text('Assumptions')),
      body: AsyncView(
        value: ref.watch(path),
        onRetry: () => ref.invalidate(path),
        builder: (data) => PageBody(
          children: [
            if ((data as List).isEmpty)
              const Text(
                'Nothing assumed yet. Add one from the evidence button of a '
                'component or relationship.',
              ),
            for (final record in data)
              AssumptionCard(
                record as Map<String, dynamic>,
                projectId: projectId,
              ),
          ],
        ),
      ),
    );
  }
}
