import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../workspaces/activity_screen.dart';

/// The password, sessions and the workspace's name.
class AccountScreen extends ConsumerStatefulWidget {
  const AccountScreen({super.key, this.workspace});

  /// The workspace chosen on the projects screen.
  final Map<String, dynamic>? workspace;

  @override
  ConsumerState<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends ConsumerState<AccountScreen> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  late final _name = TextEditingController(
    text: widget.workspace?['name'] as String?,
  );
  final _newName = TextEditingController();

  @override
  void dispose() {
    for (final c in [_current, _next, _name, _newName]) {
      c.dispose();
    }
    super.dispose();
  }

  void _say(String message) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(message)));

  Future<void> _send(
    String done,
    Future<dynamic> Function(ApiClient api) send,
  ) async {
    final api = ref.read(apiProvider);
    if (await attempt(context, () => send(api)) && mounted) {
      ref.invalidate(getProvider('/workspaces'));
      _say(done);
    }
  }

  Future<void> _password() async {
    if (_next.text.length < 12) {
      _say('Use 12 or more characters.');
      return;
    }
    await _send('Password changed. Other sessions were signed out.', (
      api,
    ) async {
      await api.post('/auth/password', {
        'currentPassword': _current.text,
        'newPassword': _next.text,
      });
      _current.clear();
      _next.clear();
    });
  }

  Future<void> _everywhere() async {
    final api = ref.read(apiProvider);
    final session = ref.read(sessionProvider.notifier);
    final navigator = Navigator.of(context);
    if (await attempt(context, () => api.post('/auth/logout-all'))) {
      navigator.popUntil((route) => route.isFirst);
      session.end();
    }
  }

  Widget _secret(String label, TextEditingController controller) => TextField(
    controller: controller,
    obscureText: true,
    decoration: InputDecoration(labelText: label),
  );

  Widget _named(
    String label,
    TextEditingController controller,
    String action,
    VoidCallback onPressed,
  ) => Row(
    children: [
      Expanded(
        child: TextField(
          controller: controller,
          maxLength: 120,
          decoration: InputDecoration(labelText: label),
        ),
      ),
      const SizedBox(width: 12),
      OutlinedButton(onPressed: onPressed, child: Text(action)),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final workspace = widget.workspace;
    final admin = const ['OWNER', 'ADMIN'].contains(workspace?['role']);
    return Scaffold(
      appBar: AppBar(title: const Text('Account')),
      body: PageBody(
        children: [
          const Heading('Password'),
          _secret('Current password', _current),
          _secret('New password', _next),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton(
              onPressed: _password,
              child: const Text('Change password'),
            ),
          ),
          const Heading('Email'),
          AsyncView(
            value: ref.watch(getProvider('/auth/me')),
            onRetry: () => ref.invalidate(getProvider('/auth/me')),
            builder: (me) => _EmailRow(
              me: me as Map<String, dynamic>,
              onChanged: () => ref.invalidate(getProvider('/auth/me')),
            ),
          ),
          const Heading('Sessions'),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton(
              onPressed: _everywhere,
              child: const Text('Sign out everywhere'),
            ),
          ),
          const Heading('Workspaces'),
          if (workspace != null && admin)
            _named('Workspace name', _name, 'Rename', () {
              final name = _name.text.trim();
              if (name.isEmpty) return;
              _send(
                'Renamed.',
                (api) =>
                    api.patch('/workspaces/${workspace['id']}', {'name': name}),
              );
            }),
          if (workspace != null && admin)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                icon: const Icon(Icons.history),
                label: const Text('Workspace activity'),
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        ActivityScreen(workspaceId: workspace['id'] as String),
                  ),
                ),
              ),
            ),
          _named('New workspace name', _newName, 'Add workspace', () {
            final name = _newName.text.trim();
            if (name.isEmpty) return;
            _send('Workspace added.', (api) async {
              await api.post('/workspaces', {'name': name});
              _newName.clear();
            });
          }),
        ],
      ),
    );
  }
}

/// Whether the address is confirmed, and how to confirm it with a mailed code.
class _EmailRow extends ConsumerStatefulWidget {
  const _EmailRow({required this.me, required this.onChanged});

  final Map<String, dynamic> me;
  final VoidCallback onChanged;

  @override
  ConsumerState<_EmailRow> createState() => _EmailRowState();
}

class _EmailRowState extends ConsumerState<_EmailRow> {
  final _code = TextEditingController();
  bool _sent = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(apiProvider);
    if (widget.me['emailVerified'] == true) {
      return Text('${widget.me['email']} is confirmed.');
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('${widget.me['email']} is not confirmed yet.'),
        const SizedBox(height: 8),
        OutlinedButton(
          onPressed: () async {
            if (await attempt(
                  context,
                  () => api.post('/auth/email-verification/request'),
                ) &&
                mounted) {
              setState(() => _sent = true);
            }
          },
          child: const Text('Send a confirmation code'),
        ),
        if (_sent) ...[
          TextField(
            controller: _code,
            decoration: const InputDecoration(labelText: 'Code from the email'),
          ),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: () async {
              if (await attempt(
                context,
                () => api.post('/auth/email-verification/confirm', {
                  'code': _code.text.trim(),
                }),
              )) {
                widget.onChanged();
              }
            },
            child: const Text('Confirm'),
          ),
        ],
      ],
    );
  }
}
