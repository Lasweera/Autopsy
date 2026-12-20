import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../assumptions/assumptions.dart';
import '../decisions/decisions_screen.dart';
import '../imports/import_screen.dart';
import '../versions/version_screen.dart';

/// A project's versions, and the way to get a new draft.
class ProjectScreen extends ConsumerWidget {
  const ProjectScreen({super.key, required this.id, required this.name});

  final String id;
  final String name;

  String get _path => '/projects/$id/versions';

  Future<void> _open(BuildContext context, WidgetRef ref, Widget screen) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => screen),
    );
    if (context.mounted) ref.invalidate(getProvider(_path));
  }

  Future<void> _newDraft(BuildContext context, WidgetRef ref) async {
    final api = ref.read(apiProvider);
    String? draft;
    await attempt(context, () async {
      draft = (await api.post(_path))['id'] as String;
    });
    if (draft == null || !context.mounted) return;
    ref.invalidate(getProvider(_path));
    await _open(context, ref, VersionScreen(projectId: id, versionId: draft!));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: Text(name)),
    body: AsyncView(
      value: ref.watch(getProvider(_path)),
      onRetry: () => ref.invalidate(getProvider(_path)),
      builder: (data) {
        final versions = (data as List).cast<Map<String, dynamic>>();
        final hasDraft = versions.any((v) => v['status'] == 'DRAFT');
        return PageBody(
          children: [
            Wrap(
              spacing: 12,
              children: [
                FilledButton.icon(
                  icon: const Icon(Icons.upload_file),
                  label: const Text('Import Compose file'),
                  onPressed: hasDraft
                      ? null
                      : () => _open(context, ref, ImportScreen(projectId: id)),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.add),
                  label: const Text('New empty draft'),
                  onPressed: hasDraft ? null : () => _newDraft(context, ref),
                ),
              ],
            ),
            if (hasDraft)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Publish or discard the draft before starting another.',
                ),
              ),
            const Heading('Records'),
            Wrap(
              spacing: 12,
              children: [
                OutlinedButton.icon(
                  icon: const Icon(Icons.gavel),
                  label: const Text('Decisions'),
                  onPressed: () =>
                      _open(context, ref, DecisionsScreen(projectId: id)),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.help_outline),
                  label: const Text('Assumptions'),
                  onPressed: () =>
                      _open(context, ref, AssumptionsScreen(projectId: id)),
                ),
              ],
            ),
            const Heading('Versions'),
            if (versions.isEmpty)
              const Text(
                'No versions yet. Import a Compose file or start an empty draft.',
              ),
            for (final version in versions)
              Card(
                child: ListTile(
                  leading: Icon(
                    version['status'] == 'DRAFT'
                        ? Icons.edit_note
                        : Icons.lock_outline,
                  ),
                  title: Text(
                    version['status'] == 'DRAFT'
                        ? 'Draft'
                        : 'Version ${version['number']}',
                  ),
                  subtitle: Text(version['changeSummary'] as String? ?? ''),
                  onTap: () => _open(
                    context,
                    ref,
                    VersionScreen(
                      projectId: id,
                      versionId: version['id'] as String,
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    ),
  );
}
