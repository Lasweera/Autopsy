import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../investigations/report_buttons.dart';
import 'report_preview_screen.dart';

/// Every report the project can export, newest first.
class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key, required this.projectId});

  final String projectId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final path = '/projects/$projectId/reports';
    final savedPath = '/projects/$projectId/saved-reports';
    final saved =
        (ref.watch(getProvider(savedPath)).value as List?) ?? const [];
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
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            OutlinedButton.icon(
                              icon: const Icon(Icons.visibility_outlined),
                              label: const Text('Preview'),
                              onPressed: () async {
                                await Navigator.push(
                                  context,
                                  MaterialPageRoute<void>(
                                    builder: (_) => ReportPreviewScreen(
                                      projectId: projectId,
                                      kind: report['kind'] as String,
                                      path: report['path'] as String,
                                    ),
                                  ),
                                );
                                if (context.mounted) {
                                  ref.invalidate(getProvider(savedPath));
                                }
                              },
                            ),
                            ReportButtons(path: report['path'] as String),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              if (saved.isNotEmpty) const Heading('Saved copies'),
              for (final copy in saved.cast<Map<String, dynamic>>())
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(copy['fileName'] as String),
                  subtitle: Text(
                    '${words(copy['kind'])}, saved '
                    '${(copy['createdAt'] as String).split('T').first}',
                  ),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          SavedReportScreen(id: copy['id'] as String),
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
