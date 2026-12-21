import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_status.dart';
import '../../shared/widgets.dart';

/// Tokens that let a trace exporter send OpenTelemetry data to this project.
/// A token can do nothing else, and is shown once, when it is made.
class CollectorTokensScreen extends ConsumerWidget {
  const CollectorTokensScreen({super.key, required this.projectId});

  final String projectId;

  String get _path => '/projects/$projectId/collector-tokens';

  Future<void> _create(BuildContext context, WidgetRef ref) async {
    final label = await showDialog<String>(
      context: context,
      builder: (_) => const _LabelDialog(),
    );
    if (label == null || !context.mounted) return;
    final api = ref.read(apiProvider);
    Map<String, dynamic>? made;
    final ok = await attempt(context, () async {
      made = await api.post(_path, {'label': label}) as Map<String, dynamic>;
    });
    ref.invalidate(getProvider(_path));
    if (!ok || made == null || !context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (_) => _TokenDialog(token: made!['token'] as String),
    );
  }

  Future<void> _revoke(
    BuildContext context,
    WidgetRef ref,
    Map<String, dynamic> token,
  ) async {
    if (!await confirm(
      context,
      'Revoke "${token['label']}"? Anything still using it stops being '
      'accepted.',
      action: 'Revoke',
    )) {
      return;
    }
    if (!context.mounted) return;
    final api = ref.read(apiProvider);
    await attempt(context, () => api.delete('$_path/${token['id']}'));
    ref.invalidate(getProvider(_path));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(title: const Text('Trace collector')),
      body: AsyncView(
        value: ref.watch(getProvider(_path)),
        onRetry: () => ref.invalidate(getProvider(_path)),
        builder: (data) {
          final tokens = (data as List).cast<Map<String, dynamic>>();
          return PageBody(
            children: [
              Text(
                'Point an OpenTelemetry exporter at '
                '$apiBaseUrl/collector/v1/traces with the header '
                '"Authorization: Bearer <token>" and the JSON protocol. '
                'What it sends is recorded as evidence on the newest '
                'published version.',
              ),
              const SizedBox(height: 12),
              Align(
                alignment: Alignment.centerLeft,
                child: FilledButton.icon(
                  icon: const Icon(Icons.vpn_key_outlined),
                  label: const Text('New token'),
                  onPressed: () => _create(context, ref),
                ),
              ),
              if (tokens.isEmpty) const Text('No tokens yet.'),
              for (final token in tokens)
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.vpn_key_outlined),
                    title: Text(token['label'] as String),
                    subtitle: Text(_status(token)),
                    trailing: token['revokedAt'] == null
                        ? TextButton(
                            onPressed: () => _revoke(context, ref, token),
                            child: const Text('Revoke'),
                          )
                        : null,
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  String _status(Map<String, dynamic> token) {
    if (token['revokedAt'] != null) return 'Revoked';
    final used = token['lastUsedAt'];
    if (used == null) return 'Not used yet';
    final when = (used as String).replaceFirst('T', ' ').substring(0, 16);
    return 'Last used $when UTC';
  }
}

class _LabelDialog extends StatefulWidget {
  const _LabelDialog();

  @override
  State<_LabelDialog> createState() => _LabelDialogState();
}

class _LabelDialogState extends State<_LabelDialog> {
  final _label = TextEditingController();

  @override
  void dispose() {
    _label.dispose();
    super.dispose();
  }

  void _submit() {
    final text = _label.text.trim();
    if (text.isNotEmpty) Navigator.pop(context, text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('New token'),
    content: TextField(
      controller: _label,
      autofocus: true,
      maxLength: 80,
      decoration: const InputDecoration(
        labelText: 'Name',
        hintText: 'checkout service',
      ),
      onSubmitted: (_) => _submit(),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(onPressed: _submit, child: const Text('Create')),
    ],
  );
}

class _TokenDialog extends StatelessWidget {
  const _TokenDialog({required this.token});

  final String token;

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Copy the token now'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text('It is shown only once. Only a fingerprint is kept.'),
        const SizedBox(height: 8),
        SelectableText(token, style: const TextStyle(fontFamily: 'monospace')),
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Clipboard.setData(ClipboardData(text: token)),
        child: const Text('Copy'),
      ),
      FilledButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Done'),
      ),
    ],
  );
}
