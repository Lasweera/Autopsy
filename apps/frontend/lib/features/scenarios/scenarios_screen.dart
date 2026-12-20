import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import 'scenario_form.dart';
import 'simulation_screen.dart';

/// Saved what-if scenarios over one published version.
class ScenariosScreen extends ConsumerWidget {
  const ScenariosScreen({
    super.key,
    required this.projectId,
    required this.versionId,
  });

  final String projectId;
  final String versionId;

  String get _path => '/versions/$versionId/scenarios';

  Future<void> _run(BuildContext context, WidgetRef ref, String id) async {
    final api = ref.read(apiProvider);
    final navigator = Navigator.of(context);
    Map<String, dynamic>? run;
    await attempt(context, () async {
      run = await api.post('/scenarios/$id/simulations');
    });
    if (run == null) return;
    await navigator.push(
      MaterialPageRoute<void>(
        builder: (_) => SimulationScreen(
          run: run!,
          projectId: projectId,
          versionId: versionId,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final graph = getProvider('/versions/$versionId/graph');
    return Scaffold(
      appBar: AppBar(title: const Text('What-if scenarios')),
      body: AsyncView(
        value: ref.watch(graph),
        onRetry: () => ref.invalidate(graph),
        builder: (data) => PageBody(
          children: [
            const Text(
              'Try a change and a failure on a copy. The published version is '
              'not altered.',
            ),
            ScenarioForm(
              versionId: versionId,
              graph: data as Map<String, dynamic>,
              onSaved: (id) async {
                ref.invalidate(getProvider(_path));
                await _run(context, ref, id);
              },
            ),
            const Heading('Saved scenarios'),
            AsyncView(
              value: ref.watch(getProvider(_path)),
              onRetry: () => ref.invalidate(getProvider(_path)),
              builder: (saved) => Column(
                children: [
                  if ((saved as List).isEmpty) const Text('None yet.'),
                  for (final scenario in saved)
                    Card(
                      child: ListTile(
                        title: Text(scenario['name'] as String),
                        trailing: TextButton(
                          onPressed: () =>
                              _run(context, ref, scenario['id'] as String),
                          child: const Text('Run'),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
