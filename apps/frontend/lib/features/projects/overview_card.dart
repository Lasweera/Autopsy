import 'package:flutter/material.dart';

import '../../core/labels.dart';

/// The newest version and investigation at a glance.
class OverviewCard extends StatelessWidget {
  const OverviewCard({super.key, required this.overview});

  final Map<String, dynamic> overview;

  @override
  Widget build(BuildContext context) {
    final version = overview['latestVersion'] as Map<String, dynamic>?;
    final run = overview['lastInvestigation'] as Map<String, dynamic>?;
    final found = (run?['findingsBySeverity'] as Map<String, dynamic>?) ?? {};
    final lines = [
      if (overview['archivedAt'] != null) 'Archived.',
      if (overview['description'] case final String text when text.isNotEmpty)
        text,
      if (version != null)
        '${version['status'] == 'DRAFT' ? 'Draft' : 'Version ${version['number']}'}: '
            '${version['components']} components, '
            '${version['relationships']} relationships, '
            '${version['unconfirmed']} not confirmed.',
      if (run == null)
        'Not investigated yet.'
      else
        'Last investigation, of version ${run['versionNumber']}: '
            '${found.isEmpty ? 'no findings' : [
                    for (final severity in ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'])
                      if (found[severity] != null) '${found[severity]} ${words(severity).toLowerCase()}',
                  ].join(', ')}.',
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final line in lines) Text(line),
            if (overview['recentActivity'] case final List<dynamic> recent
                when recent.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                'Recent activity',
                style: Theme.of(context).textTheme.titleSmall,
              ),
              for (final item in recent)
                Text(
                  '${(item['at'] as String).split('T').first}  ${item['what']}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
            ],
          ],
        ),
      ),
    );
  }
}
