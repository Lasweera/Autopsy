import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

const _templates = {
  'STOP_DEPENDENCY': 'Stop the dependency',
  'ADD_LATENCY': 'Make the dependency slower',
};

const _verdicts = {
  'AGREES': 'Matches the model',
  'DIFFERS': 'Differs from the model',
  'NOT_COMPARABLE': 'Cannot be compared with the model',
};

/// Measurements on stand-in services, kept apart from simulations. A run is
/// requested here, approved by an administrator, and carried out by a separate
/// runner that only the server's owner starts.
class ExperimentsScreen extends ConsumerWidget {
  const ExperimentsScreen({
    super.key,
    required this.projectId,
    required this.versionId,
  });

  final String projectId;

  /// The newest published version, which an experiment is built from.
  final String? versionId;

  String get _path => '/projects/$projectId/experiments';

  Future<void> _change(
    BuildContext context,
    WidgetRef ref,
    Future<dynamic> Function(ApiClient api) send,
  ) async {
    final api = ref.read(apiProvider);
    await attempt(context, () => send(api));
    if (context.mounted) ref.invalidate(getProvider(_path));
  }

  Future<void> _request(BuildContext context, WidgetRef ref) async {
    final version = versionId;
    if (version == null) return;
    final body = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => _RequestDialog(versionId: version),
    );
    if (body == null || !context.mounted) return;
    await _change(
      context,
      ref,
      (api) => api.post('/versions/$version/experiments', body),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = ref.watch(getProvider('/experiments/status'));
    final enabled = status.value?['enabled'] == true;
    return Scaffold(
      appBar: AppBar(title: const Text('Experiments')),
      body: AsyncView(
        value: ref.watch(getProvider(_path)),
        onRetry: () => ref.invalidate(getProvider(_path)),
        builder: (data) {
          final experiments = (data as List).cast<Map<String, dynamic>>();
          return PageBody(
            children: [
              const Text(
                'An experiment measures one dependency on stand-in services '
                'shaped like it, with the numbers you set. It tests the '
                'pattern, not your software. Nothing runs until an '
                'administrator approves it.',
              ),
              const SizedBox(height: 12),
              if (!enabled)
                const Card(
                  child: ListTile(
                    leading: Icon(Icons.info_outline),
                    title: Text('Experiments are switched off on this server'),
                    subtitle: Text(
                      'The server owner turns them on, and starts the runner '
                      'on a machine set aside for it.',
                    ),
                  ),
                ),
              if (versionId == null)
                const Text('Publish a version to test part of it.'),
              if (enabled && versionId != null)
                Align(
                  alignment: Alignment.centerLeft,
                  child: FilledButton.icon(
                    icon: const Icon(Icons.science_outlined),
                    label: const Text('Plan an experiment'),
                    onPressed: () => _request(context, ref),
                  ),
                ),
              if (experiments.isEmpty) const Text('No experiments yet.'),
              for (final experiment in experiments)
                _ExperimentCard(
                  experiment: experiment,
                  onAct: (action) => _change(
                    context,
                    ref,
                    (api) =>
                        api.post('/experiments/${experiment['id']}/$action'),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _ExperimentCard extends StatelessWidget {
  const _ExperimentCard({required this.experiment, required this.onAct});

  final Map<String, dynamic> experiment;
  final void Function(String action) onAct;

  @override
  Widget build(BuildContext context) {
    final plan = experiment['plan'] as Map<String, dynamic>;
    final result = experiment['result'] as Map<String, dynamic>?;
    final status = experiment['status'] as String;
    final source = (plan['source'] as Map)['name'];
    final target = (plan['target'] as Map)['name'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${_templates[experiment['template']]}: $source → $target',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            Text(
              '${words(status)}'
              '${experiment['selfApproved'] == true ? ' · approved by its own requester' : ''}'
              '${experiment['errorCode'] != null ? ' · ${words(experiment['errorCode'])}' : ''}',
            ),
            if (status == 'DRAFT') ...[
              const SizedBox(height: 8),
              Text('What will happen', style: _small(context)),
              for (final step in (plan['steps'] as List)) Text('• $step'),
              Text(
                'The model predicts: ${plan['prediction'] == null ? 'no effect' : words(plan['prediction'])}.',
              ),
            ],
            if (result != null) ...[
              const SizedBox(height: 8),
              Text(_verdicts[result['verdict']] ?? '', style: _small(context)),
              Text(result['summary'] as String),
              Text('Before: ${_stats(result['baseline'])}'),
              Text('After: ${_stats(result['fault'])}'),
              Text(
                result['notice'] as String,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            const SizedBox(height: 4),
            Wrap(
              spacing: 8,
              children: [
                if (status == 'DRAFT') ...[
                  FilledButton(
                    onPressed: () => onAct('approve'),
                    child: const Text('Approve'),
                  ),
                  OutlinedButton(
                    onPressed: () => onAct('reject'),
                    child: const Text('Reject'),
                  ),
                ],
                if (status == 'DRAFT' || status == 'QUEUED')
                  TextButton(
                    onPressed: () => onAct('cancel'),
                    child: const Text('Cancel'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  TextStyle? _small(BuildContext context) => Theme.of(
    context,
  ).textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600);

  String _stats(dynamic s) {
    final m = s as Map<String, dynamic>;
    return '${m['ok']} of ${m['requests']} answered, ${m['failed']} failed, '
        'slowest ${m['p95Ms']} ms';
  }
}

class _RequestDialog extends ConsumerStatefulWidget {
  const _RequestDialog({required this.versionId});

  final String versionId;

  @override
  ConsumerState<_RequestDialog> createState() => _RequestDialogState();
}

class _RequestDialogState extends ConsumerState<_RequestDialog> {
  final _form = GlobalKey<FormState>();
  final _requests = TextEditingController(text: '20');
  final _timeout = TextEditingController(text: '1000');
  final _retries = TextEditingController(text: '0');
  final _latency = TextEditingController(text: '300');
  String? _edge;
  String _template = 'STOP_DEPENDENCY';
  bool _fallback = false;

  @override
  void dispose() {
    _requests.dispose();
    _timeout.dispose();
    _retries.dispose();
    _latency.dispose();
    super.dispose();
  }

  String? _number(String? v, int min, int max) {
    final n = int.tryParse(v ?? '');
    return n == null || n < min || n > max
        ? 'A number from $min to $max'
        : null;
  }

  @override
  Widget build(BuildContext context) {
    final graph = ref.watch(getProvider('/versions/${widget.versionId}/graph'));
    final nodes = {
      for (final n in (graph.value?['nodes'] as List? ?? const []))
        (n as Map)['id']: n['name'],
    };
    final edges = (graph.value?['edges'] as List? ?? const [])
        .cast<Map<String, dynamic>>();
    return AlertDialog(
      title: const Text('Plan an experiment'),
      content: SizedBox(
        width: 420,
        child: Form(
          key: _form,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: _edge,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Dependency'),
                  validator: (v) => v == null ? 'Choose one' : null,
                  items: [
                    for (final e in edges)
                      DropdownMenuItem(
                        value: e['id'] as String,
                        child: Text(
                          '${nodes[e['sourceNodeId']]} → ${nodes[e['targetNodeId']]}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: (v) => setState(() => _edge = v),
                ),
                DropdownButtonFormField<String>(
                  initialValue: _template,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Test'),
                  items: [
                    for (final t in _templates.entries)
                      DropdownMenuItem(value: t.key, child: Text(t.value)),
                  ],
                  onChanged: (v) => setState(() => _template = v!),
                ),
                if (_template == 'ADD_LATENCY')
                  TextFormField(
                    controller: _latency,
                    decoration: const InputDecoration(
                      labelText: 'Added delay (ms)',
                    ),
                    validator: (v) => _number(v, 10, 2000),
                  ),
                TextFormField(
                  controller: _requests,
                  decoration: const InputDecoration(labelText: 'Requests'),
                  validator: (v) => _number(v, 5, 50),
                ),
                TextFormField(
                  controller: _timeout,
                  decoration: const InputDecoration(labelText: 'Timeout (ms)'),
                  validator: (v) => _number(v, 100, 5000),
                ),
                TextFormField(
                  controller: _retries,
                  decoration: const InputDecoration(labelText: 'Retries'),
                  validator: (v) => _number(v, 0, 3),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('The caller has a fallback'),
                  value: _fallback,
                  onChanged: (v) => setState(() => _fallback = v),
                ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (!_form.currentState!.validate()) return;
            Navigator.pop(context, {
              'edgeId': _edge,
              'template': _template,
              'parameters': {
                'requests': int.parse(_requests.text),
                'timeoutMs': int.parse(_timeout.text),
                'retries': int.parse(_retries.text),
                'fallback': _fallback,
                if (_template == 'ADD_LATENCY')
                  'addedLatencyMs': int.parse(_latency.text),
              },
            });
          },
          child: const Text('Plan'),
        ),
      ],
    );
  }
}
