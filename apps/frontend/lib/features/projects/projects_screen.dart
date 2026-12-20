import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import '../assumptions/assumptions.dart';
import '../auth/account_screen.dart';
import '../workspaces/members_screen.dart';
import 'project_screen.dart';

class ProjectsScreen extends ConsumerStatefulWidget {
  const ProjectsScreen({super.key});

  @override
  ConsumerState<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends ConsumerState<ProjectsScreen> {
  final _name = TextEditingController();
  String? _workspace;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    final name = _name.text.trim();
    if (name.isEmpty) return;
    final api = ref.read(apiProvider);
    final ok = await attempt(context, () async {
      final workspaces = await api.get('/workspaces') as List<dynamic>;
      await api.post('/projects', {
        'workspaceId': _workspace ?? workspaces.first['id'],
        'name': name,
      });
    });
    if (ok && mounted) {
      _name.clear();
      ref.invalidate(getProvider('/projects?limit=100'));
    }
  }

  @override
  Widget build(BuildContext context) {
    const path = '/projects?limit=100';
    final workspaces =
        (ref.watch(getProvider('/workspaces')).value as List?) ?? const [];
    final chosen = workspaces.any((w) => w['id'] == _workspace)
        ? _workspace
        : workspaces.firstOrNull?['id'] as String?;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Projects'),
        actions: [
          if (chosen != null)
            TextButton(
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => MembersScreen(
                    id: chosen,
                    name:
                        workspaces.firstWhere((w) => w['id'] == chosen)['name']
                            as String,
                  ),
                ),
              ),
              child: const Text('Members'),
            ),
          TextButton(
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute<void>(
                builder: (_) => AccountScreen(
                  workspace:
                      workspaces.where((w) => w['id'] == chosen).firstOrNull
                          as Map<String, dynamic>?,
                ),
              ),
            ),
            child: const Text('Account'),
          ),
          TextButton(
            onPressed: () async {
              final api = ref.read(apiProvider);
              final session = ref.read(sessionProvider.notifier);
              await attempt(context, () => api.post('/auth/logout'));
              session.end();
            },
            child: const Text('Sign out'),
          ),
        ],
      ),
      body: PageBody(
        children: [
          if (workspaces.length > 1)
            DropdownButton<String>(
              value: chosen,
              isExpanded: true,
              items: [
                for (final w in workspaces)
                  DropdownMenuItem(
                    value: w['id'] as String,
                    child: Text(
                      'Workspace: ${w['name']} (${words(w['role'] as String)})',
                    ),
                  ),
              ],
              onChanged: (id) => setState(() => _workspace = id),
            ),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _name,
                  maxLength: 120,
                  decoration: const InputDecoration(
                    labelText: 'New project name',
                  ),
                  onSubmitted: (_) => _create(),
                ),
              ),
              const SizedBox(width: 12),
              FilledButton(onPressed: _create, child: const Text('Create')),
            ],
          ),
          for (final alert
              in (ref.watch(getProvider('/alerts')).value as List?) ?? const [])
            Card(
              child: ListTile(
                leading: const Icon(Icons.schedule),
                title: Text(alert['statement'] as String),
                subtitle: Text(
                  'Assumption overdue since ${alert['reviewDate']} · '
                  '${alert['projectName']}',
                ),
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => AssumptionsScreen(
                      projectId: alert['projectId'] as String,
                    ),
                  ),
                ),
              ),
            ),
          AsyncView(
            value: ref.watch(getProvider(path)),
            onRetry: () => ref.invalidate(getProvider(path)),
            builder: (projects) => Column(
              children: [
                if ((projects as List).isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'No projects yet. Create one, then import a file.',
                    ),
                  ),
                for (final project in projects)
                  Card(
                    child: ListTile(
                      title: Text(project['name'] as String),
                      subtitle: project['archivedAt'] == null
                          ? null
                          : const Text('Archived'),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute<void>(
                          builder: (_) => ProjectScreen(
                            id: project['id'] as String,
                            name: project['name'] as String,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
