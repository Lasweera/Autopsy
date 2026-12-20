import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../investigations/report_buttons.dart';

/// Every report the project can export, newest first.
class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key, required this.projectId});

  final String projectId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/projects/$projectId/reports';
    return Scaffold(
      appBar: AppBar(title: const Text('Reports')),
      body: AsyncView(
        value: ref.watch(getProvider(path)),
        onRetry: () => ref.invalidate(getProvider(path)),
        builder: (data) {
          final reports = (data as List).cast<Map<String, dynamic>>();
          return PageBody(
            children: [
              if (reports.isEmpty)
                const Text(
                  'No reports yet. Investigate a version, run a scenario or '
                  'record a decision.',
                ),
              for (final report in reports)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(report['title'] as String),
                        Text(
                          '${words(report['kind'])}, '
                          '${(report['createdAt'] as String).split('T').first}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 8),
                        ReportButtons(path: report['path'] as String),
                      ],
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
