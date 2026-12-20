import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

const _roles = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'];

/// Who is in a workspace. The API decides what each role may change.
class MembersScreen extends ConsumerStatefulWidget {
  const MembersScreen({super.key, required this.id, required this.name});

  final String id;
  final String name;

  @override
  ConsumerState<MembersScreen> createState() => _MembersScreenState();
}

class _MembersScreenState extends ConsumerState<MembersScreen> {
  final _email = TextEditingController();
  String _role = 'EDITOR';

  String get _path => '/workspaces/${widget.id}/members';

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<bool> _change(Future<void> Function(ApiClient api) action) async {
    final ok = await attempt(context, () => action(ref.read(apiProvider)));
    if (mounted) ref.invalidate(getProvider(_path));
    return ok;
  }

  Future<void> _add() async {
    final email = _email.text.trim();
    if (email.isEmpty) return;
    final added = await _change(
      (api) => api.post(_path, {'email': email, 'role': _role}),
    );
    if (added && mounted) _email.clear();
  }

  Future<void> _remove(Map<String, dynamic> member) async {
    final you = member['you'] == true;
    final sure = await confirm(
      context,
      you
          ? 'Leave ${widget.name}? You will lose access to its projects.'
          : 'Remove ${member['email']} from ${widget.name}?',
    );
    if (!sure || !mounted) return;
    final removed = await _change(
      (api) => api.delete('$_path/${member['userId']}'),
    );
    if (removed && you && mounted) {
      ref.invalidate(getProvider('/workspaces'));
      ref.invalidate(getProvider('/projects?limit=100'));
      Navigator.pop(context);
    }
  }

  Widget _picker(String value, ValueChanged<String> onChanged) =>
      DropdownButton<String>(
        value: value,
        items: [
          for (final role in _roles)
            DropdownMenuItem(value: role, child: Text(words(role))),
        ],
        onChanged: (chosen) => onChanged(chosen!),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text('Members of ${widget.name}')),
    body: PageBody(
      children: [
        const Text(
          'Owners manage everyone. Admins add and remove editors and viewers. '
          'Editors change projects; viewers only read them.',
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _email,
                decoration: const InputDecoration(
                  labelText: 'Email of an existing account',
                ),
                onSubmitted: (_) => _add(),
              ),
            ),
            const SizedBox(width: 12),
            _picker(_role, (role) => setState(() => _role = role)),
            const SizedBox(width: 12),
            FilledButton(onPressed: _add, child: const Text('Add')),
          ],
        ),
        AsyncView(
          value: ref.watch(getProvider(_path)),
          onRetry: () => ref.invalidate(getProvider(_path)),
          builder: (members) => Column(
            children: [
              for (final member
                  in (members as List).cast<Map<String, dynamic>>())
                Card(
                  child: ListTile(
                    title: Text(member['email'] as String),
                    subtitle: member['you'] == true ? const Text('You') : null,
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _picker(
                          member['role'] as String,
                          (role) => _change(
                            (api) => api.patch('$_path/${member['userId']}', {
                              'role': role,
                            }),
                          ),
                        ),
                        IconButton(
                          tooltip: member['you'] == true ? 'Leave' : 'Remove',
                          icon: const Icon(Icons.person_remove_outlined),
                          onPressed: () => _remove(member),
                        ),
                      ],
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
