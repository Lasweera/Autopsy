import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// Renaming, describing and archiving a project.
class ProjectSettingsScreen extends ConsumerStatefulWidget {
  const ProjectSettingsScreen({
    super.key,
    required this.id,
    required this.overview,
  });

  final String id;
  final Map<String, dynamic> overview;

  @override
  ConsumerState<ProjectSettingsScreen> createState() =>
      _ProjectSettingsScreenState();
}

class _ProjectSettingsScreenState extends ConsumerState<ProjectSettingsScreen> {
  late final _name = TextEditingController(
    text: widget.overview['name'] as String?,
  );
  late final _description = TextEditingController(
    text: widget.overview['description'] as String?,
  );
  late bool _archived = widget.overview['archivedAt'] != null;

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _save(Map<String, dynamic> changes) async {
    final ok = await attempt(
      context,
      () => ref.read(apiProvider).patch('/projects/${widget.id}', changes),
    );
    if (!ok || !mounted) return;
    ref.invalidate(getProvider('/projects?limit=100'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Project settings')),
    body: PageBody(
      children: [
        TextField(
          controller: _name,
          maxLength: 120,
          decoration: const InputDecoration(labelText: 'Name'),
        ),
        TextField(
          controller: _description,
          maxLength: 2000,
          minLines: 2,
          maxLines: 6,
          decoration: const InputDecoration(labelText: 'Description'),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton(
            onPressed: () => _save({
              'name': _name.text.trim(),
              'description': _description.text.trim(),
            }),
            child: const Text('Save'),
          ),
        ),
        const Heading('Archive'),
        SwitchListTile(
          title: const Text('Archived'),
          subtitle: const Text(
            'Marks the project as no longer active. Nothing is deleted. '
            'Administrators only.',
          ),
          value: _archived,
          onChanged: (value) {
            setState(() => _archived = value);
            _save({'archived': value});
          },
        ),
      ],
    ),
  );
}
