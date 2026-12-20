import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import 'project_screen.dart';

class ProjectsScreen extends ConsumerStatefulWidget {
  const ProjectsScreen({super.key});

  @override
  ConsumerState<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends ConsumerState<ProjectsScreen> {
  final _name = TextEditingController();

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
        'workspaceId': workspaces.first['id'],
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
    return Scaffold(
      appBar: AppBar(
        title: const Text('Projects'),
        actions: [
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
          AsyncView(
            value: ref.watch(getProvider(path)),
            onRetry: () => ref.invalidate(getProvider(path)),
            builder: (projects) => Column(
              children: [
                if ((projects as List).isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'No projects yet. Create one, then import a Compose file.',
                    ),
                  ),
                for (final project in projects)
                  Card(
                    child: ListTile(
                      title: Text(project['name'] as String),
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
