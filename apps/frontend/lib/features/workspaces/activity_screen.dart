import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// Recorded actions in a workspace, for its administrators.
class ActivityScreen extends ConsumerWidget {
  const ActivityScreen({super.key, required this.workspaceId});

  final String workspaceId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final events = getProvider('/workspaces/$workspaceId/activity?limit=100');
    return Scaffold(
      appBar: AppBar(title: const Text('Activity')),
      body: AsyncView(
        value: ref.watch(events),
        onRetry: () => ref.invalidate(events),
        builder: (data) => PageBody(
          children: [
            const Text('The latest 100 recorded actions. Times are UTC.'),
            for (final event in data as List)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  (event['action'] as String).replaceAll(RegExp('[._]'), ' '),
                ),
                subtitle: Text(
                  '${event['actor'] ?? 'Unknown'} · '
                  '${(event['createdAt'] as String).substring(0, 16).replaceFirst('T', ' ')}',
                ),
              ),
          ],
        ),
      ),
    );
  }
}
