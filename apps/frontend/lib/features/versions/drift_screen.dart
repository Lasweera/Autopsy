import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// What this version says that the newest published one does not.
class DriftScreen extends ConsumerWidget {
  const DriftScreen({super.key, required this.versionId});

  final String versionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final drift = getProvider('/versions/$versionId/drift');
    return Scaffold(
      appBar: AppBar(title: const Text('Drift from the published version')),
      body: AsyncView(
        value: ref.watch(drift),
        onRetry: () => ref.invalidate(drift),
        builder: (data) {
          final d = data as Map<String, dynamic>;
          return PageBody(
            children: [
              Text(
                'Compared with version ${d['baselineNumber']}. Components '
                'are matched by type and name, and relationships by their '
                'ends. Criticality, descriptions and verification are '
                'yours to set, so they are not drift.',
              ),
              const SizedBox(height: 12),
              if (d['inSync'] == true)
                const Text('No drift: this reads the same as the baseline.'),
              _group('New in this reading', d['added']),
              _group('Missing from this reading', d['removed']),
              _group('Changed', d['changed']),
              if ((d['ambiguous'] as List).isNotEmpty)
                Text(
                  'Not matched, because the name is used twice: '
                  '${(d['ambiguous'] as List).join(', ')}.',
                ),
            ],
          );
        },
      ),
    );
  }

  Widget _group(String title, dynamic items) {
    final list = (items as List).cast<Map<String, dynamic>>();
    if (list.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Heading('$title (${list.length})'),
        for (final item in list)
          Card(
            child: ListTile(
              title: Text(item['label'] as String),
              subtitle: item['changes'] == null
                  ? null
                  : Text(
                      [
                        for (final c in (item['changes'] as List))
                          '${c['field']}: ${c['before']} → ${c['after']}',
                      ].join('\n'),
                    ),
            ),
          ),
      ],
    );
  }
}
