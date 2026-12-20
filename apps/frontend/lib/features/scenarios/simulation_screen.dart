import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../graph/graph_screen.dart';
import '../versions/version_screen.dart';

/// Baseline against scenario, always labelled as modelled.
class SimulationScreen extends ConsumerWidget {
  const SimulationScreen({
    super.key,
    required this.run,
    required this.projectId,
    required this.versionId,
  });

  final Map<String, dynamic> run;
  final String projectId;
  final String versionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final result = run['result'] as Map<String, dynamic>;
    final names = (result['names'] as Map).cast<String, String>();
    final comparison = result['comparison'] as Map<String, dynamic>;
    final changes = (result['changes'] as List).cast<String>();

    List<Widget> lines(String title, Iterable<String> items) => [
      Heading(title),
      if (items.isEmpty) const Text('None.'),
      for (final item in items) Text('• $item'),
    ];

    List<Widget> side(String title, String key) {
      final data = result[key] as Map<String, dynamic>;
      final affected = (data['affected'] as List).cast<Map<String, dynamic>>();
      final backlog = data['backlog'] as Map<String, dynamic>?;
      final failed = (data['failedNodeIds'] as List).cast<String>();
      return [
        Heading('$title: ${affected.length} affected'),
        for (final a in affected)
          Text(
            '• ${names[a['nodeId']]}: ${words(a['outcome'])} '
            '(${(a['pathNodeIds'] as List).map((id) => names[id]).join(' → ')})',
          ),
        if (backlog != null)
          Text(
            'About ${backlog['messages']} messages waiting'
            '${backlog['fullAfterSeconds'] == null ? '' : ', full after about ${backlog['fullAfterSeconds']} s'}',
          ),
        if (failed.isNotEmpty || affected.isNotEmpty)
          TextButton.icon(
            icon: const Icon(Icons.account_tree_outlined),
            label: Text('$title on graph'),
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute<void>(
                builder: (_) => GraphScreen(
                  versionId: versionId,
                  highlight: GraphHighlight.paths(
                    '$title: ${result['failure']}',
                    affected,
                    originId: failed.length == 1 ? failed.first : null,
                    nodeIds: failed,
                  ),
                ),
              ),
            ),
          ),
      ];
    }

    String titles(dynamic finding) => finding['title'] as String;

    return Scaffold(
      appBar: AppBar(title: const Text('Scenario result')),
      body: PageBody(
        children: [
          Card(
            child: ListTile(
              leading: const Icon(Icons.science_outlined),
              title: Text('${result['label']}: ${result['failure']}'),
              subtitle: const Text('Modelled result, not a live test.'),
            ),
          ),
          ...lines('Changes tried', changes),
          ...lines(
            'Assumptions',
            (result['assumptions'] as List).cast<String>(),
          ),
          ...side('Baseline', 'baseline'),
          ...side('Scenario', 'scenario'),
          ...lines('No longer affected', [
            for (final id in comparison['noLongerAffected'] as List)
              '${names[id]}',
          ]),
          ...lines('Newly affected', [
            for (final id in comparison['newlyAffected'] as List)
              '${names[id]}',
          ]),
          ...lines(
            'Findings no longer raised',
            (comparison['findingsResolved'] as List).map(titles),
          ),
          ...lines(
            'New findings',
            (comparison['findingsAdded'] as List).map(titles),
          ),
          ...lines('Changed findings', [
            for (final c in comparison['findingsChanged'] as List)
              '${c['after']['title']}: was ${words(c['before']['severity'])}, '
                  'now ${words(c['after']['severity'])}',
          ]),
          ...lines(
            'Limitations',
            (result['limitations'] as List).cast<String>(),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                icon: const Icon(Icons.copy),
                label: const Text('Copy report'),
                onPressed: () async {
                  final api = ref.read(apiProvider);
                  final messenger = ScaffoldMessenger.of(context);
                  await attempt(context, () async {
                    final report = await api.get(
                      '/simulations/${run['id']}/report',
                    );
                    await Clipboard.setData(
                      ClipboardData(text: report['markdown'] as String),
                    );
                    messenger.showSnackBar(
                      const SnackBar(content: Text('Report copied.')),
                    );
                  });
                },
              ),
              if (changes.isNotEmpty)
                OutlinedButton(
                  onPressed: () async {
                    final api = ref.read(apiProvider);
                    final navigator = Navigator.of(context);
                    String? draftId;
                    await attempt(context, () async {
                      final draft = await api.post(
                        '/scenarios/${run['scenarioId']}/draft',
                      );
                      draftId = draft['id'] as String;
                    });
                    if (draftId == null) return;
                    await navigator.push(
                      MaterialPageRoute<void>(
                        builder: (_) => VersionScreen(
                          projectId: projectId,
                          versionId: draftId!,
                        ),
                      ),
                    );
                  },
                  child: const Text('Accept as new draft'),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
