import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../graph/graph_screen.dart';
import 'explain_finding.dart';
import 'impact_paths.dart';
import 'report_buttons.dart';

const _severityIcons = {
  'CRITICAL': Icons.dangerous_outlined,
  'HIGH': Icons.error_outline,
  'MEDIUM': Icons.warning_amber,
  'LOW': Icons.info_outline,
};

/// The findings of one investigation.
class InvestigationScreen extends ConsumerStatefulWidget {
  const InvestigationScreen({
    super.key,
    required this.id,
    required this.versionId,
  });

  final String id;
  final String versionId;

  @override
  ConsumerState<InvestigationScreen> createState() =>
      _InvestigationScreenState();
}

class _InvestigationScreenState extends ConsumerState<InvestigationScreen> {
  String? _severity;

  @override
  Widget build(BuildContext context) {
    final findings = getProvider(
      '/investigations/${widget.id}/findings?limit=200',
    );
    final graph = getProvider('/versions/${widget.versionId}/graph');
    final nodes = ref.watch(graph).value?['nodes'] as List?;
    return Scaffold(
      appBar: AppBar(title: const Text('Findings')),
      body: AsyncView(
        value: ref.watch(findings),
        onRetry: () => ref.invalidate(findings),
        builder: (data) {
          if (nodes == null) {
            return AsyncView(
              value: ref.watch(graph),
              onRetry: () => ref.invalidate(graph),
              builder: (_) => const SizedBox.shrink(),
            );
          }
          final all = (data as List).cast<Map<String, dynamic>>();
          final names = {
            for (final n in nodes) n['id'] as String: n['name'] as String,
          };
          final shown = all.where(
            (f) => _severity == null || f['severity'] == _severity,
          );
          return PageBody(
            children: [
              const Text(
                'Modelled results from the declared architecture, not a live '
                'test. No finding means no rule fired, not that the system is '
                'safe.',
              ),
              const SizedBox(height: 12),
              ReportButtons(path: '/investigations/${widget.id}/report'),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: [
                  for (final severity in _severityIcons.keys)
                    if (all.any((f) => f['severity'] == severity))
                      FilterChip(
                        label: Text(
                          '${words(severity)} '
                          '(${all.where((f) => f['severity'] == severity).length})',
                        ),
                        selected: _severity == severity,
                        onSelected: (on) =>
                            setState(() => _severity = on ? severity : null),
                      ),
                ],
              ),
              if (all.isEmpty) const Text('No rule fired.'),
              for (final finding in shown) _finding(finding, names),
            ],
          );
        },
      ),
    );
  }

  Widget _finding(Map<String, dynamic> finding, Map<String, String> names) {
    final confidence = finding['confidence'] as Map<String, dynamic>;
    final evidence = (finding['evidence'] as List).cast<Map<String, dynamic>>();
    final graph = ref.read(getProvider('/versions/${widget.versionId}/graph'));
    final edges = {
      for (final e in graph.value?['edges'] as List? ?? []) e['id']: e,
    };
    String link(Object? id) {
      final edge = edges[id];
      return edge == null
          ? '$id'
          : '${names[edge['sourceNodeId']]} → ${names[edge['targetNodeId']]}';
    }

    Widget bullets(String title, Iterable<String> lines) => lines.isEmpty
        ? const SizedBox.shrink()
        : Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Heading(title),
              for (final line in lines) Text('• $line'),
            ],
          );

    final paths = finding['paths'] as List;
    return Card(
      child: ExpansionTile(
        key: PageStorageKey(finding['key']),
        leading: Icon(_severityIcons[finding['severity']]),
        title: Text(finding['title'] as String),
        subtitle: Text(
          '${words(finding['severity'])} · analysis confidence '
          '${((confidence['value'] as num) * 100).round()}%',
        ),
        childrenPadding: const EdgeInsets.all(16),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(finding['summary'] as String),
          ExplainFinding(
            investigationId: widget.id,
            findingKey: finding['key'] as String,
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            icon: const Icon(Icons.account_tree_outlined),
            label: const Text('Show on graph'),
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute<void>(
                builder: (_) => GraphScreen(
                  versionId: widget.versionId,
                  highlight: GraphHighlight.paths(
                    finding['title'] as String,
                    paths,
                    // Only these two rules are about one failing component.
                    originId:
                        const {
                          'AA-SPOF-001',
                          'AA-SHARED-001',
                        }.contains(finding['ruleId'])
                        ? (finding['nodeIds'] as List).first as String
                        : null,
                    nodeIds: finding['nodeIds'] as List,
                    edgeIds: finding['edgeIds'] as List,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text('Why this severity: ${finding['severityRationale']}'),
          Text('Confidence: ${confidence['reason']}'),
          if (paths.isNotEmpty) ...[
            const Heading('Failure impact path'),
            ImpactPaths(paths: paths, names: names),
          ],
          bullets('Evidence', [
            for (final e in evidence)
              '${link(e['edgeId'])}: ${statusLabel(e['verificationStatus'])}'
                  '${e['sourceReference'] == null ? '' : ', from ${e['sourceReference']}'}',
          ]),
          bullets('Assumptions', (finding['assumptions'] as List).cast()),
          bullets('Limitations', (finding['limitations'] as List).cast()),
          bullets('Next steps', (finding['recommendations'] as List).cast()),
          Heading('Rule'),
          Text('${finding['ruleId']} version ${finding['ruleVersion']}'),
        ],
      ),
    );
  }
}
