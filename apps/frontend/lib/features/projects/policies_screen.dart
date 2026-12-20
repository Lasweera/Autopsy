import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

const _kinds = {
  'FORBIDDEN_DEPENDENCY': 'Forbid a dependency',
  'REQUIRED_PROPERTY': 'Require a property',
  'MINIMUM_REPLICAS': 'Require replicas',
};

String _describe(Map<String, dynamic> rule) => switch (rule['kind']) {
  'FORBIDDEN_DEPENDENCY' =>
    '${words(rule['fromType'])} must not depend on ${words(rule['toType'])}',
  'REQUIRED_PROPERTY' =>
    '${words(rule['nodeType'])} must state ${rule['property']}',
  _ => '${words(rule['nodeType'])} needs ${rule['minimum']} or more replicas',
};

/// What the project requires of its architecture, checked by each
/// investigation. Administrators change it.
class PoliciesScreen extends ConsumerWidget {
  const PoliciesScreen({super.key, required this.projectId});

  final String projectId;

  String get _path => '/projects/$projectId/policies';

  Future<void> _change(
    BuildContext context,
    WidgetRef ref,
    Future<dynamic> Function(ApiClient api) send,
  ) async {
    final api = ref.read(apiProvider);
    await attempt(context, () => send(api));
    if (context.mounted) ref.invalidate(getProvider(_path));
  }

  Future<void> _add(BuildContext context, WidgetRef ref) async {
    final policy = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => const _PolicyDialog(),
    );
    if (policy == null || !context.mounted) return;
    await _change(context, ref, (api) => api.post(_path, policy));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(title: const Text('Policies')),
    body: AsyncView(
      value: ref.watch(getProvider(_path)),
      onRetry: () => ref.invalidate(getProvider(_path)),
      builder: (data) {
        final policies = (data as List).cast<Map<String, dynamic>>();
        return PageBody(
          children: [
            const Text('Every new investigation checks these rules.'),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton.icon(
                icon: const Icon(Icons.add),
                label: const Text('Add a policy'),
                onPressed: () => _add(context, ref),
              ),
            ),
            if (policies.isEmpty) const Text('No policies yet.'),
            for (final policy in policies)
              Card(
                child: ListTile(
                  title: Text(policy['name'] as String),
                  subtitle: Text(
                    '${words(policy['severity'])} · '
                    '${_describe(policy['rule'] as Map<String, dynamic>)}',
                  ),
                  trailing: IconButton(
                    tooltip: 'Retire this policy',
                    icon: const Icon(Icons.archive_outlined),
                    onPressed: () => _change(
                      context,
                      ref,
                      (api) => api.delete('$_path/${policy['id']}'),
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

class _PolicyDialog extends StatefulWidget {
  const _PolicyDialog();

  @override
  State<_PolicyDialog> createState() => _PolicyDialogState();
}

class _PolicyDialogState extends State<_PolicyDialog> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _property = TextEditingController(text: 'trustZone');
  final _minimum = TextEditingController(text: '2');
  String _kind = 'FORBIDDEN_DEPENDENCY';
  String _severity = 'HIGH';
  String _type = 'FRONTEND';
  String _toType = 'DATABASE';

  @override
  void dispose() {
    _name.dispose();
    _property.dispose();
    _minimum.dispose();
    super.dispose();
  }

  Widget _choice(
    String label,
    String value,
    Map<String, String> options,
    ValueChanged<String> onChanged,
  ) => DropdownButtonFormField<String>(
    initialValue: value,
    isExpanded: true,
    decoration: InputDecoration(labelText: label),
    items: [
      for (final option in options.entries)
        DropdownMenuItem(value: option.key, child: Text(option.value)),
    ],
    onChanged: (chosen) => setState(() => onChanged(chosen!)),
  );

  void _save() {
    if (!_form.currentState!.validate()) return;
    Navigator.pop(context, {
      'name': _name.text.trim(),
      'severity': _severity,
      'rule': {
        'kind': _kind,
        if (_kind == 'FORBIDDEN_DEPENDENCY') ...{
          'fromType': _type,
          'toType': _toType,
        } else
          'nodeType': _type,
        if (_kind == 'REQUIRED_PROPERTY') 'property': _property.text.trim(),
        if (_kind == 'MINIMUM_REPLICAS')
          'minimum': int.parse(_minimum.text.trim()),
      },
    });
  }

  @override
  Widget build(BuildContext context) {
    final types = {for (final type in nodeTypes) type: words(type)};
    return AlertDialog(
      title: const Text('Add a policy'),
      content: SizedBox(
        width: 400,
        child: Form(
          key: _form,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextFormField(
                  controller: _name,
                  maxLength: 200,
                  decoration: const InputDecoration(labelText: 'Name'),
                  validator: (v) => v!.trim().isEmpty ? 'Enter a name.' : null,
                ),
                _choice('Rule', _kind, _kinds, (v) => _kind = v),
                _choice('Severity', _severity, {
                  for (final s in criticalities) s: words(s),
                }, (v) => _severity = v),
                _choice('Component type', _type, types, (v) => _type = v),
                if (_kind == 'FORBIDDEN_DEPENDENCY')
                  _choice(
                    'Must not depend on',
                    _toType,
                    types,
                    (v) => _toType = v,
                  ),
                if (_kind == 'REQUIRED_PROPERTY')
                  TextFormField(
                    controller: _property,
                    decoration: const InputDecoration(labelText: 'Property'),
                    validator: (v) =>
                        RegExp(
                          r'^[A-Za-z][A-Za-z0-9_]{0,59}$',
                        ).hasMatch(v!.trim())
                        ? null
                        : 'Use letters, digits and _.',
                  ),
                if (_kind == 'MINIMUM_REPLICAS')
                  TextFormField(
                    controller: _minimum,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Replicas'),
                    validator: (v) {
                      final n = int.tryParse(v!.trim());
                      return n != null && n >= 2 && n <= 100
                          ? null
                          : 'Enter 2 to 100.';
                    },
                  ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(onPressed: _save, child: const Text('Add')),
      ],
    );
  }
}
