import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

/// Past this, a record is marked as worth looking at again.
const _oldAfterDays = 180;

/// Every record in the project, with what it is about and how old it is.
class ProjectEvidenceScreen extends ConsumerStatefulWidget {
  const ProjectEvidenceScreen({
    super.key,
    required this.projectId,
    this.versionId,
  });

  final String projectId;

  /// The newest version, whose names label the records.
  final String? versionId;

  @override
  ConsumerState<ProjectEvidenceScreen> createState() =>
      _ProjectEvidenceScreenState();
}

class _ProjectEvidenceScreenState extends ConsumerState<ProjectEvidenceScreen> {
  bool _showRetired = false;

  Map<String, String> _names(Map<String, dynamic>? graph) {
    final names = <String, String>{
      for (final n in graph?['nodes'] as List? ?? const [])
        n['id'] as String: n['name'] as String,
    };
    for (final e in graph?['edges'] as List? ?? const []) {
      names[e['id'] as String] =
          '${names[e['sourceNodeId']]} → ${names[e['targetNodeId']]}';
    }
    return names;
  }

  String _age(String createdAt) {
    final days = DateTime.now().difference(DateTime.parse(createdAt)).inDays;
    final said = switch (days) {
      <= 0 => 'recorded today',
      1 => 'recorded yesterday',
      _ => 'recorded $days days ago',
    };
    return days > _oldAfterDays ? '$said, check it still holds' : said;
  }

  @override
  Widget build(BuildContext context) {
    final list = getProvider('/projects/${widget.projectId}/evidence');
    final names = _names(
      widget.versionId == null
          ? null
          : ref.watch(getProvider('/versions/${widget.versionId}/graph')).value
                as Map<String, dynamic>?,
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Evidence')),
      body: AsyncView(
        value: ref.watch(list),
        onRetry: () => ref.invalidate(list),
        builder: (data) {
          final all = (data as List).cast<Map<String, dynamic>>();
          final shown = [
            for (final r in all)
              if (_showRetired || r['retiredAt'] == null) r,
          ];
          return PageBody(
            children: [
              if (all.isEmpty)
                const Text(
                  'Nothing recorded yet. Open a version and record evidence '
                  'on a component or relationship.',
                ),
              if (all.any((r) => r['retiredAt'] != null))
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Show retired records'),
                  value: _showRetired,
                  onChanged: (v) => setState(() => _showRetired = v),
                ),
              for (final r in shown)
                Card(
                  child: ListTile(
                    title: Text(r['summary'] as String),
                    subtitle: Text(
                      [
                        names[r['elementId']] ?? 'Not in the newest version',
                        '${words(r['stance'])} · ${words(r['kind'])} · '
                            '${_age(r['createdAt'] as String)}'
                            '${r['retiredAt'] == null ? '' : ' · Retired'}',
                        ?r['source'] as String?,
                      ].join('\n'),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
