import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../assumptions/assumptions.dart';
import '../decisions/decisions_screen.dart';
import '../evidence/project_evidence_screen.dart';
import '../imports/import_screen.dart';
import '../versions/version_screen.dart';
import 'overview_card.dart';
import 'collector_tokens_screen.dart';
import 'experiments_screen.dart';
import 'policies_screen.dart';
import 'reports_screen.dart';
import 'settings_screen.dart';

/// A project's versions, and the way to get a new draft.
class ProjectScreen extends ConsumerWidget {
  const ProjectScreen({super.key, required this.id, required this.name});

  final String id;
  final String name;

  String get _path => '/projects/$id/versions';
  String get _overviewPath => '/projects/$id/overview';

  Future<void> _open(BuildContext context, WidgetRef ref, Widget screen) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => screen),
    );
    if (!context.mounted) return;
    ref.invalidate(getProvider(_path));
    ref.invalidate(getProvider(_overviewPath));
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
  Widget build(BuildContext context, WidgetRef ref) {
    final overview =
        ref.watch(getProvider(_overviewPath)).value as Map<String, dynamic>?;
    return Scaffold(
      appBar: AppBar(
        title: Text(overview?['name'] as String? ?? name),
        actions: [
          if (overview != null)
            IconButton(
              tooltip: 'Project settings',
              icon: const Icon(Icons.settings_outlined),
              onPressed: () => _open(
                context,
                ref,
                ProjectSettingsScreen(id: id, overview: overview),
              ),
            ),
        ],
      ),
      body: AsyncView(
        value: ref.watch(getProvider(_path)),
        onRetry: () => ref.invalidate(getProvider(_path)),
        builder: (data) {
          final versions = (data as List).cast<Map<String, dynamic>>();
          final hasDraft = versions.any((v) => v['status'] == 'DRAFT');
          return PageBody(
            children: [
              if (overview != null) OverviewCard(overview: overview),
              Wrap(
                spacing: 12,
                children: [
                  FilledButton.icon(
                    icon: const Icon(Icons.upload_file),
                    label: const Text('Import a file'),
                    onPressed: hasDraft
                        ? null
                        : () =>
                              _open(context, ref, ImportScreen(projectId: id)),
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
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    icon: const Icon(Icons.fact_check_outlined),
                    label: const Text('Evidence'),
                    onPressed: () => _open(
                      context,
                      ref,
                      ProjectEvidenceScreen(
                        projectId: id,
                        versionId: versions.firstOrNull?['id'] as String?,
                      ),
                    ),
                  ),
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
                  OutlinedButton.icon(
                    icon: const Icon(Icons.rule),
                    label: const Text('Policies'),
                    onPressed: () =>
                        _open(context, ref, PoliciesScreen(projectId: id)),
                  ),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.science_outlined),
                    label: const Text('Experiments'),
                    onPressed: () => _open(
                      context,
                      ref,
                      ExperimentsScreen(
                        projectId: id,
                        versionId:
                            versions
                                    .where((v) => v['status'] == 'PUBLISHED')
                                    .firstOrNull?['id']
                                as String?,
                      ),
                    ),
                  ),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.vpn_key_outlined),
                    label: const Text('Trace collector'),
                    onPressed: () => _open(
                      context,
                      ref,
                      CollectorTokensScreen(projectId: id),
                    ),
                  ),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.description_outlined),
                    label: const Text('Reports'),
                    onPressed: () =>
                        _open(context, ref, ReportsScreen(projectId: id)),
                  ),
                ],
              ),
              const Heading('Versions'),
              if (versions.isEmpty)
                const Text(
                  'No versions yet. Import a file or start an empty draft.',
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
}
