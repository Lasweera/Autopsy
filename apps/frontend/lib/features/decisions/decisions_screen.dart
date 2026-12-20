import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../investigations/report_buttons.dart';
import 'decision_form.dart';
import 'replay_screen.dart';

/// What was decided, why, and whether it still stands.
class DecisionsScreen extends ConsumerWidget {
  const DecisionsScreen({super.key, required this.projectId});

  final String projectId;

  String get _path => '/projects/$projectId/decisions';

  Future<void> _set(
    BuildContext context,
    WidgetRef ref,
    Object? id,
    Map<String, dynamic> change,
  ) async {
    final api = ref.read(apiProvider);
    await attempt(context, () => api.patch('/decisions/$id', change));
    if (context.mounted) ref.invalidate(getProvider(_path));
  }

  Future<void> _new(BuildContext context, WidgetRef ref) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => DecisionForm(projectId: projectId),
      ),
    );
    if (context.mounted) ref.invalidate(getProvider(_path));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Decisions')),
    body: AsyncView(
      value: ref.watch(getProvider(_path)),
      onRetry: () => ref.invalidate(getProvider(_path)),
      builder: (data) {
        final decisions = (data as List).cast<Map<String, dynamic>>();
        return PageBody(
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton.icon(
                icon: const Icon(Icons.add),
                label: const Text('Record a decision'),
                onPressed: () => _new(context, ref),
              ),
            ),
            if (decisions.isEmpty) const Text('No decisions recorded yet.'),
            for (final decision in decisions)
              _card(context, ref, decision, decisions),
          ],
        );
      },
    ),
  );

  Widget _card(
    BuildContext context,
    WidgetRef ref,
    Map<String, dynamic> record,
    List<Map<String, dynamic>> all,
  ) {
    final id = record['id'];
    final status = record['status'];
    final successors = [
      for (final other in all)
        if (other['status'] == 'ACCEPTED' && other['id'] != id) other,
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              record['title'] as String,
              style: Theme.of(context).textTheme.titleSmall,
            ),
            Text(words(status)),
            Text(record['decision'] as String),
            Text('Review when: ${record['reviewCondition']}'),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (status == 'PROPOSED') ...[
                  FilledButton(
                    onPressed: () =>
                        _set(context, ref, id, {'status': 'ACCEPTED'}),
                    child: const Text('Accept'),
                  ),
                  TextButton(
                    onPressed: () =>
                        _set(context, ref, id, {'status': 'REJECTED'}),
                    child: const Text('Reject'),
                  ),
                ],
                if (status == 'ACCEPTED' && successors.isNotEmpty)
                  PopupMenuButton<Object>(
                    tooltip: 'Replace with another decision',
                    onSelected: (other) => _set(context, ref, id, {
                      'status': 'SUPERSEDED',
                      'supersededById': other,
                    }),
                    itemBuilder: (_) => [
                      for (final other in successors)
                        PopupMenuItem(
                          value: other['id'] as Object,
                          child: Text(other['title'] as String),
                        ),
                    ],
                    child: const Padding(
                      padding: EdgeInsets.all(8),
                      child: Text('Superseded by…'),
                    ),
                  ),
                TextButton(
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => ReplayScreen(
                        id: id as String,
                        title: record['title'] as String,
                      ),
                    ),
                  ),
                  child: const Text('Review again'),
                ),
                ReportButtons(path: '/decisions/$id/report'),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
